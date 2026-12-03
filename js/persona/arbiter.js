// Arbiter: the ONE place that decides whether an unprompted reaction may speak, only emote, wait, or be dropped (contract: docs/DEVELOPING-v5.md).
//   offer({cat,key,importance=.5,text,emotion,ask,label,move,moveOpts,cd,ttl=20000}) -> {action:'speak'|'emote'|'queued'|'drop', reason}
// Layers, in order: app off (only safety/alert get through, and only as a face) -> same key already said within cd -> category weight x mood = score -> user busy (queue up to ttl) ->
// context (game: only safety talks; music: only safety/alert or importance >= .7 talks) -> muted / asleep -> v4 proactive.decide (DND, quiet hours, budget, gaps).
// `move` may be one id or a list of candidates (first one the registry knows wins), so new move ids degrade gracefully to v4 ones.
export const CATS=['safety','alert','sports','music','social','idle'];
export const PRI={safety:3,alert:2,sports:2,music:1,social:1,idle:0};            // what proactive.decide understands
const RANK={safety:5,alert:4,sports:3,music:2,social:1,idle:0};
const MINW={safety:1,alert:.5};                                                 // the user can tune categories down, but never silence safety
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const LOG_MAX=50, Q_MAX=12, DRAIN_MS=1000;
export const SPEECH_MAX=30000;                                                  // a speech that never settles must not hold the floor forever

