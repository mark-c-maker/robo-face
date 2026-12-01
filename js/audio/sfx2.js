// v5 sound effects, merged into sfx.js LIB at load (extendLib). Same rules: synthesized with WebAudio, no audio files, each a few notes or noise bursts.
// s is the Sfx instance: s.tone({f,f2,d,type,v,at}) and s.noise({d,v,at,lp}).
const seq=(s,notes,o={})=>notes.forEach((f,i)=>s.tone({f,d:o.d||.12,type:o.type||'sine',v:o.v||.1,at:(o.at||0)+i*(o.gap||.1)}));
export const LIB2={
  cheer:s=>{ s.noise({d:1.2,v:.09,lp:2500}); seq(s,[523,659,784],{gap:.12,d:.25,type:'triangle',v:.08,at:.1}); },
  roar:s=>{ s.noise({d:1.6,v:.12,lp:1800}); s.noise({d:1.2,v:.08,lp:4000,at:.3}); },
  horn:s=>{ s.tone({f:233,d:.6,type:'sawtooth',v:.07}); s.tone({f:233,d:.9,type:'sawtooth',v:.07,at:.7}); },
  buzzer:s=>s.tone({f:150,d:.6,type:'square',v:.06}),
  ref:s=>{ s.tone({f:2600,d:.12,type:'square',v:.04}); s.tone({f:2600,d:.35,type:'square',v:.04,at:.18}); },
  levelup:s=>seq(s,[523,784,1047,1568],{gap:.08,d:.14,type:'square',v:.05}),
  powerdown:s=>s.tone({f:900,f2:120,d:.9,type:'triangle',v:.08}),
  powerup:s=>s.tone({f:150,f2:1200,d:.8,type:'triangle',v:.08}),
  charge:s=>{ for(let i=0;i<4;i++) s.tone({f:400+i*150,d:.08,type:'sine',v:.07,at:i*.12}); },
  stomach:s=>{ s.tone({f:90,f2:60,d:.5,type:'sawtooth',v:.05}); s.tone({f:70,f2:110,d:.4,type:'sawtooth',v:.04,at:.45}); },
  scan:s=>{ for(let i=0;i<6;i++) s.tone({f:1200+(i%2)*300,d:.05,type:'square',v:.03,at:i*.09}); },
  shutter:s=>{ s.noise({d:.05,v:.1,lp:6000}); s.noise({d:.05,v:.08,lp:6000,at:.08}); },
  countdown:s=>seq(s,[660,660,660,990],{gap:.5,d:.12,type:'square',v:.05}),
  win:s=>seq(s,[659,784,1047,1319,1568],{gap:.09,d:.16,type:'triangle',v:.09}),
  lose:s=>seq(s,[392,370,349,330],{gap:.22,d:.25,type:'sawtooth',v:.05}),
  tie:s=>seq(s,[523,523],{gap:.18,d:.14,type:'triangle',v:.07}),
  click:s=>s.tone({f:2200,d:.02,type:'square',v:.04}),
  swoosh:s=>{ s.noise({d:.25,v:.06,lp:5000}); s.tone({f:300,f2:1400,d:.25,v:.03}); },
  bass:s=>s.tone({f:70,f2:45,d:.18,v:.14}),
  snare:s=>s.noise({d:.12,v:.1,lp:5000}),
  warn:s=>{ s.tone({f:740,d:.18,type:'triangle',v:.08}); s.tone({f:554,d:.25,type:'triangle',v:.08,at:.22}); },
  chime2:s=>seq(s,[784,988,1175],{gap:.15,d:.4,v:.07}),
  boop2:s=>s.tone({f:520,f2:780,d:.1,type:'sine',v:.08}),
};
export function extendLib(LIB){ for(const [k,f] of Object.entries(LIB2)) if(!LIB[k]) LIB[k]=f; return LIB; }
