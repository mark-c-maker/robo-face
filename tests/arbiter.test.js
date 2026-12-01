// Arbiter: ordering, queue/drain/ttl, music & game rules, mood, DND/quiet-hours passthrough (real v4 Proactive), weights persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {memStore} from './helpers.js';
import {Arbiter,installArbiter,PRI,SPEECH_MAX} from '../js/persona/arbiter.js';
import {Proactive} from '../js/persona/proactive.js';

function fakeTimers(clock){
  const q=[]; let id=0;
  return {q,set(fn,ms){ const t={id:++id,fn,at:clock.t+ms}; q.push(t); return t.id; },clear(i){ const k=q.findIndex(t=>t.id===i); if(k>=0) q.splice(k,1); },
    every(fn,ms){ const t={id:++id,fn,at:clock.t+ms,every:ms}; q.push(t); return t.id; },stopEvery(i){ this.clear(i); },
    async advance(ms){ const end=clock.t+ms; for(;;){ q.sort((a,b)=>a.at-b.at); const t=q[0]; if(!t||t.at>end) break; clock.t=t.at; if(t.every) t.at+=t.every; else q.shift(); t.fn(); await Promise.resolve(); await Promise.resolve(); } clock.t=end; }};
}
function rig({policy='open',known=['tilt','alarm','worried','celebrate'],mood=null}={}){
  const clock={t:Date.UTC(2026,10,30,15,0,0)}, now=()=>clock.t, timers=fakeTimers(clock);
  const said=[], played=[], E={mode:'awake',busy:false,speaking:false,muted:false,woke:0,hold:null};
  const env={mode:()=>E.mode,busy:()=>E.busy,speaking:()=>E.speaking,muted:()=>E.muted,wake(){ E.woke++; E.mode='awake'; },
    say(t,e){ said.push({t,e}); return E.hold?new Promise(r=>{ E.release=r; }):Promise.resolve(); },askEvent(a,l){ said.push({ask:a,l}); return Promise.resolve('spoke'); }};
  const choreo={play(id,o){ if(!known.includes(id)) return {ok:false,reason:'unknown'}; played.push({id,o}); return {ok:true}; }};
  let proactive;
  if(policy==='real'){ proactive=new Proactive({now}); proactive.cfg.quiet.on=false; }
  else proactive={calls:[],decide(ev){ this.calls.push(ev); return {action:'speak',reason:'ok'}; },cfg:{}};
  const a=new Arbiter({proactive,env,choreo,mood,now,timers});
  return {a,E,said,played,clock,timers,proactive,now};
}
const flush=()=>new Promise(r=>setImmediate(r));