export class Arbiter{
  constructor({proactive,env,choreo,mood=null,store=null,ui=null,now=Date.now,timers={set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)},doc=globalThis.document}={}){
    Object.assign(this,{proactive,env,choreo,mood,store,ui,now,timers,doc});
    this.weights=Object.fromEntries(CATS.map(c=>[c,1])); this.context={musicPlaying:false,gameActive:false,view:'eyes'};
    this.q=[]; this.log=[]; this.said=new Map(); this.talking=false; this._t=null; this._sayId=0; this._cap=null;
    // no queue re-check while the page is hidden (battery rule 9); pick the queue up again when it becomes visible
    this._vis=()=>{ if(!this.hidden&&this.q.length) this._arm(0); };
    try{ doc?.addEventListener?.('visibilitychange',this._vis); }catch{}
  }
  get hidden(){ try{ return !!this.doc?.hidden; }catch{ return false; } }
  async load(){ try{ const d=await this.store?.get('arbiter',null); if(d?.weights) for(const c of CATS) if(Number.isFinite(d.weights[c])) this.weights[c]=clamp(d.weights[c],MINW[c]||0,2); }catch(e){ console.warn('[arbiter] load',e); } return this; }
  async save(){ try{ await this.store?.set('arbiter',{weights:{...this.weights}}); }catch(e){ console.warn('[arbiter] save',e); } }
  async setWeight(cat,v){ if(!CATS.includes(cat)) return false; this.weights[cat]=Math.round(clamp(+v||0,MINW[cat]||0,2)*100)/100; await this.save(); return true; }
  // features report what is going on (musicPlaying, gameActive, view, micMusic...). A flag going quiet may free the queue.
  set(k,v){ this.context[k]=v; if(this.q.length) this._arm(0); }
  get music(){ return !!(this.context.musicPlaying||this.context.micMusic); }
  get queue(){ return this.q.map(x=>({cat:x.o.cat,key:x.o.key,score:x.score,expires:x.exp})); }
  cancel(key){ const n=this.q.length; this.q=this.q.filter(x=>x.o.key!==key&&!(key instanceof RegExp&&key.test(x.o.key))); return n-this.q.length; }

  moodFactor(cat){
    const m=this.mood; if(!m) return 1; let f=1;
    try{ if(cat==='social'&&m.label?.()==='grumpy') f*=.6;
      const low=m.energyLevel?m.energyLevel()==='low':(m.s?.energy??1)<.3; if(low&&(cat==='idle'||cat==='social')) f*=.7; }catch{}
    return f;
  }
  score(o){ return Math.round(clamp(o.importance,0,1)*(this.weights[o.cat]??1)*this.moodFactor(o.cat)*1000)/1000; }
  busy(){ const e=this.env; try{ return this.talking||!!e.busy?.()||!!e.speaking?.()||!!this.ui?.confirmPending; }catch{ return this.talking; } }

  offer(raw){
    const o=norm(raw), t=this.now();
    if(!o) return this._done(raw,{action:'drop',reason:'invalid'});
    return this._decide(o,t,false);
  }
  _decide(o,t,fromQ){
    const env=this.env, mode=env.mode?.()||'awake', s=this.score(o);
    // v4 'off' = not started / typing only: no talking, but safety and alerts still show their face (as v4 reminders do)
    if(mode==='off'&&o.cat!=='safety'&&o.cat!=='alert') return this._done(o,{action:'drop',reason:'off'},s);
    const last=this.said.get(o.key); if(last!=null&&t-last<o.cd) return this._done(o,{action:'drop',reason:'mentioned'},s);
    if((this.weights[o.cat]??1)<=0) return this._done(o,{action:'drop',reason:'category-off'},s);
    if(!fromQ&&this.q.some(x=>x.o.key===o.key)) return this._done(o,{action:'drop',reason:'already-queued'},s);
    if(this.busy()){
      if(o.ttl<=0) return this._done(o,{action:'drop',reason:'busy'},s);
      // safety can't wait for a sentence to end: show the face now, keep the words for when the user is free
      if(o.cat==='safety'&&o.move&&!o._moved){ this._play(o,{force:true}); o._moved=true; }
      if(o._exp==null){ o._at=t; o._exp=t+o.ttl; }
      this.q.push({o,score:s,at:o._at,exp:o._exp}); this._trim(); this._arm();
      return this._done(o,{action:'queued',reason:'busy'},s);
    }
    // context: what may talk right now
    let speakOk=!!(o.text||o.ask), why='';
    if(speakOk&&mode==='off'){ speakOk=false; why='off'; }
    else if(speakOk&&this.context.gameActive&&o.cat!=='safety'){ speakOk=false; why='game'; }
    else if(speakOk&&this.music&&!(o.cat==='safety'||o.cat==='alert'||o.importance>=.7)){ speakOk=false; why='music'; }
    else if(speakOk&&env.muted?.()){ speakOk=false; why='muted'; }
    else if(speakOk&&mode==='asleep'&&!(o.cat==='safety'||o.cat==='alert')){ speakOk=false; why='asleep'; }
    else if(speakOk&&s<.15&&o.cat!=='safety'){ speakOk=false; why='low-score'; }
    else if(speakOk&&o.ask&&this.proactive?.cfg?.aiChatter===false){ speakOk=false; why='ai-chatter-off'; }   // v5.3: no AI-written lines on its own unless the owner turned chatty mode on
    if(!speakOk) return this._emote(o,why||'no-words',s);
    const d=this.proactive?.decide?this.proactive.decide({key:o.key,pri:PRI[o.cat],cd:o.cd,emote:!!o.move}):{action:'speak',reason:'no-policy'};
    if(d.action!=='speak') return d.action==='emote'?this._emote(o,d.reason,s):this._done(o,{action:'drop',reason:d.reason},s);
    // allowed to talk: wake up for things that matter, then move + speak (one speech at a time)
    if(mode==='asleep'){ try{ env.wake?.(); }catch{} }
    this.said.set(o.key,t);
    if(o.move&&!o._moved) this._play(o,{force:o.cat==='safety'});
    this._say(o);
    return this._done(o,{action:'speak',reason:d.reason},s);
  }
  _emote(o,reason,s){
    if(o._moved){ this.said.set(o.key,this.now()); return this._done(o,{action:'emote',reason},s); } // safety face already shown while the user was busy
    if(!o.move) return this._done(o,{action:'drop',reason:reason+'+no-move'},s);
    const quiet=['dnd','quiet-hours','muted','asleep'].includes(reason);
    const r=this._play(o,{force:o.cat==='safety',silent:quiet||undefined});
    if(!r.ok) return this._done(o,{action:'drop',reason:reason+'+move-'+(r.reason||'failed')},s);
    this.said.set(o.key,this.now()); return this._done(o,{action:'emote',reason},s);
  }
  _play(o,extra={}){
    const ids=[].concat(o.move).filter(Boolean); let r={ok:false,reason:'unknown'};
    for(const id of ids){ try{ r=this.choreo?.play?.(id,{src:'app',...o.moveOpts,...extra,silent:extra.silent||o.moveOpts?.silent||this.env.muted?.()||undefined})||{ok:false,reason:'no-choreo'}; }catch(e){ r={ok:false,reason:'error'}; }
      if(r.ok||r.reason!=='unknown') break; }
    return r;
  }
  _say(o){
    this.talking=true; const env=this.env, id=++this._sayId;
    // release once: when the speech settles, or after SPEECH_MAX if env.say/askEvent never does (an older speech settling later changes nothing)
    const release=()=>{ if(id!==this._sayId) return; if(this._cap!=null){ this.timers.clear(this._cap); this._cap=null; } if(!this.talking) return; this.talking=false; if(this.q.length) this._arm(); };
    let p; try{ p=o.text?env.say(o.text,o.emotion||'happy'):env.askEvent(o.ask,o.label||o.key); }catch(e){ p=Promise.reject(e); }
    if(this._cap!=null) this.timers.clear(this._cap);
    this._cap=this.timers.set(()=>{ this._cap=null; if(id!==this._sayId||!this.talking) return; console.warn(`[arbiter] speech did not finish within ${SPEECH_MAX/1000} s; moving on`); release(); },SPEECH_MAX);
    Promise.resolve(p).catch(e=>console.warn('[arbiter] speech',e)).finally(release);
  }
  // ---- queue ----
  _trim(){ this._expire(); this.q.sort(order); for(const x of this.q.splice(Q_MAX)) this._done(x.o,{action:'drop',reason:'queue-full'},x.score); }
  _expire(){ const t=this.now(); for(const x of this.q.filter(x=>x.exp<=t)) this._done(x.o,{action:'drop',reason:'expired'},x.score); this.q=this.q.filter(x=>x.exp>t); }
  _arm(ms=DRAIN_MS){ if(this._t!=null||!this.q.length||this.hidden) return; this._t=this.timers.set(()=>{ this._t=null; this.drain(); },ms); } // runs only while something waits and the page is visible
  drain(){
    this._expire(); if(!this.q.length) return null;
    if(this.busy()){ this._arm(); return null; }
    this.q.sort(order); const x=this.q.shift(), r=this._decide(x.o,this.now(),true);
    if(this.q.length) this._arm(); return r;
  }
  _done(o,r,s=null){
    this.log.push({ts:this.now(),cat:o?.cat||'?',key:String(o?.key||'?').slice(0,60),action:r.action,reason:r.reason,score:s});
    if(this.log.length>LOG_MAX) this.log.splice(0,this.log.length-LOG_MAX); return r;
  }
  stop(){ if(this._t!=null) this.timers.clear(this._t); this._t=null; this.q=[]; if(this._cap!=null) this.timers.clear(this._cap); this._cap=null;
    try{ this.doc?.removeEventListener?.('visibilitychange',this._vis); }catch{} }
}
const order=(a,b)=>b.score-a.score||RANK[b.o.cat]-RANK[a.o.cat]||a.at-b.at;
function norm(r){
  if(!r||typeof r!=='object') return null;
  const cat=CATS.includes(r.cat)?r.cat:'social', text=typeof r.text==='string'&&r.text.trim()?r.text.trim():null, ask=!text&&typeof r.ask==='string'&&r.ask.trim()?r.ask:null;
  const move=Array.isArray(r.move)?r.move.filter(x=>typeof x==='string'&&x):typeof r.move==='string'&&r.move?r.move:null;
  if(!text&&!ask&&!(Array.isArray(move)?move.length:move)) return null;
  const imp=Number.isFinite(+r.importance)&&r.importance!=null?clamp(+r.importance,0,1):.5;
  return {cat,key:String(r.key||cat+':'+(text||ask||[].concat(move)[0])).slice(0,120),importance:imp,text,ask,label:r.label,emotion:r.emotion,move:Array.isArray(move)&&!move.length?null:move,moveOpts:r.moveOpts||{},
    cd:Math.max(0,+r.cd||0),ttl:r.ttl==null?20000:Math.max(0,+r.ttl||0)};
}
// F: proactive, env, choreo, mood, store, ui, now. Never throws: without a proactive policy it still works (no budget, just the rules above).
export async function installArbiter(F,opts={}){
  const a=new Arbiter({proactive:F.proactive,env:F.env||{},choreo:F.choreo,mood:F.mood,store:F.store,ui:F.ui,now:F.now||(()=>Date.now()),timers:opts.timers,...(opts.doc!==undefined?{doc:opts.doc}:{})});
  await a.load(); return a;
}
