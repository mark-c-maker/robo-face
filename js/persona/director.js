// Director: turns events (camera, touch, reminders, time) into reactions on its own, independent of the AI.
// It asks the Choreographer to animate and the Proactive policy whether LOOI may speak. The AI is only consulted for *what* to say.
const INTEREST={animals:['cat','dog','bird','horse','sheep','cow','elephant','bear','zebra','giraffe','teddy bear'],
  food:['banana','apple','sandwich','orange','broccoli','carrot','hot dog','pizza','donut','cake','bowl'],
  drinks:['cup','bottle','wine glass'],tech:['laptop','keyboard','mouse','cell phone','tv','remote'],plants:['potted plant','vase'],books:['book']};
export const LIKE=new Map(); for(const [cat,list] of Object.entries(INTEREST)) for(const w of list) LIKE.set(w,cat);
export const GREET={morning:['Morning! Ready when you are.','Hey, good morning.'],afternoon:['Hey, welcome back!','There you are.'],evening:['Hey you. Good to see you.','Evening! How was today?'],late:["Still up? Okay, I'm up too.",'Late night, huh?']};
const part=h=>h<5?'late':h<12?'morning':h<17?'afternoon':h<22?'evening':'late';
export const fmtAway=ms=>{ const m=Math.round(ms/60000); return m<60?`${m} minutes`:`${Math.round(m/6)/10} hours`; };
const IDLE_AWAKE=[['lookaround',3],['tilt',2],['ponder',1],['daydream',1],['whistle',.5],['hum',.5],['eavesdrop',.8],['sway',.5],['brainstorm',.5],['readbook',.3]], IDLE_LOW=[['yawn',3],['nodoff',2],['lookaround',1],['bored',1],['catnap',.8]];
const FACTOR={quiet:1.8,normal:1,chatty:.6};
export class Director{
  // env: {mode(),busy(),speaking(),idle(),wake(),say(text,mood),askEvent(text,label)->Promise<'spoke'|'quiet'|'error'|'cancel'>,toast(msg),muted(),camera(),personVisible()}
  // gameActive(): a v5 game is running (boot.js publishes the games feature on globalThis.__looi5, as app.js already reads it). During a game LOOI is never "idle"
  // (no idle/offended/sulk/stretch moves between throws) and camera events other than presence ticks and 'leave' are game input, not things to react to or talk about.
  constructor({choreo,proactive,mood,env,now=Date.now,rng=Math.random,gameActive=()=>{ try{ return !!globalThis.__looi5?.games?.active; }catch{ return false; } }}){
    Object.assign(this,{choreo,proactive,mood,env,now,rng,gameActive});
    this.leftAt=0; this.lastReact=0; this.awaitReply=0; this.ignored=0; this.presence={start:0,last:0}; this.nextIdle=now()+8000; this.log=[];
  }
  _game(){ try{ return !!this.gameActive(); }catch{ return false; } }
  _idle(){ return !this._game()&&this.env.idle(); }
  pick(a){ return a[this.rng()*a.length|0]; }
  weighted(pool){ let r=this.rng()*pool.reduce((s,p)=>s+p[1],0); for(const [id,w] of pool){ if((r-=w)<=0) return id; } return pool[0][0]; }
  userActive(){ this.awaitReply=0; this.ignored=0; }
  // v5.3 quiet helper: no AI chatter and no sound effects for camera reactions, unless the owner turned chatty AI comments on (Me tab)
  _chatter(){ return this.proactive.cfg?.aiChatter!==false; }
  _sounds(){ const p=this.proactive; return (this._chatter()||p.cfg?.level==='chatty')&&!p.inQuietHours?.()&&!p.dndActive?.(); }
  _spoke(){ this.awaitReply=this.now(); }
  // ---------- camera ----------
  onVision(e){
    const t=this.now(), env=this.env;
    if(e.type==='tick'){
      if(env.personVisible()){ if(!this.presence.start) this.presence.start=t; this.presence.last=t; }
      else if(this.presence.start&&t-this.presence.last>180000) this.presence.start=0;
      return;
    }
    if(e.type!=='leave'&&this._game()) return;
    if(e.type==='arrive') return this._arrive();
    if(e.type==='leave'){ this.leftAt=t; this.presence.start=0; if(env.mode()==='awake'&&!env.busy()&&!env.speaking()) this.choreo.play('goodbye',{src:'vision',...(this._sounds()?{}:{silent:true})}); return; }
    if(env.mode()!=='awake') return;
    if(e.type==='gesture'){ if(e.name==='Thumb_Up') this.mood.event('praise'); else if(e.name==='Thumb_Down') this.mood.event('thumbs_down'); }
    if(e.type==='object'){ const c=LIKE.get(e.label); if(c) this.mood.like(c); }
    if(t-this.lastReact<6000||env.busy()||env.speaking()) return;
    const id=e.type==='object'?'obj.'+e.label:e.type==='gesture'?'gest.'+e.name:'scene.'+e.type;
    if(!this.choreo.reg.has(id)) return;
    if(!this.choreo.play(id,{src:'vision',...(this._sounds()?{}:{silent:true})}).ok) return;
    this.lastReact=t;
    const say={object:`you just noticed a ${e.label}${e.first?' (first time ever seeing one)':''}`,gesture:`they made a ${e.name} hand gesture`,dark:'the room just got dark',crowd:'several people are here now'}[e.type];
    if(!say||(e.type==='object'&&!e.first)||!this._chatter()) return;   // quiet helper: a face, never an AI comment
    const pri=e.type==='gesture'?2:1, d=this.proactive.decide({key:'vision:'+e.type+(e.label||e.name||''),pri,cd:60000});
    if(d.action!=='speak') return;
    this._spoke(); env.askEvent(`[event: ${say}] (reply exactly [quiet] if it isn't worth saying aloud)`,say);
  }
  async _arrive(){
    const t=this.now(), env=this.env, m=env.mode(); if(m==='off') return;
    const away=this.leftAt?t-this.leftAt:0, long=!this.leftAt||away>5*60000;
    // v5.3: the quiet helper may answer an arrival with its spoken rundown (no AI). Then, or when AI chatter is off, the greeting is just a face.
    let handled=false; try{ handled=!!env.arrived?.({away,first:!this.leftAt}); }catch(err){ console.warn('[director] arrived',err); }
    if(handled||!this._chatter()){ if(m==='awake'&&!handled) this.choreo.play('hello',{silent:true,src:'vision'}); this.mood.event('greet'); return; }
    const d=this.proactive.decide({key:'arrive',pri:2,cd:long?0:10*60000,emote:true});
    if(d.action==='drop') return;
    if(d.action==='emote'){ if(m==='awake') this.choreo.play('hello',{silent:true,src:'vision'}); return; }
    if(m==='asleep'){ this.choreo.play('wakeup',{force:true}); env.wake(); }
    this.choreo.play('hello',{queue:true,src:'vision'}); this.mood.event('greet'); this._spoke();
    const txt=`[event: your owner just walked in${away>60000?` after ${fmtAway(away)} away`:''}. Greet them in your own way, briefly, like a friend would.]`;
    const r=await env.askEvent(txt,'owner arrived');
    if(r==='error'&&!env.muted()) env.say(this.pick(GREET[part(new Date(t).getHours())]),'happy');
  }
  // ---------- reminders / touch ----------
  onReminder(r){
    const env=this.env; this.choreo.play('alarm',{force:true}); env.toast('⏰ '+r.text+(r.missed?' (missed while off)':''));
    if(r.missed) return;
    const d=this.proactive.decide({key:'reminder'+r.id,pri:3});
    if(d.action==='speak'&&env.mode()!=='off'&&!env.muted()){ if(env.mode()==='asleep') env.wake(); env.say('Reminder: '+r.text,'surprise'); }
  }
  touch(kind,lines={}){
    const env=this.env; if(env.speaking()||env.busy()) return;
    const say=k=>{ if(lines[k]&&!env.muted()) env.say(this.pick(lines[k]),k==='love'?'love':'annoyed'); };
    this.userActive();
    if(kind==='tap'){ this.choreo.play('boop',{force:true}); }
    else if(kind==='annoy'){ this.mood.event('poke'); this.choreo.play('huff',{force:true}); say('annoy'); }
    else if(kind==='angry'){ this.mood.event('poke_many'); this.choreo.play('rage',{force:true}); say('angry'); }
    else if(kind==='stroke'){ this.mood.event('stroke'); this.choreo.play(this.rng()<.3?'ticklish':'inlove',{force:true}); say('love'); }
  }
  // ---------- time (call once a second) ----------
  tick(){
    const t=this.now(), env=this.env;
    if(this.awaitReply&&t-this.awaitReply>25000){
      this.awaitReply=0; this.ignored++; this.mood.event('ignored');
      if(this.ignored===2&&this._chatter()&&env.mode()!=='off'&&this._idle()){ this.choreo.play('offended',{src:'idle'});
        const d=this.proactive.decide({key:'offended',pri:1,cd:30*60000}); if(d.action==='speak'&&!env.muted()) env.say(this.pick(['Okay. I see how it is.','Wow. Ignoring me. Cool cool.',"I'm not mad. I'm just... noting it."]),'annoyed'); }
      else if(this.ignored>=3){ this.proactive.backOff(); this.ignored=0; if(this._idle()) this.choreo.play('sulk',{src:'idle'}); }
    }
    const m=env.mode(); if(m==='off'||!this._idle()) return;
    if(t>=this.nextIdle){
      const lvl=this.proactive.cfg.level, f=FACTOR[lvl]||1, asleep=m==='asleep';
      this.nextIdle=t+(asleep?30000+this.rng()*40000:9000+this.rng()*13000)*f;
      const loud=lvl==='chatty'&&!this.proactive.inQuietHours()&&!this.proactive.dndActive()&&!env.muted();
      if(asleep) this.choreo.play('snore',{src:'idle',silent:!loud});
      else this.choreo.play(this.weighted(this.mood.s.energy<.4?IDLE_LOW:IDLE_AWAKE),{src:'idle',silent:!loud});
    }
    if(this._chatter()&&this.presence.start&&t-this.presence.start>90*60000){
      this.presence.start=t; const d=this.proactive.decide({key:'break',pri:1,cd:90*60000,emote:true});
      if(d.action==='speak'&&m==='awake'&&!env.muted()){ this.choreo.play('stretch',{src:'idle'}); env.say("You've been at it a while. Stretch break?",'happy'); this._spoke(); }
      else if(d.action==='emote'&&m==='awake') this.choreo.play('stretch',{src:'idle',silent:true});
    }
  }
}