test('speaks a fixed line with its move, maps category to proactive pri', ()=>{
  const {a,said,played,proactive}=rig();
  const r=a.offer({cat:'sports',key:'s1',importance:.6,text:'Touchdown!',emotion:'happy',move:'celebrate'});
  assert.deepEqual(r,{action:'speak',reason:'ok'});
  assert.equal(said[0].t,'Touchdown!'); assert.equal(played[0].id,'celebrate');
  assert.equal(proactive.calls[0].pri,PRI.sports); assert.equal(proactive.calls[0].emote,true);
  assert.equal(a.log.at(-1).action,'speak');
});
test('ask goes through env.askEvent; invalid offers are dropped', ()=>{
  const {a,said}=rig();
  assert.equal(a.offer({cat:'social',ask:'[event: hi] (or [quiet])',label:'hi'}).action,'speak'); assert.equal(said[0].l,'hi');
  assert.equal(a.offer({cat:'social'}).action,'drop'); assert.equal(a.offer(null).action,'drop');
});
test('busy: queue, then drain highest score first, one speech at a time', async ()=>{
  const {a,E,said,timers}=rig(); E.busy=true; E.hold=true;
  assert.equal(a.offer({cat:'idle',key:'i',importance:.5,text:'idle'}).action,'queued');
  assert.equal(a.offer({cat:'social',key:'s',importance:.3,text:'social'}).action,'queued');
  assert.equal(a.offer({cat:'alert',key:'al',importance:.6,text:'alert'}).action,'queued');
  assert.equal(a.offer({cat:'alert',key:'al',importance:.6,text:'alert'}).reason,'already-queued');
  assert.deepEqual(a.queue.map(x=>x.key),['al','i','s']);
  await timers.advance(1000); assert.equal(said.length,0,'still busy');
  E.busy=false; await timers.advance(1000);
  assert.deepEqual(said.map(x=>x.t),['alert']);
  await timers.advance(3000); assert.equal(said.length,1,'never two speeches at once');
  assert.equal(a.offer({cat:'social',key:'new',importance:.3,text:'new'}).action,'queued','LOOI itself is talking');
  E.release(); await flush(); await timers.advance(1000);
  assert.equal(said[1].t,'idle');
});
test('queued items expire after ttl', async ()=>{
  const {a,E,said,timers}=rig(); E.speaking=true;
  a.offer({cat:'social',key:'x',text:'late',ttl:5000});
  await timers.advance(6000); E.speaking=false; await timers.advance(2000);
  assert.equal(said.length,0); assert.equal(a.queue.length,0);
  assert.ok(a.log.some(e=>e.key==='x'&&e.reason==='expired'));
});
test('ui confirm pending counts as busy', ()=>{
  const r=rig(); r.a.ui={confirmPending:true}; assert.equal(r.a.offer({cat:'alert',text:'x'}).action,'queued');
});
test('music playing: only safety/alert or importance >= .7 speak, others emote', async ()=>{
  const {a,said,played}=rig(); a.set('musicPlaying',true);
  assert.deepEqual(a.offer({cat:'social',key:'a',importance:.5,text:'hey',move:'tilt'}),{action:'emote',reason:'music'});
  assert.equal(a.offer({cat:'music',key:'b',importance:.3,ask:'[event: x]'}).action,'drop','nothing to show');
  assert.equal(a.offer({cat:'sports',key:'c',importance:.8,text:'TD!'}).action,'speak'); await flush();
  assert.equal(a.offer({cat:'alert',key:'d',importance:.4,text:'low battery'}).action,'speak');
  assert.equal(played[0].id,'tilt'); assert.deepEqual(said.map(x=>x.t),['TD!','low battery']);
  await flush(); a.set('musicPlaying',false); a.set('micMusic',true); assert.equal(a.offer({cat:'social',key:'e',importance:.5,text:'yo',move:'tilt'}).reason,'music');
});
test('game active: only safety speaks', ()=>{
  const {a,said,played}=rig(); a.set('gameActive',true);
  assert.equal(a.offer({cat:'alert',key:'a',importance:.9,text:'reminder',move:'worried'}).action,'emote');
  const r=a.offer({cat:'safety',key:'p',importance:.9,text:'Printer problem!',move:'alarm'});
  assert.equal(r.action,'speak'); assert.equal(said[0].t,'Printer problem!');
  assert.equal(played.find(p=>p.id==='alarm').o.force,true,'safety moves are forced');
});
test('mood: grumpy lowers social, low energy lowers idle/social', ()=>{
  const mood={lbl:'grumpy',lvl:'high',label(){ return this.lbl; },energyLevel(){ return this.lvl; }};
  const {a}=rig({mood});
  assert.equal(a.score({cat:'social',importance:.5}),.3);
  assert.equal(a.score({cat:'idle',importance:.5}),.5);
  mood.lvl='low'; assert.equal(a.score({cat:'social',importance:.5}),.21); assert.equal(a.score({cat:'idle',importance:.5}),.35);
  assert.equal(a.score({cat:'alert',importance:.5}),.5);
  assert.deepEqual(a.offer({cat:'social',key:'k',importance:.3,text:'hi',move:'tilt'}),{action:'emote',reason:'low-score'});
});
test('already-mentioned key within its cooldown is dropped', async ()=>{
  const {a,clock}=rig();
  assert.equal(a.offer({cat:'social',key:'k',text:'one',cd:60000}).action,'speak'); await flush();
  assert.deepEqual(a.offer({cat:'social',key:'k',text:'two',cd:60000}),{action:'drop',reason:'mentioned'});
  clock.t+=61000; assert.equal(a.offer({cat:'social',key:'k',text:'three',cd:60000}).action,'speak');
});
test('DND and quiet hours pass through the real v4 policy', ()=>{
  const {a,proactive,said,played,clock}=rig({policy:'real'});
  proactive.cfg.dndUntil=clock.t+3600000;
  assert.deepEqual(a.offer({cat:'social',key:'a',importance:.6,text:'hi',move:'tilt'}),{action:'emote',reason:'dnd'});
  assert.equal(played.at(-1).o.silent,true,'emotes are silent in DND');
  assert.equal(a.offer({cat:'alert',key:'b',importance:.6,text:'battery'}).action,'drop');
  assert.equal(a.offer({cat:'safety',key:'c',importance:.9,text:'fire',move:'alarm'}).reason,'dnd');
  assert.equal(said.length,0);
  proactive.cfg.dndUntil=0; const d=new Date(clock.t), hh=String(d.getHours()).padStart(2,'0'), nx=String((d.getHours()+1)%24).padStart(2,'0');
  proactive.cfg.quiet={on:true,from:hh+':00',to:nx+':00'};
  assert.deepEqual(a.offer({cat:'social',key:'d',importance:.6,text:'hi',move:'tilt'}),{action:'emote',reason:'quiet-hours'});
  assert.equal(a.offer({cat:'safety',key:'e',importance:.9,text:'Printer!',move:'alarm'}).action,'speak','safety is critical');
});
test('asleep: safety/alert wake LOOI only when allowed to speak; others just emote', async ()=>{
  const {a,E,said}=rig(); E.mode='asleep';
  assert.deepEqual(a.offer({cat:'social',key:'a',text:'hi',move:'tilt'}),{action:'emote',reason:'asleep'}); assert.equal(E.woke,0);
  assert.equal(a.offer({cat:'alert',key:'b',text:'Reminder'}).action,'speak'); assert.equal(E.woke,1); assert.equal(said[0].t,'Reminder');
  await flush(); E.mode='off'; assert.deepEqual(a.offer({cat:'safety',key:'c',text:'x',move:'alarm'}),{action:'emote',reason:'off'});
  assert.deepEqual(a.offer({cat:'social',key:'d',text:'hi',move:'tilt'}),{action:'drop',reason:'off'});
  assert.equal(said.length,1,'nothing spoken while off');
});
test('muted: emote instead of speaking; unknown move ids fall back', ()=>{
  const {a,E,played}=rig(); E.muted=true;
  assert.deepEqual(a.offer({cat:'social',key:'a',text:'hi',move:['brand_new_move','tilt']}),{action:'emote',reason:'muted'});
  assert.equal(played[0].id,'tilt');
  assert.equal(a.offer({cat:'social',key:'b',text:'x',move:'nope'}).action,'drop','missing move and cannot talk');
});
test('weights persist, user can switch categories off but never safety', async ()=>{
  const store=memStore(), {a}=rig(); a.store=store;
  await a.setWeight('social',.5); await a.setWeight('idle',0); await a.setWeight('safety',0);
  assert.equal(a.weights.safety,1);
  const b=await installArbiter({store,env:{mode:()=>'awake'},proactive:{decide:()=>({action:'speak'})},choreo:{play:()=>({ok:true})},now:Date.now},{timers:{set:()=>0,clear:()=>{}}});
  assert.equal(b.weights.social,.5); assert.equal(b.weights.idle,0);
  assert.deepEqual(b.offer({cat:'idle',text:'hmm'}),{action:'drop',reason:'category-off'});
  assert.equal(b.score({cat:'social',importance:.8}),.4);
});
test('decision log keeps the last 50', ()=>{
  const {a}=rig(); for(let i=0;i<60;i++) a.offer({cat:'social',key:'k'+i,move:'tilt'});
  assert.equal(a.log.length,50); assert.equal(a.log.at(-1).key,'k59');
});
test('safety while busy: face now (forced), words when the user is free', async ()=>{
  const {a,E,said,played,timers}=rig(); E.busy=true;
  assert.equal(a.offer({cat:'safety',key:'p',importance:.9,text:'Check the printer!',move:'alarm'}).action,'queued');
  assert.equal(played[0].id,'alarm'); assert.equal(played[0].o.force,true); assert.equal(said.length,0);
  E.busy=false; await timers.advance(1000); assert.equal(said[0].t,'Check the printer!'); assert.equal(played.length,1,'face not replayed');
});
test('a speech that never settles is capped at 30 s: talking is released and the queue continues', async ()=>{
  const {a,E,said,timers}=rig(); E.hold=true; const warn=console.warn; console.warn=()=>{};
  try{
    assert.equal(a.offer({cat:'alert',key:'stuck',text:'stuck line'}).action,'speak'); assert.equal(a.talking,true);
    assert.equal(a.offer({cat:'social',key:'next',text:'next line',ttl:60000}).action,'queued');
    await timers.advance(SPEECH_MAX-1000); assert.equal(a.talking,true); assert.equal(said.length,1,'still waiting on the first speech');
    await timers.advance(2000); assert.deepEqual(said.map(x=>x.t),['stuck line','next line'],'released after 30 s, queue moved on');
    assert.equal(a.talking,true,'the queued line is now the one speaking');
  }finally{ console.warn=warn; }
});
test('a stale speech settling late does not release a newer one', async ()=>{
  const {a,E,timers}=rig(); E.hold=true; const warn=console.warn; console.warn=()=>{};
  try{
    a.offer({cat:'alert',key:'one',text:'one'}); const first=E.release;
    await timers.advance(SPEECH_MAX); assert.equal(a.talking,false);
    a.offer({cat:'alert',key:'two',text:'two'}); assert.equal(a.talking,true);
    first(); await flush(); assert.equal(a.talking,true,'old promise settling must not free the floor');
    E.release(); await flush(); assert.equal(a.talking,false);
    assert.equal(timers.q.length,0,'no cap timer left behind');
  }finally{ console.warn=warn; }
});
test('queue re-check: none when the queue is empty, paused while hidden, resumes on visible', async ()=>{
  const clock={t:0}, timers=fakeTimers(clock), L={}, doc={hidden:false,addEventListener:(t,f)=>{ L[t]=f; },removeEventListener:t=>{ delete L[t]; }}, said=[], E={busy:true};
  const env={mode:()=>'awake',busy:()=>E.busy,speaking:()=>false,muted:()=>false,say(t){ said.push(t); return Promise.resolve(); }};
  const a=new Arbiter({proactive:{decide:()=>({action:'speak',reason:'ok'})},env,choreo:{play:()=>({ok:true})},now:()=>clock.t,timers,doc});
  a.set('musicPlaying',false); a._arm(); assert.equal(timers.q.length,0,'empty queue: no timer');
  assert.equal(a.offer({cat:'alert',key:'x',text:'hello',ttl:60000}).action,'queued'); assert.equal(timers.q.length,1);
  doc.hidden=true; await timers.advance(1000); assert.equal(timers.q.length,0,'hidden: stops re-checking'); assert.equal(a.queue.length,1);
  await timers.advance(10000); assert.equal(said.length,0);
  E.busy=false; doc.hidden=false; L.visibilitychange(); assert.equal(timers.q.length,1,'visible again: re-armed');
  await timers.advance(0); assert.deepEqual(said,['hello']); await flush(); assert.equal(timers.q.length,0,'queue empty: nothing left running');
  a.stop(); assert.equal(L.visibilitychange,undefined);
});
