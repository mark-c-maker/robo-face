// Review fix: v4 mode 'off' (before Start, or typing only) must not swallow safety/alert faces; it still never speaks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Arbiter} from '../js/persona/arbiter.js';

function rig(){
  const clock={t:Date.UTC(2026,10,30,15,0,0)}, q=[]; let id=0;
  const timers={set(fn,ms){ q.push({id:++id,fn,at:clock.t+ms}); return id; },clear(i){ const k=q.findIndex(t=>t.id===i); if(k>=0) q.splice(k,1); }};
  const run=async ms=>{ const end=clock.t+ms; for(;;){ q.sort((a,b)=>a.at-b.at); const t=q[0]; if(!t||t.at>end) break; clock.t=t.at; q.shift(); t.fn(); await Promise.resolve(); } clock.t=end; };
  const E={mode:'off',busy:false,muted:false,woke:0}, said=[], played=[], decided=[];
  const env={mode:()=>E.mode,busy:()=>E.busy,speaking:()=>false,muted:()=>E.muted,wake(){ E.woke++; },say(t){ said.push(t); return Promise.resolve(); },askEvent(a){ said.push(a); return Promise.resolve(); }};
  const choreo={play(id,o){ if(!['alarm','printer_alarm','worried','celebrate'].includes(id)) return {ok:false,reason:'unknown'}; played.push({id,o}); return {ok:true}; }};
  const proactive={decide(ev){ decided.push(ev); return {action:'speak',reason:'ok'}; }};
  const a=new Arbiter({proactive,env,choreo,now:()=>clock.t,timers,doc:null});
  return {a,E,said,played,decided,run};
}

test('off: printer safety alarm shows the forced face with sound, never speaks', ()=>{
  const {a,said,played,decided,E}=rig();
  const r=a.offer({cat:'safety',key:'printer:spaghetti',importance:1,text:'Spaghetti on the printer!',move:['printer_alarm','alarm']});
  assert.deepEqual(r,{action:'emote',reason:'off'});
  assert.equal(played[0].id,'printer_alarm'); assert.equal(played[0].o.force,true); assert.equal(played[0].o.silent,undefined,'sound plays');
  assert.equal(said.length,0); assert.equal(decided.length,0,'proactive budget not consulted'); assert.equal(E.woke,0);
});
test('off: focus break alert emotes; muted keeps it silent', ()=>{
  const {a,E,played}=rig();
  assert.deepEqual(a.offer({cat:'alert',key:'focus:break',text:'Break time!',move:'celebrate'}),{action:'emote',reason:'off'});
  assert.equal(played[0].o.force,false);
  E.muted=true; a.offer({cat:'alert',key:'battery:low',text:'Battery low',move:'worried'});
  assert.equal(played[1].o.silent,true);
});
test('off: alert without a move is dropped (nothing to show), other categories still dropped as off', ()=>{
  const {a,played,said}=rig();
  assert.deepEqual(a.offer({cat:'alert',key:'x',text:'words only'}),{action:'drop',reason:'off+no-move'});
  for(const cat of ['sports','music','social','idle']) assert.deepEqual(a.offer({cat,key:'k'+cat,text:'hi',move:'celebrate'}),{action:'drop',reason:'off'});
  assert.equal(played.length,0); assert.equal(said.length,0);
});
test('off + busy: safety face forced now, queued item is emoted (not spoken) on drain', async ()=>{
  const {a,E,said,played,run}=rig(); E.busy=true;
  assert.equal(a.offer({cat:'safety',key:'p',importance:.9,text:'Check the printer!',move:'alarm'}).action,'queued');
  assert.equal(played.length,1); assert.equal(played[0].o.force,true);
  assert.equal(a.offer({cat:'alert',key:'b',text:'Break!',move:'worried'}).action,'queued');
  E.busy=false; await run(3000);
  assert.equal(said.length,0,'never speaks while off');
  assert.deepEqual(played.map(p=>p.id),['alarm','worried'],'safety face not replayed; alert face shown on drain');
  assert.ok(a.log.some(e=>e.key==='p'&&e.action==='emote'&&e.reason==='off'));
});
test('awake is unchanged: safety still speaks', ()=>{
  const {a,E,said}=rig(); E.mode='awake';
  assert.equal(a.offer({cat:'safety',key:'s',text:'Fire!',move:'alarm'}).action,'speak'); assert.deepEqual(said,['Fire!']);
});
