// Focus buddy (fake clock): DND for the session, break via arbiter, pause when the owner leaves the camera view, stop/restore.
// Plus a small jsdom test of the Me tab additions (js/ui/persona.js) using the real arbiter, profile, battery and focus objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {memStore} from './helpers.js';
import {installFocus} from '../js/v5/focus.js';
import {Proactive} from '../js/persona/proactive.js';
import {Arbiter} from '../js/persona/arbiter.js';
import {Profile} from '../js/persona/profile.js';
import {installBattery} from '../js/v5/battery.js';
import {installPersonaUI} from '../js/ui/persona.js';

const MIN=60000;
function fakeTimers(clock){
  const q=[]; let id=0;
  return {q,set(fn,ms){ const t={id:++id,fn,at:clock.t+ms}; q.push(t); return t.id; },clear(i){ const k=q.findIndex(t=>t.id===i); if(k>=0) q.splice(k,1); },
    every(fn,ms){ const t={id:++id,fn,at:clock.t+ms,every:ms}; q.push(t); return t.id; },stop(i){ this.clear(i); },
    async advance(ms){ const end=clock.t+ms; for(;;){ q.sort((a,b)=>a.at-b.at); const t=q[0]; if(!t||t.at>end) break; clock.t=t.at; if(t.every) t.at+=t.every; else q.shift(); t.fn(); for(let i=0;i<5;i++) await Promise.resolve(); } clock.t=end; }};
}
function rig({camera=true,known=['focus','stretch','proud']}={}){
  const clock={t:Date.UTC(2026,10,30,15)}, now=()=>clock.t, timers=fakeTimers(clock), offers=[], played=[], regd=[];
  const proactive=new Proactive({now}); proactive.cfg.quiet.on=false;
  const arbiter={offer(o){ offers.push({...o,dndAtOffer:proactive.dndActive()}); return {action:'speak',reason:'ok'}; }};
  const choreo={play(id){ if(!known.includes(id)) return {ok:false,reason:'unknown'}; played.push(id); return {ok:true}; }};
  const E={camera};
  const F={proactive,arbiter,choreo,now,env:{mode:()=>'awake',muted:()=>false,camera:()=>E.camera},pm:{register:p=>regd.push(p),status:()=>({state:'disconnected'})}};
  const fo=installFocus(F,{timers});
  return {fo,clock,timers,offers,played,proactive,E,regd,F};
}

