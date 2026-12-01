// Beat detector for the "dance to the music" feature. Spotify/other-app audio can't be analysed by a web page (DRM, other app),
// so LOOI listens to the ROOM through the microphone. Two parts:
//   BeatCore   pure DSP on AnalyserNode byte-frequency frames (no browser APIs: tests feed synthetic arrays + timestamps)
//   createMic  the getUserMedia/AnalyserNode wrapper that feeds BeatCore ~43 times a second while the user has it switched on
// Nothing is recorded, stored or sent anywhere: each frame is reduced to a few numbers and dropped.
export const BEAT={sampleRate:48000,fftSize:1024,bassHz:[40,160],topHz:4000,levelHz:8000,k:1.5,floor:.04,winMs:1500,refractMs:250,
  bpmMin:70,bpmMax:180,ioiWinMs:8000,regWinMs:6000,regTol:.08,minOnsets:6,minConf:.3,minReg:.65,minLevel:.04,musicMs:4000,loseMs:3000,
  calm:.45,energetic:.68,hyst:.04};
const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v;
const fold=(bpm,lo,hi)=>{ if(!(bpm>0)) return 0; while(bpm<lo) bpm*=2; while(bpm>=hi) bpm/=2; return bpm; };

export class BeatCore{
  constructor(o={}){ Object.assign(this,BEAT,o); this.configure({}); }
  // bins depend on the AudioContext sample rate (44.1 or 48 kHz on phones), so the mic wrapper reconfigures once it knows it
  configure(o){ Object.assign(this,o); const hz=this.sampleRate/this.fftSize;
    this.lo=Math.max(1,Math.ceil(this.bassHz[0]/hz)); this.hi=Math.max(this.lo,Math.floor(this.bassHz[1]/hz));
    this.top=Math.max(this.hi+1,Math.round(this.topHz/hz)); this.lvTop=Math.max(this.top,Math.round(this.levelHz/hz)); this.reset(); return this; }
  reset(){
    this.prev=null; this.hist=[]; this.onsets=[]; this.lastOnset=-Infinity; this.lastT=null;
    this.level=0; this.fluxAvg=0; this.bpm=null; this.confidence=0; this.regular=0; this.periodic=false;
    this.music=false; this.periodicSince=null; this.lastPeriodic=-Infinity; this.energy='calm'; this.score=0;
    this.out={t:0,onset:false,strength:0,bass:0,odf:0,music:false,musicChanged:false,energy:'calm',energyChanged:false};
  }
  // frame: Uint8Array (0..255, dB-scaled, from getByteFrequencyData). t: ms. Returns a reused result object (read it, don't keep it).
  push(frame,t){
    const o=this.out, n=Math.min(frame.length,this.lvTop+1), p=this.prev; o.t=t; o.onset=false; o.strength=0; o.musicChanged=false; o.energyChanged=false;
    let s2=0,bass=0,fb=0,fh=0;
    for(let i=0;i<n;i++){ const v=frame[i]/255; s2+=v*v; if(i>=this.lo&&i<=this.hi) bass+=v;
      if(p&&i<=this.top){ const d=v-p[i]; if(d>0){ fh+=d; if(i>=this.lo&&i<=this.hi) fb+=d; } } }
    const nb=this.hi-this.lo+1; bass/=nb; fb/=nb; fh/=Math.max(1,Math.min(n,this.top+1)-this.lo);
    if(!p) this.prev=new Float32Array(n); for(let i=0;i<n;i++) this.prev[i]=frame[i]/255;
    // onset detection function: kick-band flux weighted over broadband flux (kicks drive dancing; hats/snares still count a bit)
    const odf=p?.6*fb+.4*fh:0, rms=Math.sqrt(s2/n); o.odf=odf; o.bass=bass;
    // exponential moving averages (~2 s) for the energy estimate; dt-based so uneven rAF spacing doesn't skew them
    const dt=this.lastT==null?0:clamp(t-this.lastT,0,200), a=1-Math.exp(-dt/2000); this.lastT=t;
    this.level+=(rms-this.level)*(this.level?a:1); this.fluxAvg+=(odf-this.fluxAvg)*a;
    // adaptive threshold over the previous ~1.5 s (mean + k·std); the absolute floor keeps silence and hiss from "beating"
    const h=this.hist; while(h.length&&t-h[0].t>this.winMs) h.shift();
    if(p&&h.length>=8){ let m=0; for(const x of h) m+=x.v; m/=h.length; let v=0; for(const x of h) v+=(x.v-m)**2; const sd=Math.sqrt(v/h.length), thr=Math.max(this.floor,m+this.k*sd);
      if(odf>thr&&t-this.lastOnset>=this.refractMs){ o.onset=true; o.strength=clamp(.3+(odf-thr)/(2*thr)); this.lastOnset=t; this.onsets.push(t); this._analyse(t); } }
    if(p) h.push({t,v:odf});
    while(this.onsets.length&&t-this.onsets[0]>this.ioiWinMs) this.onsets.shift();
    // review fix: once onsets age out, forget the old tempo instead of reporting a stale bpm/confidence in state()
    if(this.onsets.length<3&&this.bpm!=null){ this.bpm=null; this.confidence=0; this.regular=0; }
    this._presence(t); this._energy(t); o.music=this.music; o.energy=this.energy;
    return o;
  }
  // tempo: inter-onset-interval histogram over neighbouring onset pairs, folded into 70-180 BPM (2-beat gaps fold onto the beat)
  _analyse(t){
    const on=this.onsets, lo=this.bpmMin, hi=this.bpmMax, H=new Float32Array(hi-lo+1), raw=[];
    for(let i=0;i<on.length;i++) for(let j=i+1;j<Math.min(on.length,i+5);j++){ const d=on[j]-on[i]; if(d<250||d>2000) continue;
      const b=fold(60000/d,lo,hi), w=1/(j-i); raw.push([b,w]); for(let k=-3;k<=3;k++){ const x=Math.round(b)+k; if(x>=lo&&x<=hi) H[x-lo]+=w*Math.exp(-k*k/4.5); } }
    if(raw.length<3){ this.bpm=null; this.confidence=0; this.regular=0; return; }
    let pk=0; for(let i=1;i<H.length;i++) if(H[i]>H[pk]) pk=i;
    let sw=0,sb=0,tot=0; for(const [b,w] of raw){ tot+=w; if(Math.abs(b-(pk+lo))<=5){ sw+=w; sb+=b*w; } }
    this.bpm=sw?sb/sw:null; this.confidence=tot?clamp((sw/tot)*Math.min(1,raw.length/10)):0;
    // regularity: share of consecutive gaps (last ~6 s) that are 1x or 2x the beat period. Talking and noise give ragged gaps.
    const P=this.bpm?60000/this.bpm:0, rec=on.filter(x=>t-x<=this.regWinMs); let ok=0,n=0;
    for(let i=1;i<rec.length;i++){ const r=(rec[i]-rec[i-1])/P, m=Math.round(r); n++; if((m===1||m===2)&&Math.abs(r-m)<=this.regTol*m) ok++; }
    this.regular=n?ok/n:0;
  }
  // music = periodic onsets sustained for >= musicMs; dropped after loseMs without them (hysteresis so a fill or a quiet bar doesn't flicker)
  _presence(t){
    const on=this.onsets, P=this.bpm?60000/this.bpm:Infinity, rec=on.filter(x=>t-x<=this.regWinMs);
    const per=rec.length>=this.minOnsets&&this.confidence>=this.minConf&&this.regular>=this.minReg&&this.level>=this.minLevel&&t-this.lastOnset<Math.max(1500,2.6*P);
    this.periodic=per; const was=this.music;
    if(per){ this.lastPeriodic=t; if(this.periodicSince==null) this.periodicSince=t;
      if(!this.music&&t-rec[0]>=this.musicMs&&t-this.periodicSince>=1000) this.music=true; }
    else { this.periodicSince=null; if(this.music&&t-this.lastPeriodic>=this.loseMs) this.music=false; }
    if(was!==this.music) this.out.musicChanged=true;
  }
  // calm / medium / energetic from loudness, onset rate and flux, with a little hysteresis so the label doesn't chatter
  _energy(t){
    const rate=this.onsets.filter(x=>t-x<=4000).length/4;
    const s=this.score=.5*clamp(this.level/.45)+.3*clamp(rate/2.5)+.2*clamp(this.fluxAvg/.06);
    const e=this.energy, hy=this.hyst; let nx=e;
    if(e==='calm'&&s>=this.calm+hy) nx=s>=this.energetic+hy?'energetic':'medium';
    else if(e==='medium'){ if(s>=this.energetic+hy) nx='energetic'; else if(s<this.calm-hy) nx='calm'; }
    else if(e==='energetic'&&s<this.energetic-hy) nx=s<this.calm-hy?'calm':'medium';
    if(nx!==e){ this.energy=nx; this.out.energyChanged=true; }
  }
  // public snapshot (bpm only when we're reasonably sure; never a guess)
  state(){ return {music:this.music,bpm:this.bpm&&this.confidence>=this.minConf?Math.round(this.bpm):null,confidence:+this.confidence.toFixed(2),energy:this.energy,level:+this.level.toFixed(3),regular:+this.regular.toFixed(2)}; }
}

