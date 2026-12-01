// Review fixes for js/v5/battery.js, run against the REAL Arbiter + Proactive policy (not a recording mock):
//  1. a critical warning dropped while asleep (quiet hours / DND / muted ...) stays armed and is retried, instead of being lost for the whole discharge
//  2. a printer watch does not defeat the low-battery camera saver (it uses the printer's IP camera, not the phone camera loop)
import test from 'node:test';
import assert from 'node:assert/strict';
import {memStore} from './helpers.js';
import {installBattery,SAVER_MS} from '../js/v5/battery.js';
import {Arbiter} from '../js/persona/arbiter.js';
import {Proactive} from '../js/persona/proactive.js';
import {Bus} from '../js/core/bus.js';

function rig(hour){
  const clock={t:new Date(2026,10,30,hour,0).getTime()}, now=()=>clock.t, E={mode:'asleep',muted:false}, said=[], played=[], woke=[];
  const env={mode:()=>E.mode,muted:()=>E.muted,busy:()=>false,speaking:()=>false,say:t=>{ said.push(t); return Promise.resolve(); },askEvent:()=>Promise.resolve(),wake:()=>{ woke.push(now()); E.mode='awake'; }};
  const choreo={play:id=>{ played.push(id); return {ok:true}; }};
  const proactive=new Proactive({now}), timers={set:()=>0,clear:()=>{}};
  const arbiter=new Arbiter({proactive,env,choreo,now,timers,doc:null});
  const bus=new Bus(), vision={interval:undefined};
  const F={bus,arbiter,env,vision,mood:{s:{energy:.7}},store:memStore(),now,pm:{register(){}}};
  return {F,clock,E,said,played,woke,proactive,arbiter,vision,bus};
}
const on=async r=>{ const b=installBattery(r.F,{nav:null,autostart:false}); await b.ready; return b; };

test('critical while asleep in quiet hours (02:00): dropped offer keeps the line armed, it speaks once quiet hours end', async ()=>{
  const r=rig(2), b=await on(r);
  assert.equal(r.proactive.inQuietHours(),true);
  b.update(.06,false); const out=b.update(.05,false);
  assert.equal(out[0][0],'critical'); assert.equal(out[0][1].action,'drop'); assert.match(out[0][1].reason,/quiet-hours\+no-move/);
  assert.equal(b.armed[5],true,'a dropped critical warning must stay armed'); assert.equal(r.said.length,0);
  // still quiet: retried and dropped again, still armed
  r.clock.t+=10*60000; b.update(.04,false); assert.equal(b.armed[5],true); assert.equal(r.said.length,0);
  // 07:00: quiet hours over, LOOI still asleep -> the arbiter lets the alert speak and wakes LOOI for it
  r.clock.t=new Date(2026,10,30,7,1).getTime(); const o2=b.update(.03,false);
  assert.equal(o2[0][1].action,'speak'); assert.equal(r.said.length,1); assert.match(r.said[0],/running out of energy/); assert.equal(r.woke.length,1);
  assert.equal(b.armed[5],false); assert.equal(b.armed[15],false); assert.equal(b.armed[25],false);
  r.clock.t+=60000; b.update(.02,false); assert.equal(r.said.length,1,'said once per discharge');
});
test('critical while asleep and muted: kept armed, shown/said after unmute', async ()=>{
  const r=rig(15), b=await on(r); r.E.muted=true;
  b.update(.06,false); const out=b.update(.05,false);
  assert.equal(out[0][1].action,'drop'); assert.equal(b.armed[5],true);
  r.E.muted=false; r.clock.t+=60000; const o2=b.update(.04,false);
  assert.equal(o2[0][1].action,'speak'); assert.equal(r.said.length,1); assert.equal(b.armed[5],false);
});
test('a line that got through (emote or speak) is still disarmed as before', async ()=>{
  const r=rig(2), b=await on(r); r.E.mode='awake';
  b.update(.30,false); const out=b.update(.25,false); // quiet hours: hungry has a move -> emote, not drop
  assert.equal(out[0][1].action,'emote'); assert.equal(b.armed[25],false); assert.equal(r.played[0],'hungry_power');
  r.clock.t+=60000; assert.equal(b.update(.24,false).length,0,'not re-offered');
});
test('printer monitoring does not undo the low-battery camera saver', async ()=>{
  const r=rig(15), b=await on(r); r.E.mode='awake';
  b.update(.10,false); assert.equal(r.vision.interval,SAVER_MS);
  r.bus.emit('printer:state',{monitoring:'running'}); assert.equal(r.vision.interval,SAVER_MS);
  b.update(.09,false); assert.equal(r.vision.interval,SAVER_MS);
  r.bus.emit('printer:state',{monitoring:'stopped'}); assert.equal(r.vision.interval,SAVER_MS);
  b.update(.09,true); assert.equal('interval' in r.vision,false,'charging still restores the default');
});
