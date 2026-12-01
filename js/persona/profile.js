// Personality profile: who LOOI has become with THIS owner. Persisted in kv 'profile'. Pure logic + a tiny plugin (running jokes) + optional wiring.
// Traits drift slowly from real interactions (never from the AI's say-so), so the character changes over weeks, not sentences.
// Serious mode: something heavy was said (grief, illness, emergency, worry, anger at LOOI, "be serious") -> 30 min of no jokes, calmer voice, no silly idle moves.
import {verifyQuote,norm} from '../memory/memory.js';
export const TRAITS=['playful','curious','sassy','serious'];
const BASE={playful:.55,curious:.5,sassy:.3,serious:.3};
export const SERIOUS_MS=30*60000, MOOD_EVERY=15*60000, MOOD_KEEP=7*864e5, MAX_JOKES=12, MAX_ARTISTS=150;
// idle moves that read as goofing around (suppressed in serious mode, a bit more frequent for a playful LOOI)
export const SILLY=new Set(['whistle','hum','sway','daydream','wiggle','groove','twirl','peekaboo','robodance','evillaugh','rofl','cheeky','headbang','sing']);
const LAUGH=/\b(?:ha(?:ha)+|lol+|lmao|rofl|hehe+|jk|just kidding)\b|😂|🤣|😆/i;
const PRAISE=/\b(?:good (?:job|boy|girl|robot|bot)|well done|nice one|you(?:'re| are) (?:so )?(?:funny|cute|smart|awesome|the best|great|hilarious|amazing|adorable)|love you)\b/i;
// [reason, pattern]. Order matters only for the reason shown in the Me tab.
export const SERIOUS=[
  ['asked',/\b(?:be serious|get serious|stop joking|stop (?:being )?(?:silly|funny)|no (?:more )?jokes|not the time|this is serious|i'?m (?:being )?serious)\b/i],
  ['emergency',/\b(?:emergency|call 911|ambulance|car accident|(?:house|home|kitchen|building|car|room) (?:is |was |'s )?on fire|there'?s a fire|bleeding|can'?t breathe|overdose|(?:somebody|someone) help me|someone broke in)\b/i],
  ['grief',/\b(?:died|passed away|passing of|funeral|grie(?:f|ving)|bereave\w*|miscarriage|(?:is|was) dead|lost my (?:mom|mother|dad|father|wife|husband|partner|son|daughter|brother|sister|friend|grand\w+|dog|cat|pet|baby))\b/i],
  ['illness',/\b(?:cancer|tumou?r|diagnos\w*|hospital|surgery|chemo\w*|had a stroke|heart attack|seizure|i(?:'m| am) (?:really |very |so )?(?:sick|ill)|in (?:a lot of )?pain)\b/i],
  ['worry',/\b(?:worried|anxious|anxiety|scared|terrified|panic\w*|stressed(?: out)?|depress\w*|hopeless|suicid\w*|kill myself|self.?harm|overwhelmed|breaking down)\b/i],
  ['upset with LOOI',/\b(?:shut up|stop it|knock it off|go away|i hate you|(?:that'?s )?not funny|you(?:'re| are) (?:so )?(?:annoying|useless|stupid|dumb)|stupid (?:robot|bot|thing))\b/i],
];
const LIGHTEN=/\b(?:lighten up|you can (?:joke|be silly|be funny)(?: again| now)?|cheer me up|tell me a joke|make me laugh)\b/i;
export function seriousReason(text){
  const s=String(text||''); if(!s.trim()) return null;
  for(const [why,re] of SERIOUS){ if(!re.test(s)) continue; if((why==='worry'||why==='upset with LOOI')&&LAUGH.test(s)) continue; return why; } // "you scared me lol" is not distress
  return null;
}
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const clean=(s,n)=>String(s||'').replace(/[\r\n\t]+/g,' ').replace(/[[\]<>{}`"]/g,'').replace(/\s+/g,' ').trim().slice(0,n); // text that goes into the system prompt
const fresh=()=>({traits:{...BASE},artists:{},games:{},jokes:[],hours:Array(24).fill(0),moods:[],seriousUntil:0,seriousWhy:'',nextJoke:1});

export class Profile{
  constructor({store=null,now=Date.now,mood=null,timers={set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id),every:(f,ms)=>setInterval(f,ms),stopEvery:id=>clearInterval(id)},hour=null}={}){
    Object.assign(this,{store,now,mood,timers}); this.hour=hour||(()=>new Date(this.now()).getHours()); this.d=fresh(); this._st=null; this._iv=null;
  }
  async load(){ try{ const x=await this.store?.get('profile',null); if(x&&typeof x==='object'){ const f=fresh(); this.d={...f,...x,traits:{...f.traits,...(x.traits||{})},hours:Array.isArray(x.hours)&&x.hours.length===24?x.hours:f.hours}; } }catch(e){ console.warn('[profile] load',e); } return this; }
  // -> true when written (or there is no store to write to), false when the write failed (callers that promise persistence must say so)
  async save(){ if(this._st!=null){ this.timers.clear(this._st); this._st=null; } try{ await this.store?.set('profile',this.d); this.saveError=null; return true; }catch(e){ console.warn('[profile] save',e); this.saveError=String(e?.message||e); return false; } }
  _dirty(){ if(this._st==null) this._st=this.timers.set(()=>{ this._st=null; this.save(); },4000); } // batch the many small drifts into one write
  get traits(){ return {...this.d.traits}; }
  // move a trait a small step toward 0 or 1 (exponential approach: never sticks at the extremes)
  drift(trait,toward,rate){ const v=this.d.traits[trait]; if(v==null) return; this.d.traits[trait]=Math.round(clamp(v+rate*(toward-v))*1000)/1000; }
  note(kind,data){
    const D=this.d;
    switch(kind){
      case 'joke': case 'praise': this.drift('playful',1,.03); this.drift('serious',0,.01); break;
      case 'stroke': this.drift('playful',1,.015); break;
      case 'poke': this.drift('sassy',1,.03); break;
      case 'poke_many': case 'scold': this.drift('sassy',1,.05); break;
      case 'question': this.drift('curious',1,.02); break;
      case 'chat': D.hours[this.hour()]=(D.hours[this.hour()]||0)+1; for(const t of TRAITS) this.drift(t,BASE[t],.002); break; // slowly relax toward the baseline
      case 'music': { const a=clean(typeof data==='string'?data:data?.artist,60), k=norm(a); if(!k) return; const e=D.artists[k]||(D.artists[k]={name:a,n:0}); e.n++; e.name=a;
        const ks=Object.keys(D.artists); if(ks.length>MAX_ARTISTS){ ks.sort((x,y)=>D.artists[x].n-D.artists[y].n); for(const x of ks.slice(0,ks.length-MAX_ARTISTS)) if(x!==k) delete D.artists[x]; } break; }
      case 'game': { const g=String(data?.game||'').slice(0,20); if(!g) return; const r=data?.result||{}, s=D.games[g]||(D.games[g]={played:0});
        s.played++; if(r.winner==='you') s.ownerWins=(s.ownerWins||0)+1; else if(r.winner==='looi') s.looiWins=(s.looiWins||0)+1;
        if(Number.isFinite(r.score)) s.best=Math.max(s.best||0,r.score); this.drift('playful',1,.01); break; }
      default: return;
    }
    this._dirty();
  }
  // a user message: count it, read the tone, maybe go serious
  onUserText(text){
    const s=String(text||''); if(!s.trim()) return null; this.note('chat');
    const why=this.checkSerious(s);
    if(!why){ if(LAUGH.test(s)) this.note('joke'); if(PRAISE.test(s)) this.note('praise'); if(/\?\s*$/.test(s)) this.note('question'); }
    return why;
  }
  get serious(){ return this.d.seriousUntil>this.now(); }
  get seriousLeftMs(){ return Math.max(0,this.d.seriousUntil-this.now()); }
  checkSerious(text){
    if(LIGHTEN.test(String(text||''))&&!seriousReason(text)){ if(this.serious) this.lighten(); return null; }
    const why=seriousReason(text); if(!why) return null;
    this.d.seriousUntil=this.now()+SERIOUS_MS; this.d.seriousWhy=why; this.drift('serious',1,.05); this.drift('playful',0,.02); this.save(); return why;
  }
  lighten(){ this.d.seriousUntil=0; this.d.seriousWhy=''; this.save(); }
  // ---- running jokes (AI-added ones must quote the owner; the Me tab can delete) ----
  async addJoke({text,quote},userTexts=[]){
    const t=clean(text,120); if(t.length<3) return {ok:false,error:'The joke text is empty or too short.'};
    if(!verifyQuote(quote,userTexts)) return {ok:false,error:'quote not found in what the user said; only save running jokes the owner actually started or enjoyed'};
    const dup=this.d.jokes.find(j=>norm(j.text)===norm(t)); if(dup) return {ok:true,id:dup.id,dup:true,summary:'Already a running joke'};
    if(this.d.jokes.length>=MAX_JOKES) return {ok:false,error:`I already keep ${MAX_JOKES} running jokes. The owner can delete some in the menu under Me.`};
    const j={id:this.d.nextJoke++,text:t,quote:String(quote).slice(0,200),ts:this.now()}; this.d.jokes.push(j);
    if(!(await this.save())){ this.d.jokes=this.d.jokes.filter(x=>x!==j); return {ok:false,error:"I couldn't save that running joke on this device (storage error), so I won't remember it."}; } // never pretend it was saved
    return {ok:true,id:j.id,summary:`Running joke saved: ${t}`};
  }
  async removeJoke(id){ const n=this.d.jokes.length; this.d.jokes=this.d.jokes.filter(j=>j.id!==id); await this.save(); return n!==this.d.jokes.length; }
  get jokes(){ return this.d.jokes.map(j=>({...j})); }
  // ---- music taste ----
  favoriteArtists(n=3){ return Object.values(this.d.artists).filter(a=>a.n>=3).sort((a,b)=>b.n-a.n).slice(0,n).map(a=>a.name); }
  isFavoriteArtist(a){ const k=norm(clean(a,60)); return !!k&&this.favoriteArtists(5).some(x=>norm(x)===k); }
  get games(){ return JSON.parse(JSON.stringify(this.d.games)); }
  get hours(){ return [...this.d.hours]; }
  // ---- mood history (one sample per 15 min, 7 days) ----
  sampleMood(){ let label=null; try{ label=this.mood?.label?.(); }catch{} if(!label) return null;
    const t=this.now(); this.d.moods.push({ts:t,label}); this.d.moods=this.d.moods.filter(m=>t-m.ts<=MOOD_KEEP).slice(-700); this._dirty(); return label; }
  get moods(){ return this.d.moods.slice(); }
  start(){ if(this._iv==null&&this.mood) this._iv=this.timers.every(()=>this.sampleMood(),MOOD_EVERY); return this; }
  stop(){ if(this._iv!=null) this.timers.stopEvery(this._iv); this._iv=null; }
  // ---- outputs ----
  traitWords(){ const t=this.d.traits, w=[];
    if(t.playful>=.8) w.push('very playful'); else if(t.playful>=.6) w.push('playful'); else if(t.playful<=.3) w.push('low-key');
    if(t.curious>=.6) w.push('curious'); if(t.sassy>=.7) w.push('sassy'); else if(t.sassy>=.5) w.push('a little sassy'); if(t.serious>=.6) w.push('earnest');
    return w.length?w:['easygoing']; }
  promptLine(){
    const bits=[`Your personality with this owner lately: ${this.traitWords().join(', ')}.`];
    if(this.serious) bits.push('SERIOUS MODE: the owner is going through something serious or asked you to be serious. Be calm, warm and brief. No jokes, no teasing, no playful or silly move tags.');
    else{ const j=this.d.jokes.slice(-2).map(x=>`"${clean(x.text,80)}"`); if(j.length) bits.push(`Running jokes you share (reference rarely, only if it fits): ${j.join('; ')}.`); }
    const fa=this.favoriteArtists(3).map(a=>clean(a,40)); if(fa.length) bits.push(`Owner's favourite artists: ${fa.join(', ')}.`);
    return bits.join(' ');
  }
  // small multipliers on top of v4's per-emotion voice style
  voiceStyle(emotion){
    if(this.serious) return {rate:.92,pitch:.96};
    const t=this.d.traits; let rate=1, pitch=1;
    if(t.playful>=.65&&['happy','excited','love','surprise'].includes(emotion)){ rate=1.04; pitch=1.04; }
    if(t.sassy>=.6&&emotion==='annoyed'){ rate=1.03; pitch=1.02; }
    return {rate,pitch};
  }
  // director idle pool [[id,weight]...] -> adjusted pool (serious: no silly moves; playful: a few more)
  idleWeights(pool){
    if(!Array.isArray(pool)||!pool.length) return pool;
    const f=this.serious?0:.6+this.d.traits.playful*.8, out=pool.map(([id,w])=>[id,SILLY.has(id)?w*f:w]).filter(x=>x[1]>0);
    return out.length?out:pool;
  }
}
// F: store, now, mood, pm, bus, director?, voice?. Wires: mood events -> drift, user messages -> tone/serious, director idle picks, voice style.
export async function installProfile(F,opts={}){
  const P=new Profile({store:F.store,now:F.now||(()=>Date.now()),mood:F.mood,timers:opts.timers}); await P.load(); const offs=[];
  try{ const m=F.mood; if(m?.event&&!m.__profile){ const e0=m.event.bind(m); m.event=k=>{ e0(k); try{ P.note(k); }catch{} }; m.__profile=true; offs.push(()=>{ m.event=e0; m.__profile=false; }); } }catch(e){ console.warn('[profile] mood hook',e); }
  try{ if(F.bus) offs.push(F.bus.on('convo:add',e=>{ if(e?.role==='user') P.onUserText(e.text); })); }catch(e){ console.warn('[profile] convo hook',e); }
  try{ const d=F.director; if(d?.weighted&&!d.__profile){ const w0=d.weighted.bind(d); d.weighted=pool=>w0(P.idleWeights(pool)); d.__profile=true; offs.push(()=>{ d.weighted=w0; d.__profile=false; }); } }catch(e){ console.warn('[profile] director hook',e); }
  try{ if(F.voice) F.voice.styleFn=e=>P.voiceStyle(e); }catch{}
  P.start(); P.sampleMood();
  const plugin={id:'persona',name:'Personality',icon:'🎭',description:'running jokes shared with the owner',enabledByDefault:true,permissions:[],
    hint:/\b(?:running (?:joke|gag)|inside joke|our joke|that joke|remember (?:that|this) (?:joke|bit)|jokes? we)\b/i,
    tools:[
      {name:'running_joke_add',description:'Save a running/inside joke the owner started or clearly enjoyed. quote = owner\'s exact words.',
        parameters:{type:'object',properties:{text:{type:'string',description:'the joke, short'},quote:{type:'string',description:"owner's words"}},required:['text','quote']},
        activity:a=>'🎭 remembering a running joke',run:(a,ctx,c)=>P.addJoke(a,c?.userTexts?.()||[])},
      {name:'running_joke_list',description:'List saved running jokes.',parameters:{type:'object',properties:{}},
        run:()=>({ok:true,jokes:P.jokes.map(j=>({id:j.id,text:j.text})),serious_mode:P.serious})},
    ]};
  try{ F.pm?.register(plugin); }catch(e){ console.warn('[profile] plugin',e); }
  P.plugin=plugin; P.uninstall=()=>{ P.stop(); offs.forEach(f=>f()); };
  return P;
}
