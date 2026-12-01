// Composition root: creates the modules and wires them together. Logic lives in the modules; this file only connects them.
import {Face} from './face.js'; import {Voice} from './voice.js'; import {sendToHub,hubName} from './hub.js';
import {Anim} from './anim.js'; import {Vision} from './vision.js'; import {EMO,ACT,FXD,PRESET} from './data.js';
import {bus} from './core/bus.js'; import {store} from './core/store.js'; import {ActionLog} from './core/actionlog.js';
import {Memory} from './memory/memory.js'; import {Convo} from './memory/convo.js';
import {Tools} from './brain/tools.js'; import {Brain} from './brain/ai.js'; import {registerAll} from './skills/register.js';
import {Tasks,Notes} from './skills/tasks.js'; import {Files} from './skills/files.js';
import {Sfx} from './audio/sfx.js'; import {buildRegistry,validateRegistry} from './anim/registry.js'; import {Choreo} from './anim/choreo.js';
import {Mood} from './persona/mood.js'; import {Proactive} from './persona/proactive.js'; import {Director} from './persona/director.js';
import {createUI} from './ui/sheet.js';
import {bootV5,extendUI} from './v5/boot.js';

const $=id=>document.getElementById(id), ls=localStorage, wait=ms=>new Promise(r=>setTimeout(r,ms));
const WAKE=/\b(?:(?:hey|hay|hi|ok|okay|a)\s+)?(?:loo+ie?|lou+[ie]+s?|looey|lewie|luey|looi|loui|lui)\b/i, WAKE_G=new RegExp(WAKE.source,'gi');
const ANGRY=['Hey! Cut it out!','Okay, that is enough!'], ANNOY=['Seriously?','Stop poking me.'], LOVE=['Aww, that feels nice.','Mmm, right there.'];
const YES=/\b(yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|confirm|approve)\b/i, NO=/\b(no|nope|nah|cancel|don'?t|stop|deny)\b/i;
let mode='off', busy=false, turn=0, deadline=0, echoUntil=0, spoken=new Set(), muted=ls.muted==='1', actx;
const status=t=>$('status').textContent=t, caption=t=>$('caption').textContent=t;
const hold=()=>deadline=Date.now()+10000;
const base=()=>mode==='awake'?'listening':'asleep';

// ---------- build the modules ----------
const face=new Face($('face')), voice=new Voice(), anim=new Anim(face), sfx=new Sfx(), reg=buildRegistry();
const regErrors=validateRegistry(reg); if(regErrors.length) console.warn('[registry]',regErrors);
try{ await store.open(); }catch(e){ console.warn('[store]',e); store.fallback(); }
const actionlog=new ActionLog(store), memory=new Memory(store), convo=new Convo(store), tasks=new Tasks(store), notes=new Notes(store), files=new Files(store);
const mood=new Mood({store}), proactive=new Proactive({store}); await mood.load(); await proactive.load();
const tools=new Tools(actionlog);
registerAll({tools,memory,tasks,notes,files,convo,proactive,getKey:()=>ls.groq_key,getModel:()=>ls.groq_model});
const brain=new Brain({tools,memory,convo,mood,key:()=>ls.groq_key,model:()=>ls.groq_model,moves:()=>reg.aiTags()}); await brain.seed();
const choreo=new Choreo({face,anim,sfx,hub:{send:sendToHub},reg,ctx:()=>({asleep:mode!=='awake',speaking:voice.speaking})});
const vision=new Vision(onVision);

// ---------- UI ----------
const storageNote=()=>store.persistent?'Saved on this device (IndexedDB).':'⚠ Browser storage is unavailable, so memory only lasts until you close this tab.';
const ui=createUI({memory,tasks,notes,files,convo,actionlog,reg,choreo,mood,proactive,world:()=>vision.world,saveWorld:()=>{ ls.world=JSON.stringify(vision.world); },typed,stats:storageNote,extend:extendUI});
tools.confirmFn=q=>ui.confirm(q);
function dots(){
  ui.dot('cam',vision.on?'on':'off','Camera '+(vision.on?'on':'off')); ui.dot('mic',mode==='off'?'off':'on','Microphone '+(mode==='off'?'off':'listening'));
  ui.dot('svc','off','No external services connected yet');
}
const aiDot=s=>ui.dot('ai',s,{on:'AI ready',off:'No Groq key',busy:'AI working',err:'AI error'}[s]);
aiDot(ls.groq_key?'on':'off');

// ---------- audio cue / mode changes ----------
function chime(){ try{ actx??=new AudioContext(); [660,880].forEach((f,i)=>{ const o=actx.createOscillator(), g=actx.createGain(), t=actx.currentTime+i*.12;
  o.frequency.value=f; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(.12,t); g.gain.exponentialRampToValueAtTime(.001,t+.15); o.start(t); o.stop(t+.16); }); }catch{} }
function uiBtn(){ $('talk').textContent={off:'Start',asleep:'Wake',awake:'Sleep'}[mode]; $('talk').classList.toggle('on',mode==='awake'); dots(); }
function wake(){ if(mode==='awake') return; choreo.stop(); mode='awake'; chime(); hold(); uiBtn(); director.userActive(); face.setState('surprise'); status('Listening…');
  setTimeout(()=>{ if(mode==='awake'&&!busy&&choreo.idle) face.setState('listening'); },700); }
const endGame=()=>{ try{ globalThis.__looi5?.games?.active&&globalThis.__looi5.games.stop('quit'); }catch{} }; // review: a gesture game never keeps running on a sleeping/off face
function sleep(auto=false){ endGame(); choreo.stop(); anim.stop(); mode='asleep'; turn++; busy=false; voice.stopSpeaking(); face.setTalking(false); face.setState('asleep'); status('Say “Hey LOOI”'); caption(''); uiBtn();
  if(auto) choreo.play('fallasleep',{force:true,silent:true}); }
function micOff(){ endGame(); choreo.stop(); anim.stop(); mode='off'; turn++; busy=false; voice.stop(); face.setTalking(false); face.setState('asleep'); status('Tap Start'); uiBtn(); }
function barge(){ turn++; voice.stopSpeaking(); busy=false; face.setTalking(false); face.setState('listening'); status('Listening…'); }

// ---------- reply parsing: emotions, effects, props, extra moves, hub actions ----------
function parse(raw){
  const segs=[], acts=[]; let mood_='idle', pend={fx:[],pre:null,move:null};
  for(const tok of raw.split(/(\[\w+\])/)){
    const m=tok.match(/^\[(\w+)\]$/);
    if(m){ const t=m[1].toLowerCase(); if(EMO.includes(t)) mood_=t; else if(ACT.includes(t)) acts.push(t); else if(FXD[t]) pend.fx.push(t); else if(PRESET.has(t)) pend.pre=t;
      else{ const id=reg.byTag(t); if(id&&reg.get(id).kf.length) pend.move=id; } }
    else if(tok.trim()){ segs.push({mood:mood_,text:tok.trim(),...pend}); pend={fx:[],pre:null,move:null}; }
  }
  const l=segs.at(-1); if(l){ l.fx.push(...pend.fx); l.pre??=pend.pre; l.move??=pend.move; }
  return {segs,acts};
}
const isEcho=t=>{ const w=t.toLowerCase().match(/[a-z']+/g)||[]; return !w.length||w.filter(x=>spoken.has(x)).length/w.length>=.6; };

// ---------- talking to the brain. Resolves 'spoke' | 'quiet' | 'error' | 'cancel' ----------
async function respond(text,pro=false,label){
  const my=++turn; let result='cancel', failed=false; busy=true; hold(); aiDot('busy');
  if(!pro){ face.setState('thinking'); status('Thinking…'); caption('You: '+text); mood.event('speech'); director.userActive(); }
  try{
    const raw=await brain.ask(text,{pro,camera:vision.on?vision.describe():'',label});
    if(my!==turn) return result;
    if(!raw){ result='quiet'; return result; }
    const {segs,acts}=parse(raw);
    acts.forEach(a=>{ console.log('[action]',a); sendToHub(a); });
    $('tags').textContent=acts.length?acts.map(a=>`[${a}]`).join(' ')+` (${hubName()})`:'';
    const full=segs.map(s=>s.text).join(' '); caption(full); spoken=new Set(full.toLowerCase().match(/[a-z']+/g)||[]);
    result='spoke'; aiDot('on');
    for(const s of segs){
      if(my!==turn) return result;
      face.setState(s.mood); status('Talking…'); s.fx.forEach(f=>anim.fx(f,3));
      if(s.pre) choreo.play('prop.'+s.pre,{src:'ai',keep:true,silent:muted});
      if(s.move) choreo.play(s.move,{src:'ai',silent:muted});
      if(muted) await wait(Math.min(4000,700+s.text.length*45)); else{ face.setTalking(true); await voice.speak(s.text,s.mood); face.setTalking(false); }
    }
    echoUntil=Date.now()+2500; if(my===turn&&!muted) await wait(500);
  }catch(e){
    if(e==='aborted') result='cancel';
    else{ result='error'; aiDot('err'); console.warn('[respond]',e);
      if(my===turn&&!pro){ failed=true; face.setState('sad'); face.setTalking(false); status(String(e)); setTimeout(()=>{ if(mode==='awake'&&!busy){ face.setState('listening'); status('Listening…'); } },3000); } }
  }finally{
    if(my===turn){ busy=false; face.setTalking(false); hold(); if(result!=='error') aiDot(ls.groq_key?'on':'off'); if(mode==='awake'&&!failed&&!anim.busy&&choreo.idle){ face.setState('listening'); status('Listening…'); } }
  }
  return result;
}
bus.on('brain:tool',({name})=>{ status('Working on it… ('+name.replace(/_/g,' ')+')'); face.setState('thinking'); });

// ---------- voice input ----------
voice.cb=(t,fin)=>{
  const G=globalThis.__looi5?.games; if(G?.active){ if(fin&&G.onUserText(t)) return; if(voice.speaking||Date.now()<echoUntil) return; } // v5: during a game, 'stop' ends it and LOOI's own countdown is never a wake word or barge-in
  if(mode==='asleep'){ if(WAKE.test(t)) wake(); return; }
  if(mode!=='awake') return;
  if((voice.speaking||Date.now()<echoUntil)&&isEcho(t)) return; // ignore its own voice
  hold();
  if(fin&&ui.confirmPending){ const yes=YES.test(t), no=NO.test(t); if(yes!==no){ ui.answerConfirm(yes); return; } }
  if(voice.speaking){ if(ls.barge==='0'||(!fin&&t.split(/\s+/).length<2)) return; barge(); }
  if(!fin) return caption(t);
  const q=t.replace(WAKE_G,'').trim(); if(q.length>1) respond(q);
};
voice.onerr=m=>{ micOff(); status(m); face.setState('sad'); };
setInterval(()=>{ if(globalThis.__looi5?.games?.active) hold(); if(mode==='awake'&&!busy&&!voice.speaking&&!ui.confirmPending&&Date.now()>deadline) sleep(true); },500); // review: a running game (and 10 s after it) keeps LOOI awake
$('talk').onclick=()=>{
  voice.unlock(); navigator.wakeLock?.request('screen').catch(()=>{});
  if(!ls.groq_key){ $('dlg').showModal(); return status('Add your Groq key first'); }
  if(mode==='off'){ const p=Voice.problem(); if(p) return status(p); voice.start(); mode='asleep'; face.setState('asleep'); status('Say “Hey LOOI”'); uiBtn(); }
  else if(mode==='asleep') wake();
  else if(voice.speaking) barge(); else sleep();
};
// typed chat (Chat tab): works without the microphone
function typed(text){
  voice.unlock();
  if(!ls.groq_key){ $('dlg').showModal(); return status('Add your Groq key first'); }
  if(mode==='asleep') wake();
  respond(text).then(()=>{ if(mode==='off') setTimeout(()=>{ if(!busy&&mode==='off') face.setState('asleep'); },2500); });
}

// ---------- the director: autonomous reactions + speaking policy ----------
const director=new Director({choreo,proactive,mood,env:{
  mode:()=>mode, busy:()=>busy, speaking:()=>voice.speaking, muted:()=>muted, camera:()=>vision.on,
  idle:()=>!busy&&!voice.speaking&&!anim.busy&&choreo.idle&&!ui.confirmPending,
  personVisible:()=>vision.personAt>0&&Date.now()-vision.personAt<5000,
  wake, toast:(m,a)=>ui.toast(m,a),
  say:(text,m)=>{ if(muted||mode==='off') return Promise.resolve(); face.setState(m||'happy'); face.setTalking(true); caption(text); return voice.speak(text,m).then(()=>{ face.setTalking(false); if(!busy) face.setState(base()); }); },
  askEvent:(text,label)=>respond(text,true,label),
}});
function onVision(e){
  if(e.type==='tick'){ $('seen').textContent=vision.now.join(' · ')+(vision.gesture?'  ✋ '+vision.gesture:''); return director.onVision(e); }
  if(e.type==='gesture') director.userActive();
  if(mode==='asleep'&&e.name==='Open_Palm') return wake();
  if(e.name==='Open_Palm'&&voice.speaking) return barge();
  director.onVision(e);
}
$('cam').onclick=async()=>{
  if(vision.on){ vision.stop(); $('seen').textContent=''; $('cam').classList.remove('on'); dots(); return; }
  status('Loading vision…'); try{ await vision.start(); $('cam').classList.add('on'); status('Camera on'); dots(); }
  catch(e){ status('Camera/vision failed: '+(e.message||e)); dots(); }
};

// ---------- touch: poke / annoy / angry / stroke ----------
let taps=[], down=null, moved=0, stroked=false;
const cv=$('face');
cv.onpointerdown=e=>{ down={x:e.clientX,y:e.clientY}; moved=0; stroked=false; };
cv.onpointermove=e=>{ if(!down) return; moved+=Math.hypot(e.clientX-down.x,e.clientY-down.y); down={x:e.clientX,y:e.clientY};
  if(moved>120&&!stroked){ stroked=true; director.touch('stroke',{love:LOVE}); } };
cv.onpointerup=()=>{ if(down&&moved<15){ const n=Date.now(); taps=taps.filter(t=>n-t<2500); taps.push(n);
  director.touch(taps.length>=4?'angry':taps.length>=2?'annoy':'tap',{annoy:ANNOY,angry:ANGRY}); } down=null; };

// ---------- reminders, files, hub log ----------
bus.on('reminder:due',r=>{ director.onReminder(r); actionlog.add({tool:'reminder_due',args:{text:r.text},status:'info',result:r.missed?'missed while app was closed':'fired',source:'system'}); });
bus.on('files:changed',e=>{ if(e.origin==='generated') ui.toast('📄 '+e.name+' is ready',{label:'Download',fn:()=>files.download(e.id)}); });
bus.on('hub:cmd',c=>actionlog.add({tool:'hub.'+c.name,args:c,status:'info',result:'simulated via '+hubName(),source:'robot'}));
await tasks.start();

// ---------- settings ----------
const fillVoices=()=>{ const b=(navigator.language||'en').slice(0,2), vs=speechSynthesis.getVoices().filter(v=>v.lang.startsWith(b));
  $('voice').replaceChildren(new Option('Auto (male)',''),...vs.map(v=>new Option(v.name,v.name))); $('voice').value=ls.voice||''; };
speechSynthesis.onvoiceschanged=fillVoices;
const setMute=()=>{ $('mute').textContent=muted?'🔇':'🔊'; sfx.on=!muted; if(muted) voice.stopSpeaking(); };
$('mute').onclick=()=>{ muted=!muted; ls.muted=muted?'1':'0'; setMute(); };
$('gear').onclick=()=>{ $('key').value=ls.groq_key||''; $('model').value=ls.groq_model||''; $('barge').checked=ls.barge!=='0'; fillVoices(); $('dlg').showModal(); };
$('save').onclick=()=>{ ls.groq_key=$('key').value.trim(); ls.groq_model=$('model').value.trim(); ls.voice=$('voice').value; ls.barge=$('barge').checked?'1':'0'; $('dlg').close(); aiDot(ls.groq_key?'on':'off'); };
$('test').onclick=()=>{ ls.voice=$('voice').value; voice.unlock(); voice.speak("Hey, I'm LOOI. Pretty natural, right?",'happy'); };
$('off').onclick=()=>{ $('dlg').close(); micOff(); };
$('close').onclick=()=>$('dlg').close();

bootV5({face,anim,choreo,reg,director,brain,tools,memory,convo,tasks,notes,files,mood,proactive,store,ui,vision,actionlog,sfx,voice,bus,typed,mode:()=>mode,muted:()=>muted}); // v5: never throws; v4 keeps working if it fails
// ---------- heartbeat ----------
setInterval(()=>{ mood.tick(); director.tick(); },1000);
setMute(); uiBtn(); status(store.persistent?(Voice.problem()||'Tap Start'):storageNote());
window.__looi={face,anim,choreo,reg,director,brain,tools,memory,convo,tasks,notes,files,mood,proactive,store,ui,vision,actionlog,sfx,state:()=>({mode,busy,muted})}; // handle for debugging and tests
