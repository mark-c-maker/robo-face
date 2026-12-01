// Dance controller: turns beats the microphone hears (js/audio/beat.js) into face pulses, gaze nudges and dance moves.
// Opt-in only: the mic opens when the user taps "Listen with mic" in the Music tab (or the AI calls music_listen after that first tap).
// It never speaks; it only emotes, and only while the face is free (choreo idle, not talking), so it never fights a real reaction.
//   installDance(F,o) -> api {start(),stop(),active,state(),react(r),destroy()}; also sets F.beat (the Music tab reads it)
// F needs: bus, choreo, face. Optional: env (speaking/busy/mode/toast), voice (v4 Voice: wake word), pm, arbiter, ui, now.
import {BeatCore,createMic} from '../audio/beat.js';
export const DANCE={sustainMs:8000,danceGapMs:20000,nudgeEvery:4,stopRetryMs:5000};
const HYPE=['beatbob','headbang2'];
export function installDance(F,o={}){
  const {bus,choreo,face}=F, env=F.env||{}, now=F.now||Date.now, rng=o.rng||Math.random, doc=o.doc===undefined?globalThis.document:o.doc;
  const toast=m=>{ try{ (env.toast||F.ui?.toast)?.(m); }catch{} };
  const core=o.core||new BeatCore();
  const mic=o.mic||createMic({core,voice:F.voice,mode:()=>env.mode?.()||'asleep',toast,onFrame:r=>react(r),onState:()=>changed(),now,...(o.micOpts||{})});
  let beats=0,side=1,eKey=null,eSince=0,lastDance=-Infinity,stopUntil=0,userOk=false;
  const speaking=()=>!!(env.speaking?.()||F.voice?.speaking);
  const free=()=>choreo.idle&&!speaking()&&!env.busy?.();
  // dance moves are silent: their sounds would play over the music and be picked straight back up by the mic
  const play=id=>{ try{ return !!choreo.play(id,{src:'idle',silent:true}).ok; }catch{ return false; } }; // unknown id → {ok:false}: just skip it
  const arb=v=>{ try{ F.arbiter?.set?.('micMusic',v); }catch{} };
  // one frame result from BeatCore (also driven directly by tests)
  function react(r){
    const t=r.t??now();
    if(r.musicChanged){ beats=0; eKey=null;
      if(r.music){ stopUntil=0; arb(true); }
      else { arb(false); stopUntil=t+DANCE.stopRetryMs; } changed(); }
    if(stopUntil&&t<=stopUntil&&free()&&play('musicstop')) stopUntil=0; // "music stopped" once; retried briefly if the face was busy
    else if(stopUntil&&t>stopUntil) stopUntil=0;
    if(!r.music) return;
    const e=r.energy; if(e!==eKey){ eKey=e; eSince=t; }
    if(r.onset){ beats++;
      const s=r.strength??.5, base={calm:.35,medium:.5,energetic:.7}[e]??.5; face.pulse?.(Math.min(1.5,base+base*s));
      const st=core.state(); bus?.emit('music:beat',{strength:+(+s).toFixed(2),bpm:st.bpm,energy:e,bass:+Math.min(1,r.bass||0).toFixed(2)});
      if(beats%DANCE.nudgeEvery===0&&free()){ side=-side; face.gaze?.(side*.28,(rng()-.5)*.2,280); } }
    // sustained energy → a dance move (calm → sway); medium just pulses and nudges
    if(t-eSince>=DANCE.sustainMs&&t-lastDance>=DANCE.danceGapMs&&free()){
      const id=e==='energetic'?HYPE[rng()<.5?0:1]:e==='calm'?'chillsway':null;
      if(id&&play(id)) lastDance=t; }
  }
  // ---- face-screen stop chip (■): the only on-face UI; visible only while the mic is open ----
  let chip=null;
  if(doc?.body&&doc.createElement){ chip=doc.createElement('button'); chip.id='beatstop'; chip.type='button'; chip.hidden=true;
    chip.setAttribute('aria-label','Stop listening to music'); chip.title='Stop listening to music'; chip.textContent='🎵 ■';
    chip.onclick=()=>{ api.stop(); }; doc.body.append(chip); } // styles: css/beat.css (boot loads it)
  function changed(){ const st=api.state(); if(chip){ chip.hidden=!st.active; chip.classList.toggle('live',!!st.music); } bus?.emit('beat:state',st); }
  async function start({user=true}={}){ const r=await mic.start(); if(r.ok&&user) userOk=true; changed(); return r.ok?{ok:true,wakeWordPaused:!!r.wakeWordPaused}:r; }
  async function stop(){ const wasMusic=core.music; const r=await mic.stop('user'); beats=0; eKey=null; stopUntil=0; if(wasMusic) arb(false); changed(); return r; }
  // the AI may only open the mic after the user did it by hand once, or when the browser says the permission is already granted
  async function micGranted(){ try{ const p=await (o.nav||globalThis.navigator)?.permissions?.query?.({name:'microphone'}); return p?.state==='granted'; }catch{ return false; } }
  const api={start:()=>start({user:true}),stop,get active(){ return mic.active; },
    state:()=>({...mic.state(),active:mic.active}),react,core,mic,
    destroy(){ mic.stop('destroy'); chip?.remove(); }};
  F.beat={start:api.start,stop:api.stop,get active(){ return mic.active; },state:api.state};
  // tiny plugin so the AI can switch it on/off ("dance to this!", "stop listening")
  if(F.pm) try{ F.pm.register({id:'beat',name:'Dance to music',icon:'🎤',enabledByDefault:true,permissions:[],
    description:'listens to the room with the microphone (only while switched on) and dances to the beat',
    hint:/\bdanc|\bbeat\b|groove|\bbop|\bvibe|\bmic(rophone)?\b|(listen|hear)\w* (to )?(the |this |my )?(music|song|tune|room)|stop listening/i,
    tools:[{name:'music_listen',description:'Turn the microphone beat detector on/off (LOOI hears music in the room and dances).',
      parameters:{type:'object',properties:{on:{type:'boolean'}},required:['on']},activity:a=>a?.on?'🎤 listening for music':'🎤 stop listening',
      async run(a){
        if(typeof a?.on!=='boolean') return {ok:false,error:'Say whether to turn listening on or off.'};
        if(!a.on){ if(!mic.active) return {ok:true,listening:false,summary:'was not listening'}; const r=await stop(); return r.ok?{ok:true,listening:false,summary:'stopped listening'}:{ok:false,error:r.error||'Could not stop the microphone.'}; }
        if(mic.active){ const s=core.state(); return {ok:true,listening:true,music_detected:s.music,bpm:s.music?s.bpm:null,energy:s.music?s.energy:null,summary:'already listening'}; }
        if(!userOk&&!(await micGranted())) return {ok:false,error:'Tap “Listen with mic” in the Music tab once to allow the microphone.'};
        const r=await start({user:false}); if(!r.ok) return r;
        return {ok:true,listening:true,wake_word_paused:r.wakeWordPaused,summary:'listening for music',note:'Listening to the room. Dancing starts after a few seconds of steady beat.'+(r.wakeWordPaused?' The wake word is paused until listening stops.':'')};
      }}]}); }catch(e){ console.warn('[dance] plugin',e); }
  return api;
}
