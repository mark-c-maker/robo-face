// Microphone beat detector (js/audio/beat.js) + dance controller (js/v5/dance.js).
// Synthetic spectra prove the DSP logic (tempo, onsets, presence, energy) and the wiring (mic ownership, pause, auto-stop, tool gate).
// They do NOT prove how well a real phone mic hears real music in a real room: thresholds still need on-device tuning.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {Bus} from '../js/core/bus.js';
import {BeatCore,createMic,MIC_CONSTRAINTS,PAUSE_TOAST} from '../js/audio/beat.js';
import {installDance,DANCE} from '../js/v5/dance.js';

// ---- synthetic audio (AnalyserNode-like byte spectra, fftSize 1024 @ 48 kHz = 512 bins of ~47 Hz, ~43 frames/s) ----
const DT=1000/43;
function rng(seed){ let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
function music({bpm=120,secs=12,base=40,kick=220,decay=.75,hiss=10,seed=1,t0=0,first=300}={}){
  const r=rng(seed), P=60000/bpm, frames=[], beats=[]; let env=0, nb=first;
  for(let i=0;i<secs*43;i++){ const t=t0+i*DT; if(t-t0>=nb-DT/2){ env=1; beats.push(t0+nb); nb+=P; }
    const f=new Uint8Array(512); for(let b=0;b<512;b++){ let v=base*Math.exp(-b/120)+r()*hiss; if(b<=6) v+=kick*env*(1-b/8); f[b]=Math.max(0,Math.min(255,v)); }
    frames.push([f,t]); env*=decay; }
  return {frames,beats};
}
const noise=({secs=12,seed=2,t0=0}={})=>{ const r=rng(seed); return Array.from({length:secs*43},(_,i)=>{ const f=new Uint8Array(512); for(let b=0;b<512;b++) f[b]=r()*255; return [f,t0+i*DT]; }); };
// talking: syllable bursts of random length with random pauses, energy around voice harmonics
function speech({secs=12,seed=3}={}){ const r=rng(seed), fr=[]; let on=false, left=0;
  for(let i=0;i<secs*43;i++){ const t=i*DT; if(left<=0){ on=!on; left=on?(80+r()*250):(60+r()*500); if(r()<.1&&!on) left+=800; } left-=DT;
    const f=new Uint8Array(512), amp=on?(120+r()*80):0, f0=2+Math.floor(r()*3);
    for(let b=0;b<512;b++){ let v=8+r()*6; if(on&&b<90) v+=amp*Math.exp(-Math.abs(b-f0*3)/12)*(b%f0===0?1:.6); f[b]=Math.min(255,v); } fr.push([f,t]); }
  return fr; }
const silence=(secs=10,t0=0)=>Array.from({length:secs*43},(_,i)=>[new Uint8Array(512),t0+i*DT]);
function run(frames,c=new BeatCore()){ const onsets=[]; let musicAt=null, ever=false; const changes=[];
  for(const [f,t] of frames){ const o=c.push(f,t); if(o.onset) onsets.push(t); if(o.music){ ever=true; if(musicAt==null) musicAt=t; } if(o.musicChanged) changes.push([o.music,t]); }
  return {c,onsets,musicAt,ever,changes}; }

test('120 BPM kick pattern: tempo 118-122, onsets land on the kicks, music detected after >= 4 s',()=>{
  const m=music({bpm:120}), x=run(m.frames), st=x.c.state();
  assert.ok(st.bpm>=118&&st.bpm<=122,'bpm '+st.bpm); assert.ok(x.c.bpm>=118&&x.c.bpm<=122);
  assert.ok(st.confidence>=.5,'confident'); assert.equal(st.music,true);
  assert.ok(x.onsets.length>=m.beats.length-2&&x.onsets.length<=m.beats.length,'one onset per kick ('+x.onsets.length+'/'+m.beats.length+')');
  for(const t of x.onsets) assert.ok(m.beats.some(b=>Math.abs(b-t)<=DT),'onset at '+t+' is on a kick');
  assert.ok(x.musicAt>=4000&&x.musicAt<=7000,'music at '+x.musicAt);
});

test('90 BPM: tempo 88-92 (2-beat gaps fold onto the beat, not 45 or 180)',()=>{
  const x=run(music({bpm:90,seed:5}).frames), st=x.c.state(); assert.ok(st.bpm>=88&&st.bpm<=92,'bpm '+st.bpm); assert.equal(st.music,true);
});

test('random noise and talking never count as music',()=>{
  for(let s=1;s<=6;s++){ const n=run(noise({seed:s})); assert.equal(n.ever,false,'noise seed '+s); }
  for(let s=1;s<=6;s++){ const v=run(speech({seed:s})); assert.equal(v.ever,false,'speech seed '+s); assert.ok(v.onsets.length>0,'talking does make onsets; presence logic rejects them'); }
});

test('silence: no onsets, no tempo, no music',()=>{
  const x=run(silence(10)); assert.equal(x.onsets.length,0); assert.equal(x.ever,false); assert.equal(x.c.state().bpm,null); assert.equal(x.c.state().energy,'calm');
});

test('energy: loud fast music is energetic, quiet slow music is calm, in between is medium',()=>{
  assert.equal(run(music({bpm:128,base:200,kick:255}).frames).c.energy,'energetic');
  assert.equal(run(music({bpm:72,base:30,kick:60,hiss:4}).frames).c.energy,'calm');
  assert.equal(run(music({bpm:110,base:110,kick:200}).frames).c.energy,'medium');
});

test('refractory: hits 100 ms apart give onsets at least 250 ms apart',()=>{
  const c=new BeatCore(), on=[]; let t=0;
  for(let i=0;i<43*6;i++,t+=DT){ const hit=i>20&&i%4===0; const f=new Uint8Array(512); for(let b=0;b<12;b++) f[b]=hit?230:20; const o=c.push(f,t); if(o.onset) on.push(t); }
  assert.ok(on.length>3); for(let i=1;i<on.length;i++) assert.ok(on[i]-on[i-1]>=250,'gap '+(on[i]-on[i-1]));
});

test('music stops: presence drops a few seconds after the beat ends, then stays off',()=>{
  const m=music({bpm:120,secs:10}), end=m.frames.at(-1)[1]+DT, x=run([...m.frames,...silence(8,end)]);
  const off=x.changes.find(([v])=>v===false); assert.ok(off,'music:false reported'); assert.ok(off[1]-end>=2000&&off[1]-end<=6000,'dropped after '+(off[1]-end)+' ms');
  assert.equal(x.changes.filter(([v])=>v===false).length,1); assert.equal(x.c.music,false);
});

// ---- dance controller ----
function danceRig({idle=true,known=true,speaking=false}={}){
  const bus=new Bus(), plays=[], pulses=[], gazes=[], said=[], beats=[], arb=[];
  const choreo={idle,play:(id,o)=>{ plays.push([id,o]); if(!known) return {ok:false,reason:'unknown'}; return choreo.idle?{ok:true}:{ok:false,reason:'busy'}; }};
  const face={pulse:v=>pulses.push(v),gaze:(x,y,ms)=>gazes.push([x,y,ms])};
  const env={speaking:()=>speaking,busy:()=>false,mode:()=>'awake',say:t=>said.push(t),askEvent:t=>said.push(t),toast:()=>{}};
  const arbiter={offer:a=>{ said.push(a); return {action:'drop'}; },set:(k,v)=>arb.push([k,v])};
  bus.on('music:beat',e=>beats.push(e));
  const core=new BeatCore(), mic={active:true,start:async()=>({ok:true}),stop:async()=>({ok:true}),state:()=>({active:true,...core.state()})};
  const F={bus,choreo,face,env,arbiter}; const api=installDance(F,{core,mic,doc:null,rng:()=>.2});
  const feed=frames=>{ for(const [f,t] of frames) api.react(core.push(f,t)); };
  return {F,api,core,feed,plays,pulses,gazes,said,beats,arb,choreo,env};
}

test('dance: pulses and music:beat only once music is detected, gaze nudge every 4 beats, energetic dance after 8 s, never speaks',()=>{
  const x=danceRig(), m=music({bpm:128,base:200,kick:255,secs:16});
  x.feed(m.frames.filter(([,t])=>t<3500)); assert.equal(x.pulses.length,0,'no dancing before music is confirmed'); assert.equal(x.beats.length,0);
  x.feed(m.frames.filter(([,t])=>t>=3500));
  assert.ok(x.pulses.length>=10); assert.ok(x.pulses.every(v=>v>0&&v<=1.5));
  assert.equal(x.beats.length,x.pulses.length); const b=x.beats.at(-1); assert.equal(b.energy,'energetic'); assert.ok(b.bpm>=126&&b.bpm<=130,'bpm '+b.bpm); assert.ok(b.strength>=0&&b.strength<=1&&b.bass>=0&&b.bass<=1);
  assert.equal(x.gazes.length,Math.floor(x.pulses.length/DANCE.nudgeEvery));
  const dances=x.plays.filter(([id])=>id==='beatbob'||id==='headbang2'); assert.equal(dances.length,1,'one dance move (then a 20 s gap)');
  assert.deepEqual(dances[0][1],{src:'idle',silent:true});
  assert.equal(x.said.length,0,'never speaks or offers speech'); assert.deepEqual(x.arb,[['micMusic',true]]);
});

test('dance: calm music sways; moves only when the face is free (choreo idle, not speaking)',()=>{
  const calm=music({bpm:72,base:30,kick:60,hiss:4,secs:16}).frames;
  const a=danceRig(); a.feed(calm); assert.ok(a.plays.some(([id])=>id==='chillsway'));
  const b=danceRig({idle:false}); b.feed(calm); assert.equal(b.plays.length,0,'busy face: no moves'); assert.equal(b.gazes.length,0); assert.ok(b.pulses.length>0,'pulse is fine while busy');
  const c=danceRig({speaking:true}); c.feed(calm); assert.equal(c.plays.length,0,'talking: no moves');
});

test('dance: music stopping plays musicstop exactly once; a missing move id degrades quietly',()=>{
  const m=music({bpm:120,secs:12}), end=m.frames.at(-1)[1]+DT;
  const x=danceRig(); x.feed([...m.frames,...silence(10,end)]);
  assert.equal(x.plays.filter(([id])=>id==='musicstop').length,1); assert.deepEqual(x.arb.at(-1),['micMusic',false]);
  const y=danceRig({known:false}); assert.doesNotThrow(()=>y.feed([...music({bpm:128,base:200,kick:255,secs:16}).frames,...silence(8,16*43*DT)]));
  assert.ok(y.pulses.length>0); assert.equal(y.said.length,0);
});

// ---- mic wrapper with stubbed browser APIs ----
function micRig({ua='Mozilla/5.0 (Linux; Android 15) Chrome/142',voiceOn=true,deny=null,mode='asleep',hidden=false}={}){
  const log=[], tracks=[{stop(){ log.push('track.stop'); }}], frames=[], now={t:1e6};
  const voice={on:voiceOn,speaking:false,stop(){ log.push('voice.stop'); this.on=false; },start(){ log.push('voice.start'); this.on=true; }};
  const nav={userAgent:ua,mediaDevices:{getUserMedia:async c=>{ log.push(['gUM',c]); if(deny) throw Object.assign(new Error('x'),{name:deny}); return {getTracks:()=>tracks}; }},permissions:{query:async()=>({state:'prompt'})}};
  let reads=0; const sample=new Uint8Array(512);
  class AC{ constructor(){ this.state='running'; this.sampleRate=48000; log.push('ctx'); }
    createMediaStreamSource(){ return {connect:n=>log.push('connect'),disconnect:()=>log.push('src.disconnect')}; }
    createAnalyser(){ return {fftSize:2048,frequencyBinCount:512,getByteFrequencyData:b=>{ reads++; b.set(frames.shift()||sample); }}; }
    async suspend(){ log.push('suspend'); } async resume(){ log.push('resume'); } async close(){ log.push('close'); } }
  const listeners={}; const doc={hidden,addEventListener:(t,f)=>{ listeners[t]=f; },removeEventListener:(t)=>{ delete listeners[t]; }};
  const rafq=[]; const raf=f=>{ rafq.push(f); return rafq.length; }, caf=()=>{ rafq.length=0; };
  const timers={fns:[],set(f){ this.fns.push(f); return this.fns.length; },clear(){ this.fns=[]; }};
  const toasts=[]; const core=new BeatCore();
  const mic=createMic({core,voice,mode:()=>mode,toast:m=>toasts.push(m),nav,AC,doc,raf,caf,timers,now:()=>now.t,sleep:async()=>{}});
  const step=(n=1)=>{ for(let i=0;i<n;i++){ now.t+=DT; const f=rafq.shift(); f?.(); } };
  return {mic,log,voice,nav,doc,listeners,rafq,step,timers,toasts,now,frames,reads:()=>reads,core,setMode:v=>{ mode=v; }};
}

test('mic on Android: wake word stops BEFORE getUserMedia, raw-audio constraints, toast; stop releases tracks then restarts the wake word',async()=>{
  const x=micRig(); const r=await x.mic.start();
  assert.equal(r.ok,true); assert.equal(r.wakeWordPaused,true);
  const iStop=x.log.indexOf('voice.stop'), iGum=x.log.findIndex(e=>Array.isArray(e)&&e[0]==='gUM'); assert.ok(iStop>=0&&iStop<iGum,'voice.stop before getUserMedia');
  assert.deepEqual(x.log[iGum][1],MIC_CONSTRAINTS); assert.deepEqual(MIC_CONSTRAINTS.audio,{echoCancellation:false,noiseSuppression:false,autoGainControl:false});
  assert.ok(x.toasts.includes(PAUSE_TOAST)); assert.equal(x.mic.state().wakeWordPaused,true); assert.equal(x.mic.active,true);
  x.step(10); assert.ok(x.reads()>=6,'analyser read at ~43 fps');
  const s=await x.mic.stop(); assert.equal(s.ok,true); assert.equal(x.mic.active,false);
  const iT=x.log.indexOf('track.stop'), iV=x.log.lastIndexOf('voice.start'); assert.ok(iT>=0&&iV>iT,'tracks released before the wake word restarts');
  assert.ok(x.log.includes('close')); assert.equal(x.voice.on,true); assert.equal(x.mic.state().wakeWordPaused,false);
});

test('mic on desktop keeps the wake word; if the user turned voice off meanwhile it is not restarted; denial is reported honestly',async()=>{
  const d=micRig({ua:'Mozilla/5.0 (Windows NT 10.0) Chrome/142'}); assert.equal((await d.mic.start()).ok,true);
  assert.ok(!d.log.includes('voice.stop')); assert.equal(d.mic.state().wakeWordPaused,false); assert.equal(d.toasts.length,0); await d.mic.stop(); assert.ok(!d.log.includes('voice.start'));
  const o=micRig(); await o.mic.start(); o.setMode('off'); await o.mic.stop(); assert.ok(!o.log.includes('voice.start'),'mode off: leave the wake word off');
  const n=micRig({deny:'NotAllowedError'}); const r=await n.mic.start(); assert.equal(r.ok,false); assert.match(r.error,/permission/i); assert.equal(n.mic.active,false); assert.equal(n.voice.on,true,'wake word given back after a failed start');
  const none=createMic({nav:{userAgent:''},AC:class{}}); assert.equal((await none.start()).ok,false);
});

test('mic: stop() during the Android pause never opens the mic; a context the browser keeps suspended is not reported as listening',async()=>{
  const log=[], voice={on:true,stop(){ log.push('voice.stop'); this.on=false; },start(){ log.push('voice.start'); this.on=true; }};
  let release; const gate=new Promise(r=>{ release=r; });
  const nav={userAgent:'Android',mediaDevices:{getUserMedia:async()=>{ log.push('gUM'); return {getTracks:()=>[{stop(){ log.push('track.stop'); }}]}; }}};
  class AC{ constructor(){ this.state='running'; } createMediaStreamSource(){ return {connect(){}}; } createAnalyser(){ return {frequencyBinCount:512,getByteFrequencyData(){}}; } async close(){} }
  const doc={hidden:false,addEventListener(){},removeEventListener(){}};
  const m=createMic({voice,nav,AC,doc,raf:()=>1,caf:()=>{},timers:{set:()=>1,clear(){}},sleep:ms=>ms===350?gate:Promise.resolve()});
  const p=m.start(); await m.stop(); release(); const r=await p;
  assert.equal(r.ok,false); assert.ok(!log.includes('gUM'),'no getUserMedia after stop'); assert.equal(log.filter(x=>x==='voice.start').length,1,'wake word restored exactly once'); assert.equal(m.active,false);
  class Sus extends AC{ constructor(){ super(); this.state='suspended'; } resume(){ return new Promise(()=>{}); } } // Chrome without a gesture: resume() never settles
  const v2={on:false,stop(){},start(){}}, log2=[];
  const m2=createMic({voice:v2,nav:{userAgent:'Windows',mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){ log2.push('track.stop'); }}]})}},AC:Sus,doc,raf:()=>1,caf:()=>{},timers:{set:()=>1,clear(){}},sleep:()=>Promise.resolve()});
  const r2=await m2.start(); assert.equal(r2.ok,false); assert.match(r2.error,/tap/i); assert.equal(m2.active,false); assert.ok(log2.includes('track.stop'),'mic released');
});