test('start: validates, mutes interruptions for the session, plays the focus face', async ()=>{
  const {fo,proactive,played,clock}=rig();
  assert.equal((await fo.start({minutes:0})).ok,false); assert.equal((await fo.start({minutes:25,break:99})).ok,false);
  const r=await fo.start({}); assert.equal(r.ok,true); assert.equal(r.minutes,25); assert.equal(r.break_minutes,5); assert.equal(r.face,'focus');
  assert.deepEqual(played,['focus'],"falls back from 'focus_mode' while that move doesn't exist");
  assert.equal(proactive.dndActive(),true); assert.equal(proactive.cfg.dndUntil,clock.t+25*MIN);
  assert.equal(fo.status().remaining_min,25); assert.equal(fo.status().phase,'focus');
});
test('focus -> break (DND restored first, line through the arbiter as alert) -> idle', async ()=>{
  const {fo,timers,offers,proactive}=rig();
  await fo.start({minutes:25,break:5});
  await timers.advance(24*MIN); assert.equal(offers.length,0); assert.equal(fo.status().remaining_min,1);
  await timers.advance(1*MIN);
  assert.equal(fo.state.phase,'break'); assert.equal(proactive.dndActive(),false);
  const b=offers[0]; assert.equal(b.cat,'alert'); assert.equal(b.dndAtOffer,false); assert.deepEqual(b.move,['break_time','stretch']); assert.match(b.text,/5-minute break/);
  await timers.advance(5*MIN); assert.equal(fo.state.phase,'idle'); assert.equal(offers.length,2); assert.equal(offers[1].cat,'alert'); assert.match(offers[1].text,/Break's over/);
  assert.equal(fo.state.rounds_done,1);
});
test('pauses while the owner is out of view (camera on), resumes when they come back', async ()=>{
  const {fo,timers,offers}=rig();
  await fo.start({minutes:10,break:2}); await timers.advance(4*MIN);
  fo.onScene({type:'person_leave'}); assert.equal(fo.state.paused,true); assert.equal(fo.state.paused_reason,'away');
  await timers.advance(20*MIN); assert.equal(fo.state.phase,'focus','clock stood still'); assert.equal(fo.status().remaining_min,6); assert.match(fo.status().summary,/stepped away/);
  fo.onScene({type:'person_enter'}); assert.equal(fo.state.paused,false);
  await timers.advance(6*MIN-1); assert.equal(fo.state.phase,'focus'); await timers.advance(1); assert.equal(fo.state.phase,'break'); assert.equal(offers.length,1);
});
test('no pause when the camera is off; camera switched off while away resumes the clock', async ()=>{
  const a=rig({camera:false}); await a.fo.start({minutes:10}); a.fo.onScene({type:'person_leave'}); assert.equal(a.fo.state.paused,false);
  const b=rig(); await b.fo.start({minutes:10}); b.fo.onScene({type:'person_leave'}); assert.equal(b.fo.state.paused,true);
  b.E.camera=false; await b.timers.advance(30000); assert.equal(b.fo.state.paused,false);
  b.fo.onScene({type:'person_enter'}); assert.equal(b.fo.state.paused,false);
});
test('manual pause/resume, stop restores the DND that was there before', async ()=>{
  const {fo,proactive,clock,timers}=rig();
  proactive.cfg.dndUntil=clock.t+90*MIN; const prev=proactive.cfg.dndUntil;
  await fo.start({minutes:25}); assert.equal(proactive.cfg.dndUntil,prev,'a longer user DND is kept');
  assert.equal(fo.pause(),true); assert.equal(fo.pause(),false); await timers.advance(10*MIN); assert.equal(fo.resume(),true);
  const r=await fo.stop(); assert.equal(r.ok,true); assert.equal(r.was,'focus'); assert.equal(proactive.cfg.dndUntil,prev); assert.equal(fo.state.phase,'idle');
  assert.equal((await fo.stop()).was,'idle');
});
test('a DND the user changes during focus is not clobbered', async ()=>{
  const {fo,proactive,timers}=rig();
  await fo.start({minutes:25}); await proactive.setDnd(0); assert.equal(proactive.dndActive(),false);
  await timers.advance(25*MIN); assert.equal(proactive.dndActive(),false); assert.equal(fo.state.phase,'break');
});
test('tools and router hint', async ()=>{
  const {regd,timers}=rig(), pl=regd[0], T=n=>pl.tools.find(t=>t.name===n);
  assert.ok(pl.hint.test('start a pomodoro')); assert.ok(pl.hint.test('help me focus for 40 minutes')); assert.ok(!pl.hint.test("what's the weather"));
  const r=await T('focus_start').run({minutes:40,break:10}); assert.equal(r.ok,true); assert.equal(r.idea,undefined,'no lights idea without Home Assistant');
  await timers.advance(15*MIN); assert.equal(T('focus_status').run().remaining_min,25);
  assert.equal((await T('focus_stop').run()).focused_minutes,15);
});

test('a new session counts focused time from zero; empty/null break means the default 5 min', async ()=>{
  const {fo,timers}=rig();
  await fo.start({minutes:10,break:0}); await timers.advance(10*MIN); assert.equal(fo.state.phase,'idle','no break: straight to idle');
  const r=await fo.start({minutes:20,break:''}); assert.equal(r.ok,true); assert.equal(r.break_minutes,5,'empty string = default');
  await timers.advance(5*MIN); assert.equal((await fo.stop()).focused_minutes,5,'the earlier 10 min are not carried over');
  assert.equal((await fo.start({minutes:20,break:null})).break_minutes,5); assert.equal((await fo.start({minutes:20,break:'  '})).break_minutes,5);
  assert.equal((await fo.start({minutes:20,break:0})).break_minutes,0,'an explicit 0 is still allowed');
  await fo.stop();
});

// ---------------- Me tab ----------------
function sheetKit(doc){
  const h=(tag,props={},...kids)=>{ const e=doc.createElement(tag);
    for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); }
    for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:doc.createTextNode(String(c))); return e; };
  const row=(main,meta,...btns)=>h('div',{class:'row'},h('div',{class:'main'},h('div',{class:'t'},main),meta?h('div',{class:'m'},meta):null),h('div',{class:'btns'},...btns));
  const btn=(label,fn,title)=>h('button',{class:'sm',onclick:fn,title,'aria-label':title||label},label);
  const input=(ph,props={})=>h('input',{placeholder:ph,...props});
  return {h,row,btn,input};
}
test('Me tab: appends personality, interruptions, battery and focus sections (text only)', async ()=>{
  const dom=new JSDOM('<!doctype html><body></body>'), doc=dom.window.document, kit=sheetKit(doc), toasts=[];
  const clock={t:Date.UTC(2026,10,30,15)}, now=()=>clock.t, timers=fakeTimers(clock);
  const R={me:async()=>[kit.h('p',{},'v4 me')]}; let renders=0;
  const ext={R,TABS:[],render:()=>{ renders++; },confirm:async()=>true,toast:m=>toasts.push(m),...kit};
  const env={mode:()=>'awake',busy:()=>false,speaking:()=>false,muted:()=>false,say:async()=>{},camera:()=>true};
  const A=new Arbiter({proactive:{decide:()=>({action:'speak',reason:'ok'})},env,choreo:{play:()=>({ok:true})},store:memStore(),now,timers});
  A.offer({cat:'social',key:'<img src=x onerror=alert(1)>',text:'hi'});
  const P=new Profile({now,timers}); await P.addJoke({text:'<b>Toaster</b> plot',quote:'the toaster is plotting'},['the toaster is plotting']); P.checkSerious('my cat died');
  const B=installBattery({now,bus:null},{nav:{},autostart:true}); await B.ready;
  const Fo=installFocus({now,env,proactive:new Proactive({now})},{timers});
  installPersonaUI({ext,now},{arbiter:A,profile:P,battery:B,focus:Fo},{timers});
  const box=doc.createElement('div'); doc.body.append(box); box.append(...(await R.me()));
  const text=box.textContent;
  assert.match(text,/v4 me/); assert.match(text,/Who LOOI is becoming/); assert.match(text,/Serious mode \(grief\)/); assert.match(text,/Toaster\/?b? plot/);
  assert.match(text,/What gets LOOI talking/); assert.match(text,/Battery awareness isn't supported in this browser/); assert.match(text,/Focus timer/);
  assert.equal(box.querySelector('img'),null,'untrusted text never becomes HTML'); assert.equal(box.querySelector('b'),box.querySelector('.ps-d b'),'only our own <b> tags');
  const btn=label=>[...box.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);
  btn('More social').onclick(); await new Promise(r=>setImmediate(r)); assert.equal(A.weights.social,1.25);
  btn('Lighten up').onclick(); assert.equal(P.serious,false);
  await btn('Delete running joke').onclick(); assert.equal(P.jokes.length,0);
  box.replaceChildren(...(await R.me())); box.querySelector('input[aria-label="Break minutes"]').value='';
  await btn('Start').onclick(); assert.equal(Fo.state.phase,'focus'); assert.ok(toasts.some(t=>/Focus for 25 min, then a 5-min break/.test(t)),'empty Break box = default 5 min'); assert.equal(Fo.state.break_minutes,5);
  box.replaceChildren(...(await R.me())); const clk=box.querySelector('.ps-clock'); assert.match(clk.textContent,/Focus 25:00/);
  await timers.advance(61000); assert.match(clk.textContent,/Focus 23:59/,'live clock while the tab is open');
  box.replaceChildren(); await timers.advance(2000); assert.equal(timers.q.filter(t=>t.every).length,0,'clock stops once the tab is closed'); assert.ok(renders>0);
});
