// Battery: thresholds once per discharge cycle, re-arm, 20-min cooldown, charging/full lines, unsupported path, saver (interval + energy cap).
// Mocked: BatteryManager and the arbiter. The real Battery Status API only exists in Chrome; nothing here proves a real device's numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {memStore} from './helpers.js';
import {installBattery,cleanThresholds,WARN_CD,SAVER_MS} from '../js/v5/battery.js';
import {Bus} from '../js/core/bus.js';

const MIN=60000;
function rig(extra={}){
  const clock={t:Date.UTC(2026,10,30,15)}, offers=[], bus=new Bus(), events=[], regd=[];
  bus.on('battery:change',e=>events.push(e));
  const arbiter={context:{},offer(o){ offers.push(o); return {action:'speak',reason:'ok'}; }};
  const mood={s:{energy:.7},tick(){ this.s.energy=.7; }}, vision={interval:undefined};
  const F={bus,arbiter,mood,vision,store:memStore(),now:()=>clock.t,pm:{register:p=>regd.push(p)},...extra};
  return {F,clock,offers,events,mood,vision,arbiter,regd,bus};
}
const kinds=o=>o.map(x=>x.key.replace('battery:',''));
async function on(r,opts={}){ const b=installBattery(r.F,{nav:null,autostart:false,...opts}); await b.ready; return b; }