test('mic pauses analysis while the page is hidden and resumes when visible',async()=>{
  const x=micRig(); await x.mic.start(); x.step(5); const before=x.reads();
  x.doc.hidden=true; x.listeners.visibilitychange(); assert.equal(x.mic.state().paused,true); assert.ok(x.log.includes('suspend'));
  x.step(20); assert.equal(x.reads(),before,'no analyser reads while hidden'); assert.equal(x.rafq.length,0,'no rAF loop while hidden');
  x.doc.hidden=false; x.listeners.visibilitychange(); await new Promise(r=>setTimeout(r,0)); assert.ok(x.log.includes('resume')); assert.equal(x.mic.state().paused,false);
  x.step(5); assert.ok(x.reads()>before,'reading again'); await x.mic.stop(); assert.equal(x.listeners.visibilitychange,undefined,'listener removed');
});

test('mic auto-stops after 30 minutes without music and says why',async()=>{
  const x=micRig(); await x.mic.start(); x.now.t+=29*60000; x.timers.fns[0](); assert.equal(x.mic.active,true);
  x.now.t+=2*60000; x.timers.fns[0](); await new Promise(r=>setTimeout(r,0)); assert.equal(x.mic.active,false); assert.equal(x.mic.state().stoppedBy,'no-music');
  assert.ok(x.toasts.some(t=>/30 minutes/.test(t))); assert.ok(x.log.includes('track.stop')); assert.equal(x.voice.on,true);
});

