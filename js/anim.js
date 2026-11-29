// Prop + particle overlay drawn on top of the face. Emoji-based and procedural.
import {FXD,PRESET} from './data.js';
export class Anim{
  constructor(face){ this.f=face; this.parts=[]; this.fxs=new Map(); this.cur=null; this.onEnd=()=>{}; this.hooks=[]; face.over=this; }
  get busy(){ return !!this.cur; }
  fx(name,sec=3){ if(FXD[name]) this.fxs.set(name,{u:performance.now()+sec*1000,a:this.fxs.get(name)?.a||0}); }
  play(emo,glyph,motion,fx,keep){ if(this.cur) return false;
    this.cur={g:glyph,m:motion,t:0,d:{sip:2.6,munch:2.8,hold:2.6,wave:2.2,pop:2,fly:3}[motion]||2,keep};
    if(!keep) this.f.setState(emo); if(fx) this.fx(fx,this.cur.d+.5); return true; }
  preset(n){ const p=PRESET.get(n); return !!p&&this.play(p[0],p[1],p[2],p[3],true); }
  dropFx(names){ for(const n of names){ this.fxs.delete(n); const g=FXD[n]&&FXD[n][0]; if(g) this.parts=this.parts.filter(p=>p.g!==g); } } // remove just these effects (emitters + live particles)
  stop(){ this.cur=null; this.parts=[]; this.fxs.clear(); this.f.setTalking(false); }
  update(dt){
    for(const h of this.hooks) h(dt);
    const {W,H,pos:P}=this.f, n=performance.now();
    for(const [k,s] of this.fxs){ if(n>s.u){ this.fxs.delete(k); continue; } const d=FXD[k]; s.a+=d[3]*dt;
      while(s.a>=1){ s.a--; const r=Math.random(), [x,y]={eyes:[r<.5?P.lx:P.rx,P.ey],top:[r*W,-.03*H],around:[W*(.12+.76*Math.random()),H*(.12+.55*Math.random())],
        side:[P.lx+W*.06,P.ey-H*.12],corner:[W*.82,H*.18],bottom:[W*(.2+.6*r),H*.78]}[d[1]];
        this.parts.push({g:d[0],x,y,vy:d[2]*H,life:d[4],age:0,s:H*(d[1]==='top'?.03:.045)}); } }
    for(const p of this.parts){ p.age+=dt; p.y+=p.vy*dt; } this.parts=this.parts.filter(p=>p.age<p.life);
    const q=this.cur; if(q){ q.t+=dt; if(q.t>=q.d){ this.cur=null; if(!q.keep){ this.f.setTalking(false); this.onEnd(); } } }
  }
  glyph(c,g,x,y,s,rot,a){ c.save(); c.globalAlpha=Math.max(0,a); c.shadowBlur=0; c.translate(x,y); c.rotate(rot);
    c.font=`${s}px system-ui,"Noto Color Emoji",sans-serif`; c.textAlign='center'; c.textBaseline='middle'; c.fillText(g,0,0); c.restore(); }
  draw(c){
    const {W,H,pos:P}=this.f;
    for(const p of this.parts) this.glyph(c,p.g,p.x,p.y,p.s,0,Math.min(1,p.age/.2,(p.life-p.age)/.4));
    const q=this.cur; if(!q) return;
    const u=q.t/q.d, env=Math.min(1,q.t/.25,(q.d-q.t)/.25); let x=W/2, y=H*.72, rot=0, s=H*.11*env;
    if(q.m==='sip'){ const k=u<.25?u/.25:u<.75?1:(1-u)/.25; y+=(P.my+H*.03-y)*k; rot=-.55*k+(k>.9?Math.sin(q.t*12)*.05:0); if(!q.keep) this.f.setTalking(k>.9&&Math.sin(q.t*10)>0); }
    else if(q.m==='munch'){ y=P.my+H*.02+Math.sin(q.t*14)*H*.008; s*=1-.7*u; if(!q.keep) this.f.setTalking(true); }
    else if(q.m==='hold'){ y+=Math.sin(q.t*3)*H*.01; rot=Math.sin(q.t*2)*.08; }
    else if(q.m==='wave'){ x=W*.82; y=H*.62; rot=Math.sin(q.t*8)*.4; }
    else if(q.m==='pop') s*=1+.15*Math.sin(Math.min(q.t/.35,1)*Math.PI);
    else if(q.m==='fly'){ x=-W*.1+u*W*1.2; y=H*.74-Math.sin(u*Math.PI)*H*.08; s=H*.11; }
    this.glyph(c,q.g,x,y,s,rot,q.m==='fly'?1:env);
  }
}
