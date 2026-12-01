// Sound effects synthesised with WebAudio (no audio files). Each effect is a few notes/noise bursts.
export class Sfx{
  constructor(){ this.on=true; this.vol=1; this.ctx=null; this.AC=typeof AudioContext!=='undefined'?AudioContext:null; }
  get c(){ if(!this.ctx&&this.AC) this.ctx=new this.AC(); if(this.ctx?.state==='suspended') this.ctx.resume?.(); return this.ctx; }
  // one oscillator note: f->f2 glide, with attack/decay envelope
  tone({f=440,f2,d=.15,type='sine',v=.12,at=0}){
    const c=this.c; if(!c) return; const t=c.currentTime+at, o=c.createOscillator(), g=c.createGain();
    o.type=type; o.frequency.setValueAtTime(f,t); if(f2) o.frequency.exponentialRampToValueAtTime(Math.max(20,f2),t+d);
    g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(v*this.vol,t+Math.min(.02,d/3)); g.gain.exponentialRampToValueAtTime(.0001,t+d);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t+d+.02);
  }
  noise({d=.2,v=.08,at=0,lp=2000}){
    const c=this.c; if(!c) return; const t=c.currentTime+at, n=Math.max(1,Math.floor(c.sampleRate*d)), b=c.createBuffer(1,n,c.sampleRate), a=b.getChannelData(0);
    for(let i=0;i<n;i++) a[i]=(Math.random()*2-1)*(1-i/n);
    const s=c.createBufferSource(), fl=c.createBiquadFilter(), g=c.createGain(); fl.type='lowpass'; fl.frequency.value=lp; s.buffer=b;
    g.gain.value=v*this.vol; s.connect(fl); fl.connect(g); g.connect(c.destination); s.start(t);
  }
  play(name){ if(!this.on) return false; const fn=LIB[name]; if(!fn) return false; try{ fn(this); return true; }catch(e){ console.warn('[sfx]',name,e); return false; } }
}
const seq=(s,notes,o={})=>notes.forEach((f,i)=>s.tone({f,d:o.d||.12,type:o.type||'sine',v:o.v||.1,at:i*(o.gap||.1)}));
import {extendLib} from './sfx2.js';
export const LIB={
  blip:s=>s.tone({f:880,d:.08}), chirp:s=>s.tone({f:600,f2:1200,d:.14,type:'triangle'}), pop:s=>s.tone({f:400,f2:900,d:.07,type:'square',v:.07}),
  hello:s=>seq(s,[660,880,1100],{gap:.09}), bye:s=>seq(s,[880,660,440],{gap:.11}),
  laugh:s=>{ for(let i=0;i<5;i++) s.tone({f:520+(i%2)*90,f2:420+(i%2)*90,d:.1,type:'triangle',v:.1,at:i*.14}); },
  giggle:s=>{ for(let i=0;i<4;i++) s.tone({f:900+i*60,f2:1100+i*60,d:.07,type:'triangle',v:.08,at:i*.09}); },
  snicker:s=>{ for(let i=0;i<3;i++) s.tone({f:330,f2:260,d:.09,type:'sawtooth',v:.05,at:i*.13}); },
  sob:s=>{ for(let i=0;i<3;i++) s.tone({f:420-i*40,f2:300-i*40,d:.32,type:'sine',v:.1,at:i*.4}); },
  gasp:s=>{ s.noise({d:.25,v:.07,lp:3500}); s.tone({f:500,f2:900,d:.2,type:'triangle',v:.05}); },
  yawn:s=>{ s.tone({f:300,f2:480,d:.7,type:'sine',v:.08}); s.tone({f:480,f2:200,d:.9,type:'sine',v:.08,at:.7}); },
  snore:s=>{ for(let i=0;i<2;i++){ s.noise({d:.5,v:.07,lp:500,at:i*1.4}); s.tone({f:90,f2:70,d:.5,type:'sawtooth',v:.04,at:i*1.4}); } },
  sigh:s=>{ s.noise({d:.7,v:.05,lp:1200}); s.tone({f:360,f2:220,d:.7,v:.05}); },
  hmm:s=>{ s.tone({f:200,f2:240,d:.5,type:'sine',v:.08}); }, huff:s=>s.noise({d:.25,v:.09,lp:1500}), growl:s=>s.tone({f:110,f2:80,d:.7,type:'sawtooth',v:.08}),
  whistle:s=>{ s.tone({f:1200,f2:1800,d:.3,v:.07}); s.tone({f:1800,f2:1300,d:.35,v:.07,at:.32}); },
  hum:s=>seq(s,[392,440,494,440,392],{gap:.28,d:.26,v:.07}),
  whoosh:s=>{ s.noise({d:.4,v:.06,lp:3000}); }, boing:s=>s.tone({f:200,f2:700,d:.3,type:'sine',v:.1}),
  ding:s=>s.tone({f:1320,d:.5,v:.1}), sparkle:s=>seq(s,[1400,1800,2200,2600],{gap:.06,d:.1,v:.05}),
  alarm:s=>{ for(let i=0;i<6;i++) s.tone({f:i%2?880:1175,d:.14,type:'square',v:.06,at:i*.17}); },
  fanfare:s=>seq(s,[523,659,784,1047],{gap:.13,d:.22,type:'triangle',v:.1}), tada:s=>seq(s,[784,1047,1319],{gap:.1,d:.3,type:'triangle',v:.1}),
  sneeze:s=>{ s.tone({f:600,f2:900,d:.25,type:'triangle',v:.05}); s.noise({d:.2,v:.12,lp:4000,at:.28}); },
  hic:s=>s.tone({f:700,f2:450,d:.07,type:'square',v:.07}), shiver:s=>{ for(let i=0;i<8;i++) s.tone({f:900,d:.04,type:'square',v:.03,at:i*.05}); },
  gulp:s=>s.tone({f:220,f2:120,d:.12,v:.1}), munch:s=>{ for(let i=0;i<3;i++) s.noise({d:.07,v:.09,lp:900,at:i*.16}); },
  kiss:s=>s.tone({f:1000,f2:1600,d:.09,type:'triangle',v:.08}), wow:s=>s.tone({f:300,f2:900,d:.5,type:'triangle',v:.08}), oops:s=>seq(s,[500,380],{gap:.14,d:.16}),
  tick:s=>s.tone({f:1800,d:.03,type:'square',v:.04}), drum:s=>{ for(let i=0;i<4;i++) s.tone({f:140,f2:80,d:.1,v:.1,at:i*.12}); },
  beat:s=>s.tone({f:120,f2:60,d:.12,v:.12}), tap:s=>s.tone({f:500,f2:350,d:.05,type:'square',v:.05}),
};
extendLib(LIB); // v5 sounds (js/audio/sfx2.js)