test('unsupported browser: says so, never invents a level', async ()=>{
  const r=rig(), b=installBattery(r.F,{nav:{}}); await b.ready;
  assert.deepEqual(b.state,{supported:false}); assert.equal(r.events.at(-1).supported,false);
  const s=b.status(); assert.equal(s.ok,false); assert.match(s.error,/doesn't share the battery level/); assert.equal(s.level_pct,undefined);
  const r2=rig(), b2=installBattery(r2.F,{nav:{getBattery:()=>Promise.reject(new Error('nope'))}}); await b2.ready;
  assert.equal(b2.state.supported,false);
  const tool=r.regd[0].tools.find(t=>t.name==='battery_status'); assert.equal(tool.run().ok,false);
});
test('event-driven: reads the real BatteryManager and listens for changes', async ()=>{
  const r=rig(), L={}; const bm={level:.8,charging:false,addEventListener:(t,f)=>{ L[t]=f; },removeEventListener:(t)=>{ delete L[t]; }};
  const b=installBattery(r.F,{nav:{getBattery:async()=>bm}}); await b.ready;
  assert.deepEqual([b.state.level,b.state.charging],[.8,false]);
  bm.level=.25; L.levelchange(); assert.deepEqual(kinds(r.offers),['hungry']);
  bm.charging=true; L.chargingchange(); assert.equal(b.state.charging,true);
  const s=b.status(); assert.equal(s.ok,true); assert.equal(s.level_pct,25); assert.equal(s.charging,true);
  b.stop(); assert.equal(L.levelchange,undefined);
});
test('each threshold fires once per discharge cycle; a big drop says only the most severe line', async ()=>{
  const r=rig(), b=await on(r);
  b.update(.30,false); b.update(.25,false); b.update(.24,false); b.update(.20,false);
  assert.deepEqual(kinds(r.offers),['hungry']);
  const h=r.offers[0]; assert.equal(h.cat,'social'); assert.equal(h.importance,.4); assert.deepEqual(h.move,['hungry_power','yawn']); assert.match(h.text,/hungry for power/);
  r.clock.t+=WARN_CD+1; b.update(.15,false); b.update(.12,false);
  assert.deepEqual(kinds(r.offers),['hungry','low']); assert.equal(r.offers[1].cat,'alert'); assert.equal(r.offers[1].importance,.6); assert.match(r.offers[1].text,/plug me in/);
  r.clock.t+=WARN_CD+1; b.update(.05,false); b.update(.03,false);
  assert.deepEqual(kinds(r.offers),['hungry','low','critical']); assert.equal(r.offers[2].importance,.9); assert.equal(r.offers[2].move[0],'battery_critical');
  const r2=rig(), b2=await on(r2); b2.update(.30,false); b2.update(.10,false); assert.deepEqual(kinds(r2.offers),['low']);
});
test('re-arms after charging, or when the level climbs 5 points above a threshold', async ()=>{
  const r=rig(), b=await on(r);
  b.update(.25,false); r.clock.t+=WARN_CD+1; b.update(.28,false); b.update(.25,false); assert.deepEqual(kinds(r.offers),['hungry'],'28 is not 25+5');
  b.update(.30,false); r.clock.t+=WARN_CD+1; b.update(.25,false); assert.deepEqual(kinds(r.offers),['hungry','hungry']);
  b.update(.25,true); b.update(.60,false); r.clock.t+=WARN_CD+1; b.update(.25,false);
  assert.deepEqual(kinds(r.offers),['hungry','hungry','charging','hungry']);
});
test('20-minute cooldown between warnings: inside it only the face reacts', async ()=>{
  const r=rig(), b=await on(r);
  b.update(.25,false); r.clock.t+=5*MIN; b.update(.15,false);
  assert.equal(r.offers[1].text,null); assert.equal(r.offers[1].key,'battery:low:face'); assert.equal(r.offers[1].move[0],'low_battery');
  r.clock.t+=WARN_CD; b.update(.05,false); assert.match(r.offers[2].text,/running out of energy/);
});
test('charging and full lines on real transitions only', async ()=>{
  const r=rig(), b=await on(r);
  b.update(1,true); assert.equal(r.offers.length,0,'already full and charging at start: nothing to celebrate');
  b.update(.95,false); b.update(.95,true); assert.deepEqual(kinds(r.offers),['charging']); assert.equal(r.offers[0].text,"Ahh, that's better."); assert.equal(r.offers[0].move[0],'charging_up');
  b.update(.99,true); b.update(1,true); b.update(1,true); assert.deepEqual(kinds(r.offers),['charging','full']); assert.equal(r.offers[1].text,'All fueled up!'); assert.equal(r.offers[1].move[0],'full_charge');
  b.update(1,false); b.update(1,true); assert.deepEqual(kinds(r.offers),['charging','full','charging','full']);
  const r2=rig(), b2=await on(r2); b2.update(.5,true); assert.equal(r2.offers.length,0,'first reading is not a transition');
});
test('power saver: slower camera and sleepy energy below 15%, restored when charging', async ()=>{
  const r=rig(), b=await on(r); r.vision.interval=undefined;
  b.update(.16,false); assert.equal(r.vision.interval,undefined); assert.equal(b.saver,false);
  b.update(.14,false); assert.equal(b.saver,true); assert.equal(r.vision.interval,SAVER_MS); assert.ok(r.mood.s.energy<=.2);
  r.mood.tick(); assert.ok(r.mood.s.energy<=.2,'mood tick cannot undo the cap');
  b.update(.16,false); assert.equal(b.saver,true,'hysteresis'); b.update(.14,true);
  assert.equal(b.saver,false); assert.equal(r.vision.interval,undefined); r.mood.tick(); assert.equal(r.mood.s.energy,.7);
  assert.equal('interval' in r.vision,false,'no override before: ours is deleted, so Vision falls back to its 280 ms');
  const r2=rig(), b2=await on(r2); r2.vision.interval=300; b2.update(.10,false); assert.equal(r2.vision.interval,SAVER_MS); b2.update(.10,true); assert.equal(r2.vision.interval,300,'a real previous value is put back');
});
test('a face-only warning does not start the speech cooldown for a more severe line', async ()=>{
  const r=rig(); let next='emote'; r.arbiter.offer=o=>{ r.offers.push(o); return {action:next,reason:next==='emote'?'music':'ok'}; };
  const b=await on(r);
  b.update(.25,false); assert.equal(r.offers[0].key,'battery:hungry'); assert.match(r.offers[0].text,/hungry/,'offered with words, the arbiter chose a face');
  next='speak'; r.clock.t+=5*MIN; b.update(.15,false);
  assert.equal(r.offers[1].key,'battery:low'); assert.match(r.offers[1].text,/plug me in/,'not muted by the earlier emote');
  r.clock.t+=5*MIN; b.update(.05,false); assert.equal(r.offers[2].text,null,'a spoken warning does start the cooldown'); assert.equal(r.offers[2].key,'battery:critical:face');
});
test('asleep: no hungry/low face (those moves need open eyes), only the critical line speaks; lines wait for waking', async ()=>{
  const r=rig(), E={mode:'asleep'}; r.F.env={mode:()=>E.mode}; const b=await on(r);
  b.update(.25,false); b.update(.14,false); assert.equal(r.offers.length,0,'nothing shown or said while asleep');
  assert.equal(b.armed[25],true); assert.equal(b.armed[15],true);
  E.mode='awake'; b.update(.13,false); assert.deepEqual(kinds(r.offers),['low'],'after waking the most severe pending line is said'); assert.equal(b.armed[25],false);
  const r2=rig(), E2={mode:'asleep'}; r2.F.env={mode:()=>E2.mode}; const b2=await on(r2);
  b2.update(.20,false); b2.update(.04,false); assert.deepEqual(kinds(r2.offers),['critical']);
  assert.match(r2.offers[0].text,/running out of energy/); assert.equal(r2.offers[0].move,null,'no face move while asleep'); assert.equal(r2.offers[0].cat,'alert');
});
test('power saver leaves the camera alone while a game needs it (not for a printer watch), and survives a game hand-off', async ()=>{
  const r=rig(), b=await on(r); r.arbiter.context.gameActive=true; r.vision.interval=150;
  b.update(.10,false); assert.equal(b.saver,true); assert.equal(r.vision.interval,150);
  // game ends and puts back its previous interval (280 default): saver takes over
  r.arbiter.context.gameActive=false; r.vision.interval=undefined; r.bus.emit('game:end',{game:'rps'}); assert.equal(r.vision.interval,SAVER_MS);
  // new game: it saves our 600, runs at 150, restores 600 at the end. Charging meanwhile must still end at the normal interval.
  r.arbiter.context.gameActive=true; r.vision.interval=150; r.bus.emit('game:start',{game:'rps'});
  b.update(.11,true); assert.equal(r.vision.interval,150);
  r.arbiter.context.gameActive=false; r.vision.interval=SAVER_MS; r.bus.emit('game:end',{game:'rps'}); assert.equal(r.vision.interval,undefined);
  // a printer watch uses the printer's IP camera, not the phone camera loop: the saver still slows the loop
  const r2=rig(), b2=await on(r2); r2.bus.emit('printer:state',{monitoring:'running'}); b2.update(.10,false); assert.equal(r2.vision.interval,SAVER_MS);
  r2.bus.emit('printer:state',{monitoring:'stopped'}); assert.equal(r2.vision.interval,SAVER_MS);
});
test('settings: thresholds validated and persisted, feature toggle silences everything', async ()=>{
  assert.deepEqual(cleanThresholds(['5','25',15]),[25,15,5]); assert.equal(cleanThresholds([25,25,5]),null); assert.equal(cleanThresholds([80,15,5]),null);
  const r=rig(), b=await on(r);
  assert.equal((await b.setCfg({thresholds:[1,2]})).ok,false);
  assert.equal((await b.setCfg({thresholds:[30,20,10]})).ok,true); b.update(.30,false); assert.deepEqual(kinds(r.offers),['hungry']);
  const again=await on({...r,F:{...r.F}}); assert.deepEqual(again.cfg.thresholds,[30,20,10]);
  b.update(.15,false); assert.equal(b.saver,true);
  const n=r.offers.length; await b.setCfg({enabled:false}); assert.equal(b.saver,false); assert.equal(r.vision.interval,undefined);
  r.clock.t+=WARN_CD+1; b.update(.05,false); assert.equal(r.offers.length,n,'toggle off: no lines');
  await b.setCfg({enabled:true,saver:false}); b.update(.04,false); assert.equal(b.saver,false);
});
test('tool and router hint', async ()=>{
  const r=rig(), b=await on(r), pl=r.regd[0];
  assert.ok(pl.hint.test("how's your battery?")); assert.ok(pl.hint.test('are you charging')); assert.ok(!pl.hint.test('play some music'));
  b.update(.42,false); const s=pl.tools[0].run(); assert.equal(s.ok,true); assert.equal(s.level_pct,42); assert.equal(s.summary,'42%');
});