// ---- microphone wrapper ----
// MIC OWNERSHIP: on Android, SpeechRecognition (the wake word) and getUserMedia can't both hold the mic (docs/research/RESEARCH.md), so
// the wake word is paused while we listen and restarted when we stop. Desktop Chrome can do both, so it keeps running there.
export const MIC_CONSTRAINTS={audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false}; // voice processing flattens music
export const PAUSE_TOAST='Wake word is paused while I listen to the music. Tap ■ to stop.';
export function createMic({core=new BeatCore(),onFrame=()=>{},onState=()=>{},voice=null,mode=()=>'asleep',toast=()=>{},
  nav=globalThis.navigator,AC=globalThis.AudioContext||globalThis.webkitAudioContext,doc=globalThis.document,
  raf=globalThis.requestAnimationFrame?.bind(globalThis),caf=globalThis.cancelAnimationFrame?.bind(globalThis),
  timers={set:(f,ms)=>setInterval(f,ms),clear:id=>clearInterval(id)},now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),
  fps=43,idleStopMs=30*60000,checkMs=60000}={}){
  let active=false,starting=null,gen=0,stream=null,ctx=null,src=null,an=null,buf=null,rafId=null,next=0,lastMusic=0,chk=null,paused=false,voiceWasOn=false,stoppedBy=null;
  const iv=1000/fps, android=()=>/Android/i.test(nav?.userAgent||'');
  const loop=()=>{ if(!active||paused||!raf) return; rafId=raf(tick); };
  function tick(){ rafId=null; if(!active) return; if(doc?.hidden){ hide(); return; } loop();
    const t=now(); if(t<next) return; next=Math.max(next+iv,t-iv); // accumulator: ~43 fps average even on a 60 Hz rAF
    an.getByteFrequencyData(buf); const r=core.push(buf,t); if(core.music) lastMusic=t; onFrame(r,core); }
  function hide(){ if(paused) return; paused=true; if(rafId!=null){ caf?.(rafId); rafId=null; } ctx?.suspend?.().catch?.(()=>{}); onState(); }
  // review fix: core.reset() forgets music silently (no musicChanged frame), which left listeners (dance → arbiter 'micMusic') stuck on
  // "music". Music heard before a pause is kept for one fresh-detection window after the reset, so the normal presence logic either
  // confirms it (still playing: no flicker) or drops it with a real musicChanged frame (stopped while hidden).
  async function show(){ if(!paused||!active) return; paused=false; try{ await ctx?.resume?.(); }catch{}
    const had=core.music; core.reset(); next=0; if(had){ core.music=true; core.lastPeriodic=now()+core.musicMs-core.loseMs; }
    if(!idleCheck()){ loop(); onState(); } }
  // a stop that the caller didn't initiate itself (idle auto-stop, destroy) reports the lost music as one last frame;
  // dance.stop() ('user') clears its own state and must not get a "music stopped" move while the music is still playing
  const musicGone=()=>{ const o=core.out; o.t=now(); o.onset=false; o.strength=0; o.music=false; o.musicChanged=true; o.energyChanged=false;
    try{ onFrame(o,core); }catch(e){ console.warn('[beat] onFrame',e); } };
  const onVis=()=>{ if(!active) return; doc.hidden?hide():show(); };
  // no music for 30 min → give the mic (and the wake word) back. Checked once a minute and on return to the page, never in a tight loop.
  const idleCheck=()=>{ if(active&&now()-lastMusic>=idleStopMs){ stop('no-music'); toast('I stopped listening: no music for 30 minutes.'); return true; } return false; };
  async function restoreVoice(){ if(!voiceWasOn) return; voiceWasOn=false; await sleep(300); // Android frees the mic a moment after track.stop()
    try{ if(mode()!=='off'&&!voice.on) voice.start(); }catch(e){ console.warn('[beat] voice restart',e); } }
  async function start(){
    if(active) return {ok:true,already:true}; if(starting) return starting;
    if(!nav?.mediaDevices?.getUserMedia) return {ok:false,error:'This browser cannot use the microphone.'};
    if(!AC) return {ok:false,error:'This browser has no Web Audio, so I can\'t hear the beat.'};
    const g=++gen;
    return starting=(async()=>{ try{
      if(android()&&voice?.on){ voiceWasOn=true; voice.stop(); await sleep(350); } // let Android's recognizer actually release the mic first
      // review fix: stop() during the pause above already gave the wake word back; don't open the mic (or show a permission prompt) after it
      const STOPPED={ok:false,error:'Stopped before the microphone opened.'};
      if(g!==gen) return STOPPED;
      let s; try{ s=await nav.mediaDevices.getUserMedia(MIC_CONSTRAINTS); }
      catch(e){ if(g!==gen) return STOPPED; await restoreVoice(); const n=e?.name; return {ok:false,error:n==='NotAllowedError'||n==='SecurityError'?'Microphone permission was denied. Allow it in the browser\'s site settings, then try again.':n==='NotFoundError'?'No microphone was found.':n==='NotReadableError'?'The microphone is busy in another app.':'Could not open the microphone.'}; }
      // stop() already restored the wake word (and a newer start may own voiceWasOn now), so only release our tracks here
      if(g!==gen){ s.getTracks().forEach(x=>x.stop()); return STOPPED; }
      // review fix: without a user gesture Chrome keeps resume() pending forever, so don't wait on it unbounded
      try{ const c=ctx=new AC(); if(c.state==='suspended') await Promise.race([c.resume().catch(()=>{}),sleep(1500)]);
        // review fix: stop() during resume() above must not leave the mic open with active=true
        if(g!==gen){ s.getTracks().forEach(x=>x.stop()); try{ c.close()?.catch?.(()=>{}); }catch{} if(ctx===c) ctx=null; return STOPPED; }
        // review fix: a context the browser won't start hears only zeros; don't report "listening" (ok:true) for that
        if(c.state==='suspended'&&!doc?.hidden) throw Object.assign(new Error('suspended'),{suspended:true});
        src=ctx.createMediaStreamSource(s); an=ctx.createAnalyser(); an.fftSize=core.fftSize; an.smoothingTimeConstant=.2; // low smoothing: smoothing blunts onsets
        src.connect(an); // never connected to ctx.destination: the mic is analysed, not played back
        buf=new Uint8Array(an.frequencyBinCount); core.configure({sampleRate:ctx.sampleRate||core.sampleRate});
      }catch(e){ s.getTracks().forEach(x=>x.stop()); try{ ctx?.close()?.catch?.(()=>{}); }catch{} ctx=null; if(g!==gen) return STOPPED; await restoreVoice();
        return {ok:false,error:e?.suspended?'The browser needs a tap first: tap “Listen with mic” in the Music tab.':'Could not start audio analysis.'}; }
      stream=s; active=true; paused=false; next=0; lastMusic=now(); stoppedBy=null;
      doc?.addEventListener?.('visibilitychange',onVis); chk=timers.set(idleCheck,checkMs);
      if(voiceWasOn) toast(PAUSE_TOAST);
      if(doc?.hidden) hide(); else loop(); onState();
      return {ok:true,wakeWordPaused:voiceWasOn};
    } finally { if(g===gen) starting=null; } })();
  }
  async function stop(reason='user'){
    gen++; starting=null; if(!active){ await restoreVoice(); return {ok:true,already:true}; }
    const had=core.music; active=false; paused=false; stoppedBy=reason; if(rafId!=null){ caf?.(rafId); rafId=null; } if(chk!=null){ timers.clear(chk); chk=null; }
    doc?.removeEventListener?.('visibilitychange',onVis);
    try{ stream?.getTracks().forEach(x=>x.stop()); }catch{} try{ src?.disconnect(); }catch{} try{ await ctx?.close(); }catch{}
    stream=src=an=ctx=null; core.reset(); if(had&&reason!=='user') musicGone(); await restoreVoice(); onState(); return {ok:true};
  }
  return {start,stop,get active(){ return active; },get paused(){ return paused; },core,
    state:()=>({active,starting:!!starting,paused,wakeWordPaused:voiceWasOn,stoppedBy,...core.state()}),_tick:tick,_vis:onVis,_idleCheck:idleCheck};
}
