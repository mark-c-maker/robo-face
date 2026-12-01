// Review regression: the mic's core.reset() (page shown again, auto-stop, destroy) must never leave the arbiter's 'micMusic' stuck true.
// Real createMic (stubbed browser APIs) + real installDance + real Arbiter, driven frame by frame.
import test from 'node:test'; import assert from 'node:assert/strict';
import {Bus} from '../js/core/bus.js';
import {BeatCore} from '../js/audio/beat.js';
import {installDance} from '../js/v5/dance.js';
import {Arbiter} from '../js/persona/arbiter.js';

const DT=1000/43;
function rng(seed){ let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
// AnalyserNode-like byte spectra with a kick every beat (same shape as tests/beat.test.js)
function music({bpm=120,secs=12,base=40,kick=220,decay=.75,hiss=10,seed=1,first=300}={}){
  const r=rng(seed), P=60000/bpm, frames=[]; let env=0, nb=first;
  for(let i=0;i<secs*43;i++){ const t=i*DT; if(t>=nb-DT/2){ env=1; nb+=P; }
    const f=new Uint8Array(512); for(let b=0;b<512;b++){ let v=base*Math.exp(-b/120)+r()*hiss; if(b<=6) v+=kick*env*(1-b/8); f[b]=Math.max(0,Math.min(255,v)); }
    frames.push(f); env*=decay; }
  return frames;
}
const tickAsync=()=>new Promise(r=>setTimeout(r,0));

function rig(){
  const now={t:1e6}, queue=[], sample=new Uint8Array(512), arbLog=[], plays=[];
  const nav={userAgent:'Mozilla/5.0 (Windows NT 10.0) Chrome/142',mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}};
  class AC{ constructor(){ this.state='running'; this.sampleRate=48000; }
    createMediaStreamSource(){ return {connect(){},disconnect(){}}; }
    createAnalyser(){ return {fftSize:2048,frequencyBinCount:512,getByteFrequencyData:b=>{ b.set(queue.shift()||sample); }}; }
    async suspend(){} async resume(){} async close(){} }
  const doc={hidden:false,addEventListener(){},removeEventListener(){}};
  const rafq=[], raf=f=>{ rafq.push(f); return rafq.length; }, caf=()=>{ rafq.length=0; };
  const timers={fns:[],set(f){ this.fns.push(f); return this.fns.length; },clear(){ this.fns=[]; }};
  const choreo={idle:true,play:id=>{ plays.push(id); return {ok:true}; }};
  const arbiter=new Arbiter({proactive:{decide:()=>({action:'speak',reason:'ok'})},env:{},choreo,now:()=>now.t,timers:{set:()=>0,clear(){}},doc:null});
  const set0=arbiter.set.bind(arbiter); arbiter.set=(k,v)=>{ if(k==='micMusic') arbLog.push([k,v]); return set0(k,v); };
  const F={bus:new Bus(),choreo,face:{pulse(){},gaze(){}},env:{mode:()=>'awake',speaking:()=>false,busy:()=>false,toast(){}},arbiter,now:()=>now.t};
  const api=installDance(F,{core:new BeatCore(),doc:null,rng:()=>.2,micOpts:{nav,AC,doc,raf,caf,timers,now:()=>now.t,sleep:async()=>{}}});
  const step=n=>{ for(let i=0;i<n;i++){ now.t+=DT; rafq.shift()?.(); } };
  const play=frames=>{ queue.push(...frames); step(frames.length); };
  const silence=secs=>step(Math.round(secs*43));
  const hide=()=>{ doc.hidden=true; api.mic._vis(); };
  const show=async()=>{ doc.hidden=false; api.mic._vis(); await tickAsync(); };
  return {api,arbiter,arbLog,plays,now,timers,hide,show,play,silence,step};
}

async function listening(){ const x=rig(); assert.equal((await x.api.start()).ok,true); x.play(music({secs:10}));
  assert.equal(x.api.core.music,true,'music detected through the mic'); assert.equal(x.arbiter.music,true); assert.deepEqual(x.arbLog,[['micMusic',true]]); return x; }

test('beat review: music that stops while the page is hidden clears arbiter micMusic after the page is shown again',async()=>{
  const x=await listening(); x.hide(); x.now.t+=60000; await x.show();
  x.silence(8);
  assert.deepEqual(x.arbLog.at(-1),['micMusic',false]); assert.equal(x.arbiter.music,false,'arbiter no longer thinks music is playing');
  assert.equal(x.plays.filter(id=>id==='musicstop').length,1,'one "music stopped" move');
  await x.api.stop(); assert.equal(x.arbiter.music,false);
});

test('beat review: music still playing after the page is shown again keeps micMusic true without flicker',async()=>{
  const x=await listening(); x.hide(); x.now.t+=60000; await x.show();
  x.play(music({secs:10,seed:7}));
  assert.equal(x.api.core.music,true); assert.equal(x.arbiter.music,true);
  assert.ok(!x.arbLog.some(([,v])=>v===false),'never told the arbiter the music stopped'); assert.ok(!x.plays.includes('musicstop'));
  await x.api.stop(); assert.deepEqual(x.arbLog.at(-1),['micMusic',false]); assert.equal(x.arbiter.music,false);
});

test('beat review: idle auto-stop after a long hidden spell clears micMusic (on show and from the minute timer)',async()=>{
  const a=await listening(); a.hide(); a.now.t+=31*60000; await a.show();
  assert.equal(a.api.active,false); assert.equal(a.api.mic.state().stoppedBy,'no-music'); assert.equal(a.arbiter.music,false);
  const b=await listening(); b.hide(); b.now.t+=31*60000; b.timers.fns[0](); await tickAsync();
  assert.equal(b.api.active,false); assert.equal(b.arbiter.music,false);
});

test('beat review: destroy clears micMusic; a user stop still clears it without a "music stopped" move',async()=>{
  const a=await listening(); a.api.destroy(); await tickAsync(); assert.equal(a.arbiter.music,false);
  const b=await listening(); await b.api.stop(); assert.equal(b.arbiter.music,false); assert.ok(!b.plays.includes('musicstop'),'user stop: no musicstop move');
});