test('music_listen tool: AI cannot open the mic before the first tap unless permission is granted; on/off report real state',async()=>{
  const regs=[]; const pm={register:p=>regs.push(p)};
  const x=micRig({ua:'Mozilla/5.0 (Windows NT 10.0) Chrome/142'}); const bus=new Bus();
  const F={bus,pm,choreo:{idle:true,play:()=>({ok:true})},face:{pulse(){},gaze(){}},env:{mode:()=>'asleep',speaking:()=>false}};
  const api=installDance(F,{mic:x.mic,core:x.core,doc:null,nav:x.nav}); const pl=regs[0], tool=pl.tools[0];
  assert.equal(pl.id,'beat'); assert.equal(tool.name,'music_listen'); assert.ok(tool.description.length<120); assert.deepEqual(tool.parameters.required,['on']);
  for(const s of ['dance to this!','can you hear the music?','stop listening','vibe with me']) assert.match(s,pl.hint);
  assert.doesNotMatch('what is the weather tomorrow',pl.hint);
  const no=await tool.run({on:true}); assert.equal(no.ok,false); assert.match(no.error,/Music tab/); assert.equal(x.mic.active,false);
  x.nav.permissions.query=async()=>({state:'granted'}); const yes=await tool.run({on:true}); assert.equal(yes.ok,true); assert.equal(yes.listening,true); assert.equal(x.mic.active,true);
  const again=await tool.run({on:true}); assert.equal(again.summary,'already listening'); assert.equal(again.music_detected,false); assert.equal(again.bpm,null,'no invented tempo');
  const off=await tool.run({on:false}); assert.equal(off.ok,true); assert.equal(x.mic.active,false);
  assert.equal((await tool.run({on:false})).summary,'was not listening'); assert.equal((await tool.run({})).ok,false);
  // after the user's own tap once, the AI may reopen it even if the browser would prompt
  x.nav.permissions.query=async()=>({state:'prompt'}); assert.equal((await F.beat.start()).ok,true); await F.beat.stop(); assert.equal((await tool.run({on:true})).ok,true);
  assert.equal(F.beat.active,true); assert.equal(api.state().active,true); await api.stop();
});

test('face-screen stop chip (jsdom): shown only while listening, tap stops, beat:state events',async()=>{
  const dom=new JSDOM('<!doctype html><head></head><body></body>',{url:'https://looi.example/'}), doc=dom.window.document;
  const x=micRig({ua:'Android'}); const bus=new Bus(), states=[]; bus.on('beat:state',s=>states.push(s));
  const F={bus,choreo:{idle:true,play:()=>({ok:true})},face:{pulse(){},gaze(){}},env:{mode:()=>'asleep',speaking:()=>false,toast(){}},voice:x.voice};
  installDance(F,{mic:x.mic,core:x.core,doc});
  const chip=doc.getElementById('beatstop'); assert.ok(chip); assert.equal(chip.hidden,true); assert.equal(chip.getAttribute('aria-label'),'Stop listening to music');
  await F.beat.start(); assert.equal(chip.hidden,false); assert.equal(F.beat.state().wakeWordPaused,true); assert.ok(states.at(-1).active);
  chip.click(); await new Promise(r=>setTimeout(r,0)); assert.equal(chip.hidden,true); assert.equal(F.beat.active,false); assert.equal(states.at(-1).active,false); assert.equal(x.voice.on,true);
});
