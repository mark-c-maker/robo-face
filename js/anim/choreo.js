// Choreographer: the single gatekeeper for animations. One main move at a time; priority, cooldown, mutual-exclusion and queue rules live here,
// so nothing can drink while crying or sleeping. Drives the face pose layer, gaze, particle effects, sound and hub commands from keyframes.
export class Choreo{
  constructor({face,anim,sfx,hub,reg,now=()=>performance.now(),ctx=()=>({asleep:false,speaking:false}),onEnd=()=>{}}){
    Object.assign(this,{face,anim,sfx,hub,reg,now,ctx,onEnd}); this.cur=null; this.last=new Map(); this.q=null;
    anim?.hooks?.push(dt=>this.update(dt));
  }
  get idle(){ return !this.cur; }
  get current(){ return this.cur?.def.id||null; }
  can(id,opts={}){ return this._check(id,opts).ok; }
  _check(id,{force=false,src='app'}={}){
    const d=this.reg.get(id); if(!d) return {ok:false,reason:'unknown'};
    if(force) return {ok:true,d};
    const c=this.ctx(), t=this.now(), no=reason=>({ok:false,reason,d});
    if(d.needs==='awake'&&c.asleep) return no('asleep');
    if(d.needs==='asleep'&&!c.asleep) return no('awake');
    if(c.speaking&&!d.whileTalking&&src!=='ai') return no('speaking');
    if(t-(this.last.get(id)??-Infinity)<d.cd) return no('cooldown');
    const cur=this.cur?.def;
    if(cur){
      const blocked=d.pri<9&&cur.groups.some(g=>d.excl.includes(g));
      const wins=d.pri>cur.pri||(d.pri===cur.pri&&cur.interruptible);
      if(blocked) return no('excluded');
      if(!wins) return no('busy');
    }
    return {ok:true,d};
  }
  // opts: {force, silent (no sound), keep (legacy props: don't change face state), src: 'app'|'ai'|'idle'|'user', queue}
  play(id,opts={}){
    const r=this._check(id,opts);
    if(!r.ok){ if(r.d?.queue||opts.queue){ if(['busy','excluded'].includes(r.reason)) this.q={id,opts:{...opts,queue:false},exp:this.now()+2500}; } return {ok:false,reason:r.reason}; }
    const d=r.d; if(this.cur) this._end(true);
    this.last.set(id,this.now()); this.cur={def:d,t:0,i:0,silent:!!opts.silent,color:opts.color||null};
    if(d.legacy){
      const [emo,glyph,motion,fx]=d.legacy; if(this.anim.cur) this.anim.stop();
      this.anim.play(emo,glyph,motion,fx,!!opts.keep);
      if(!opts.silent){ const s={sip:'gulp',munch:'munch',wave:'hello',pop:'pop'}[motion]; if(s) this.sfx?.play(s); }
    }else{ if(this.anim?.cur) this.anim.stop(); this.update(0); }
    return {ok:true,id};
  }
  update(dt){
    const c=this.cur; if(!c){ if(this.q) this._drain(); return; }
    c.t+=dt; const kf=c.def.kf;
    while(c.i<kf.length&&kf[c.i].t<=c.t) this._apply(kf[c.i++],c);
    if(c.t>=c.def.dur) this._end(false);
  }
  _apply(k,c){
    if(k.pose) this.face.setPose(c.color?{...k.pose,c:c.color}:k.pose);
    if(k.g) this.face.gaze(k.g[0],k.g[1],k.g[2]);
    if(k.fx){ const [n,s]=Array.isArray(k.fx)?k.fx:[k.fx,2]; this.anim.fx(n,s); (c.fx??=new Set()).add(n); }
    if(k.snd&&!c.silent) this.sfx?.play(k.snd);
    if(k.hub) this.hub?.send?.(k.hub);
    if(k.prop){ if(this.anim.cur) this.anim.stop(); this.anim.play(null,k.prop[0],k.prop[1],null,true); }
  }
  _end(interrupted){
    const c=this.cur; if(!c) return; this.cur=null;
    if(!c.def.legacy){ this.face.clearPose(); if(interrupted&&c.fx) this.anim.dropFx?.([...c.fx]); if(!interrupted&&c.def.end) this.face.setState(c.def.end); }
    else if(interrupted&&this.anim.cur) this.anim.stop();
    if(!interrupted){ this.onEnd(c.def.id); if(this.q) this._drain(); }
  }
  _drain(){ const q=this.q; this.q=null; if(q&&this.now()<q.exp) this.play(q.id,q.opts); }
  stop(){ this.q=null; this._end(true); if(this.anim?.cur) this.anim.stop(); }
}
