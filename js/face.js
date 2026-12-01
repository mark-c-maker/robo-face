// LOOI-style face. One state variable (face.state); every parameter eases toward that state's targets.
const S=o=>({h:1,w:1,tilt:0,smile:0,y:0,droop:0,l:1,r:1,love:0,bob:0,shk:0,blush:0,c:[120,220,255],...o});
export const STATES={
  idle:S({}), asleep:S({h:.16,y:.05,bob:.004,c:[70,100,130]}),
  listening:S({h:1.25,w:.9,tilt:-.05,y:-.05,c:[125,255,200]}),
  thinking:S({h:.6,tilt:.25,y:-.08,l:1.1,r:.8,c:[255,200,100]}),
  happy:S({h:.85,w:1.05,smile:.6,bob:.01,c:[255,170,200]}),
  joy:S({h:.8,w:1.1,smile:.85,bob:.04,c:[255,210,90]}),
  surprise:S({h:1.5,w:1.1,y:-.04,c:[230,245,255]}),
  curious:S({h:1.1,l:.85,r:1.25,c:[120,200,255]}),
  angry:S({h:.8,w:1.05,tilt:.55,shk:.012,c:[255,70,70]}),
  sad:S({h:.8,w:.95,tilt:-.55,y:.06,droop:.1,c:[130,150,255]}),
  mischief:S({h:.8,tilt:.3,smile:.45,l:1.1,r:.55,c:[190,110,255]}),
  love:S({love:1,bob:.015,c:[255,100,150]}),
  sleepy:S({h:.5,y:.04,droop:.45,c:[110,150,190]}),
  annoyed:S({h:.7,w:1.05,tilt:.1,droop:.4,c:[200,200,140]}),
  wink:S({h:.9,smile:.5,l:.08,c:[255,200,120]}),
};
const KEYS=['h','w','tilt','smile','y','droop','l','r','love','bob','shk','blush'];
export class Face{
  constructor(cv){ this.cv=cv; this.ctx=cv.getContext('2d'); this.state='asleep'; this.talking=false; this.over=null; this.pos={lx:0,rx:0,ey:0,my:0};
    this.p={...STATES.asleep,c:[...STATES.asleep.c],mouth:0}; this.blink=1; this.bt=-1; this.nb=2; this.t=0;
    this.g={x:0,y:0,tx:0,ty:0,n:1}; this.last=performance.now(); this.ov=null; this.gz=null;
    addEventListener('resize',()=>this.resize()); this.resize(); requestAnimationFrame(n=>this.loop(n)); }
  setState(s){ if(STATES[s]) this.state=s; }
  setTalking(b){ this.talking=b; }
  pulse(v=1){ this.kick=Math.min(1.5,Math.max(this.kick||0,v)); } // v5: music beat / bass hit makes the eyes swell for a moment
  // Pose layer used by the choreographer: a full param set (+ optional mouth, k=ease speed, gk=gaze speed) that overrides the state's targets.
  setPose(o){ this.ov=o||null; }
  clearPose(){ this.ov=null; }
  gaze(x,y,ms=1200){ this.gz={x,y,u:performance.now()+ms}; }
  resize(){ const d=devicePixelRatio||1; this.W=innerWidth; this.H=innerHeight; this.cv.width=this.W*d; this.cv.height=this.H*d; this.ctx.setTransform(d,0,0,d,0,0); }
  loop(now){ const dt=Math.min(.05,(now-this.last)/1000); this.last=now; this.t+=dt; this.update(dt); this.over?.update(dt); this.draw(); this.over?.draw(this.ctx); requestAnimationFrame(n=>this.loop(n)); }
  update(dt){
    const T=this.ov?{...STATES[this.state],...this.ov}:STATES[this.state], p=this.p, k=1-Math.exp(-dt*(this.ov?.k||9));
    for(const q of KEYS) p[q]+=(T[q]-p[q])*k; for(let i=0;i<3;i++) p.c[i]+=(T.c[i]-p.c[i])*k;
    const m=this.talking?Math.max(0,.35+.35*Math.sin(this.t*14)*Math.sin(this.t*5.3)+.15*Math.random()):(this.ov?.mouth||0);
    p.mouth+=(m-p.mouth)*(1-Math.exp(-dt*18));
    this.nb-=dt; if(this.nb<=0&&this.bt<0){ this.bt=0; this.nb=(this.state==='sleepy'?4:2)+Math.random()*3.5; }
    if(this.bt>=0){ this.bt+=dt/.16; this.blink=Math.min(1,Math.abs(1-this.bt*2)); if(this.bt>=1){ this.bt=-1; this.blink=1; } }
    const g=this.g, s=this.state; g.n-=dt;
    if(g.n<=0){ g.n=1+Math.random()*2.5; const z={angry:.1,love:.1,listening:.3,surprise:.2,asleep:0}[s]??1.2;
      g.tx=s==='thinking'?.7:s==='curious'?.8:(Math.random()-.5)*z; g.ty=s==='thinking'?-.6:(Math.random()-.5)*.5*(z>.5?1:.3); }
    if(this.gz){ if(performance.now()<this.gz.u){ g.tx=this.gz.x; g.ty=this.gz.y; } else this.gz=null; }
    this.kick=(this.kick||0)*Math.exp(-dt*7); // v5: beat pulse decays
    const gk=1-Math.exp(-dt*(this.ov?.gk||6)); g.x+=(g.tx-g.x)*gk; g.y+=(g.ty-g.y)*gk;
  }
  draw(){
    const {ctx:c,W,H,p,g,t}=this, kk=this.kick||0, ew=Math.min(W*.26,H*.2)*p.w*(1+kk*.08), bh=Math.min(W*.34,H*.27)*(1+kk*.16);
    c.globalAlpha=1; c.fillStyle='#05070b'; c.fillRect(0,0,W,H);
    const col=`rgb(${p.c.map(Math.round)})`, cy=H*(.4+p.y)+g.y*ew*.15+Math.sin(t*7)*H*p.bob, sx=Math.sin(t*45)*W*p.shk;
    this.pos={lx:W*.28,rx:W*.72,ey:cy+bh*p.h*.5,my:cy+bh*p.h*.6+H*.05};
    c.shadowColor=col; c.shadowBlur=40;
    for(const side of [-1,1]){
      const eh=bh*p.h*(side<0?p.l:p.r)*this.blink, cx=W/2+side*W*.22+g.x*ew*.3+sx, top=cy-eh/2, bot=cy+eh/2;
      if(p.love>.02){ c.globalAlpha=p.love; c.fillStyle=col; const s=ew*.8*(1+.08*Math.sin(t*8));
        c.beginPath(); c.moveTo(cx,cy+s*.45); c.bezierCurveTo(cx-s,cy-s*.1,cx-s*.45,cy-s*.85,cx,cy-s*.3);
        c.bezierCurveTo(cx+s*.45,cy-s*.85,cx+s,cy-s*.1,cx,cy+s*.45); c.fill(); }
      if(p.love>.98) continue;
      c.globalAlpha=1-p.love; c.save(); c.beginPath(); c.roundRect(cx-ew/2,top,ew,Math.max(eh,3),ew*.38); c.clip();
      c.fillStyle=col; c.fillRect(cx-ew,top-4,ew*2,eh+8); c.shadowBlur=0; c.fillStyle='#05070b';
      const ix=cx-side*ew/2, ox=cx+side*ew/2, d=p.tilt*eh*.9; // tilt>0 angry, <0 sad
      c.beginPath(); c.moveTo(ix,top-10); c.lineTo(ox,top-10); c.lineTo(ox,top-d); c.lineTo(ix,top+d); c.fill();
      if(p.droop>.01) c.fillRect(cx-ew,top-10,ew*2,eh*p.droop+10);
      if(p.smile>.02){ c.beginPath(); c.ellipse(cx,bot+eh*.75-p.smile*eh*.9,ew*.8,eh*.6,0,0,7); c.fill(); }
      c.fillStyle='#ffffff55'; c.beginPath(); c.arc(cx+g.x*ew*.12-ew*.18,top+eh*.28,ew*.07,0,7); c.fill();
      c.restore(); c.shadowBlur=40;
    }
    c.globalAlpha=1;
    if(p.blush>.02){ c.save(); c.shadowBlur=0; c.globalAlpha=Math.min(1,p.blush)*.55; c.fillStyle='#ff6f91';
      for(const side of [-1,1]){ c.beginPath(); c.ellipse(W/2+side*W*.22+g.x*ew*.3,cy+bh*p.h*.5+ew*.22,ew*.42,ew*.14,0,0,7); c.fill(); } c.restore(); c.globalAlpha=1; }
    if(p.mouth>.03){ c.fillStyle=col; c.beginPath(); c.ellipse(W/2,cy+bh*p.h*.6+H*.05,W*.05,Math.max(2,p.mouth*H*.03),0,0,7); c.fill(); }
    c.shadowBlur=0;
  }
}
