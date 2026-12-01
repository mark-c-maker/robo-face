import test from 'node:test'; import assert from 'node:assert/strict';
import {rig5} from './rig5.js'; import {startMockHA,TOKEN} from './mockha.js';
import {createHomeAssistant,resolveTarget,parseColor,parseKelvin,check} from '../js/plugins/homeassistant.js';
async function setup(){ const ha=await startMockHA(), r=await rig5(); r.pm.register(createHomeAssistant());
  r.pm.secrets.set('homeassistant.token',TOKEN); await r.pm.setConfig('homeassistant',{url:ha.url}); const c=await r.pm.connect('homeassistant'); return {ha,c,...r}; }
const run=(r,n,a)=>r.tools.run(n,a);
test('parsers: colours, kelvin',()=>{
  assert.deepEqual(parseColor('Blue'),[0,60,255]); assert.deepEqual(parseColor('#ff8000'),[255,128,0]); assert.deepEqual(parseColor({r:1,g:2,b:3}),[1,2,3]); assert.equal(parseColor('plaid'),null); assert.equal(parseColor(''),null);
  assert.equal(parseKelvin('warm'),2200); assert.equal(parseKelvin('3000k'),3000); assert.equal(parseKelvin(100),1500); assert.equal(parseKelvin('banana'),null);
});
test('resolveTarget: rooms, names, aliases, all, default room, ambiguity, unknown',()=>{
  const E=(id,name,room,alias=[])=>({id,name,room,alias,state:'off',modes:[]});
  const es=[E('a','Bedroom Ceiling','Bedroom'),E('b','Bedroom Lamp','Bedroom'),E('c','Desk Lights','Office',['my desk']),E('d','Hall Plain','Hall')];
  assert.deepEqual(resolveTarget(es,'bedroom lights').ents.map(e=>e.id),['a','b']);
  assert.deepEqual(resolveTarget(es,'the bedroom').ents.map(e=>e.id),['a','b']);
  assert.deepEqual(resolveTarget(es,'my desk').ents.map(e=>e.id),['c']);
  assert.deepEqual(resolveTarget(es,'desk lights').ents.map(e=>e.id),['c']);
  assert.deepEqual(resolveTarget(es,'bedroom lamp').ents.map(e=>e.id),['b']);
  assert.equal(resolveTarget(es,'all').ents.length,4); assert.equal(resolveTarget(es,'everything').ents.length,4);
  assert.deepEqual(resolveTarget(es,'','Office').ents.map(e=>e.id),['c']); assert.equal(resolveTarget(es,'').ents.length,4,'few devices, no default → all');
  const many=Array.from({length:10},(_,i)=>E('x'+i,'L'+i,i<5?'A':'B')); const q=resolveTarget(many,''); assert.equal(q.ok,false); assert.deepEqual(q.rooms,['A','B']);
  const u=resolveTarget(es,'garage'); assert.equal(u.ok,false); assert.ok(u.known.includes('Hall Plain')); assert.equal(resolveTarget([],'x').ok,false);
});
test('check(): expectations vs state',()=>{
  const on=(b,rgb)=>({state:'on',attributes:{brightness:b,rgb_color:rgb}});
  assert.equal(check(on(255),{on:true}),null); assert.equal(check({state:'off',attributes:{}},{on:false}),null); assert.match(check(on(255),{on:false}),/still on/);
  assert.equal(check(on(102),{on:true,pct:40}),null); assert.match(check(on(255),{on:true,pct:40}),/brightness is 100%/);
  assert.match(check({state:'unavailable',attributes:{}},{on:true}),/unavailable/); assert.equal(check(on(255,[0,60,255]),{on:true,rgb:[0,60,255]}),null); assert.match(check(on(255,[255,0,0]),{on:true,rgb:[0,60,255]}),/colour/); assert.match(check(null,{on:true}),/no state/);
});
test('connect: discovers devices + rooms from HA; bad token and unreachable URL give clear errors; mixed content explained',async()=>{
  const {ha,c,pm}=await setup(); assert.equal(c.ok,true); assert.match(c.detail,/5 lights/); assert.equal(pm.status('homeassistant').state,'connected');
  const api=pm.get('homeassistant').api, d=await api.devices(); assert.equal(d.devices.find(x=>x.id==='light.desk').room,'Office'); assert.ok(!d.devices.some(x=>x.id.startsWith('lock.')||x.id.startsWith('cover.')),'locks/covers are never even listed');
  assert.equal(d.devices.find(x=>x.id==='switch.xmas').enabled,false,'switches are off until you enable them'); assert.equal(d.devices.find(x=>x.id==='light.desk').enabled,true);
  pm.secrets.set('homeassistant.token','wrong'); const bad=await pm.connect('homeassistant'); assert.equal(bad.ok,false); assert.match(bad.error,/rejected the token/);
  pm.secrets.set('homeassistant.token',TOKEN); await pm.setConfig('homeassistant',{url:'http://127.0.0.1:1'}); let dead=await pm.connect('homeassistant'); assert.equal(dead.ok,false); assert.equal(pm.secrets.has('homeassistant.token'),false,'token bound to the old host is erased, not sent to the new one');
  pm.secrets.set('homeassistant.token',TOKEN); dead=await pm.connect('homeassistant'); assert.equal(dead.ok,false); assert.match(dead.error,/Couldn't reach/,'a token pasted for the new host is bound to it');
  await pm.setConfig('homeassistant',{url:'ftp://x'}); assert.equal((await pm.connect('homeassistant')).ok,false);
  await ha.stop();
});
test('lights: on/off by room, state verified, glow + power reported, ok only when HA really changed',async()=>{
  const r=await setup(); const {ha}=r;
  const on=await run(r,'lights_control',{target:'bedroom lights',action:'on'}); assert.equal(on.ok,true,JSON.stringify(on)); assert.equal(on.applied.length,2); assert.equal(on.power,'on'); assert.deepEqual(ha.S.get('light.bedroom_lamp').state,'on');
  const off=await run(r,'lights_control',{target:'bedroom',action:'off'}); assert.equal(off.ok,true); assert.equal(ha.S.get('light.bedroom_ceiling').state,'off'); assert.equal(off.glow,null);
  assert.ok((await r.actionlog.recent()).some(e=>e.tool==='lights_control'&&e.status==='ok')); await ha.stop();
});
test('lights: brightness, colour, warmth, presets, relative; unsupported features are skipped honestly',async()=>{
  const r=await setup(); const {ha}=r;
  let x=await run(r,'lights_control',{target:'desk',brightness_pct:40}); assert.equal(x.ok,true); assert.equal(ha.S.get('light.desk').attributes.brightness,102); assert.equal(x.applied[0].brightness_pct,40);
  x=await run(r,'lights_control',{target:'desk',color:'blue'}); assert.equal(x.ok,true); assert.deepEqual(ha.S.get('light.desk').attributes.rgb_color,[0,60,255]); assert.deepEqual(x.glow,[0,60,255]);
  assert.deepEqual(ha.calls.at(-1).data.rgb_color,[0,60,255]);
  x=await run(r,'lights_control',{target:'bedroom lamp',color:'red'}); assert.equal(x.ok,false); assert.match(x.error,/None of those lights/); assert.equal(x.skipped[0].why,'does not support colour');
  x=await run(r,'lights_control',{target:'bedroom',color:'red'}); assert.equal(x.ok,true); assert.equal(x.skipped.length,1,'ceiling takes colour, lamp is skipped but reported'); assert.equal(x.applied.length,1);
  x=await run(r,'lights_control',{target:'bedroom ceiling',preset:'cozy'}); assert.equal(x.ok,true); assert.equal(ha.calls.at(-1).data.color_temp_kelvin,2200); assert.equal(ha.calls.at(-1).data.brightness_pct,35);
  x=await run(r,'lights_control',{target:'desk',change:'dimmer'}); assert.equal(x.ok,true); assert.equal(ha.calls.at(-1).data.brightness_step_pct,-20);
  x=await run(r,'lights_control',{target:'desk',brightness_pct:0}); assert.equal(x.ok,true); assert.equal(ha.S.get('light.desk').state,'off','0% means off');
  assert.equal((await run(r,'lights_control',{target:'desk',color:'plaid'})).ok,false); assert.equal((await run(r,'lights_control',{target:'desk',brightness_pct:'40'})).ok,false,'schema validation rejects a string');
  assert.equal((await run(r,'lights_control',{target:'desk',brightness_pct:900,action:'on'})).applied[0].brightness_pct,100,'clamped to 100'); await ha.stop();
});
test('lights: a light that accepts the command but never changes is reported as FAILED (no false success)',async()=>{
  const r=await setup(); const x=await run(r,'lights_control',{target:'stuck light',action:'on'});
  assert.equal(x.ok,false); assert.match(x.error,/did not reach the requested state.*Stuck Light/); assert.equal(x.failed[0].problem,'did not turn on'); await r.ha.stop();
});
test('lights: HA down or rejecting returns the real error; unknown target lists what exists; missing setup says so',async()=>{
  const r=await setup(); r.ha.srv.failServices=true; let x=await run(r,'lights_control',{target:'desk',action:'on'}); assert.equal(x.ok,false); assert.match(x.error,/HTTP 500/); r.ha.srv.failServices=false;
  x=await run(r,'lights_control',{target:'garage',action:'on'}); assert.equal(x.ok,false); assert.ok(x.known.includes('Desk Lights'));
  const bare=await rig5(); bare.pm.register(createHomeAssistant()); await bare.pm.setPerm('homeassistant','lights.control',true); bare.pm.cfg.homeassistant.enabled=true; x=await bare.tools.run('lights_control',{action:'on'}); assert.equal(x.ok,false); assert.equal(x.needs,'connect');
  await r.ha.stop();
});
test('status: what lights are on',async()=>{
  const r=await setup(); const x=await run(r,'lights_status',{only_on:true}); assert.equal(x.ok,true); assert.deepEqual(x.lights.map(l=>l.name).sort(),['Bedroom Ceiling','Desk Lights']); assert.equal(x.on,2);
  const room=await run(r,'lights_status',{target:'office'}); assert.equal(room.lights.length,1); await r.ha.stop();
});
test('switches (Christmas lights): disabled until enabled in Services; then work and verify',async()=>{
  const r=await setup(); let x=await run(r,'device_power',{target:'christmas',action:'on'}); assert.equal(x.ok,false); assert.match(x.error,/No devices are enabled|No enabled device/);
  await r.pm.get('homeassistant').api.setDevice('switch.xmas',{enabled:true,alias:'xmas lights, tree'}); x=await run(r,'device_power',{target:'xmas lights',action:'on'}); assert.equal(x.ok,true,JSON.stringify(x)); assert.equal(r.ha.S.get('switch.xmas').state,'on');
  x=await run(r,'device_power',{target:'tree',action:'off'}); assert.equal(x.ok,true); assert.equal(r.ha.S.get('switch.xmas').state,'off'); await r.ha.stop();
});
test('SAFETY: locks, garage covers and anything outside the allowed domains can never be controlled',async()=>{
  const r=await setup(); for(const t of ['front door','garage door','lock','unlock the front door']){ const a=await run(r,'device_power',{target:t,action:'on'}); assert.equal(a.ok,false,t); const b=await run(r,'lights_control',{target:t,action:'on'}); assert.equal(b.ok,false,t); }
  assert.ok(!r.ha.calls.some(c=>['lock','cover','alarm_control_panel'].includes(c.dom)),'no such service call ever reached HA');
  const {HAClient}=await import('../js/plugins/homeassistant.js'); const cl=new HAClient({url:r.ha.url,token:TOKEN}); assert.match((await cl.service('lock','unlock',{entity_id:'lock.front_door'})).error,/not allowed/); assert.equal(r.ha.calls.length,0);
  await r.ha.stop();
});
test('scenes need enabling; script runs only after approval AND a yes; all_off lists devices and respects denial',async()=>{
  const r=await setup(); let x=await run(r,'home_scene',{name:'cozy'}); assert.equal(x.ok,false);
  await r.pm.get('homeassistant').api.setDevice('scene.cozy',{enabled:true}); x=await run(r,'home_scene',{name:'cozy'}); assert.equal(x.ok,true); assert.equal(x.verified,true); assert.deepEqual(r.ha.calls.at(-1).data.entity_id,'scene.cozy');
  assert.equal((await run(r,'home_script',{name:'goodnight'})).ok,false,'script not approved'); assert.ok(!r.ha.calls.some(c=>c.dom==='script'));
  await r.pm.setPerm('homeassistant','scripts.run',true); await r.pm.get('homeassistant').api.setDevice('script.goodnight',{enabled:true});
  r.tools.confirmFn=async()=>false; x=await run(r,'home_script',{name:'goodnight'}); assert.equal(x.denied,true); assert.ok(!r.ha.calls.some(c=>c.dom==='script'),'denied means never sent');
  r.tools.confirmFn=async q=>{ r.asked.push(q); return true; }; x=await run(r,'home_script',{name:'goodnight'}); assert.equal(x.ok,true); assert.equal(x.verified,false); assert.match(x.note,/not confirmed/);
  r.asked.length=0; x=await run(r,'home_all_off',{}); assert.equal(x.ok,true); assert.match(r.asked[0],/Turn off 2 device/); assert.match(r.asked[0],/• Desk Lights/); assert.ok(x.turned_off.includes('Bedroom Ceiling')); assert.equal(r.ha.S.get('light.desk').state,'off');
  x=await run(r,'home_all_off',{}); assert.equal(x.summary,'Nothing was on'); assert.equal(r.asked.length,1,'nothing on → no confirmation prompt');
  await r.ha.stop();
});
test('manager gates: disabled plugin, missing permission, and disconnect wipes the token',async()=>{
  const r=await setup(); await r.pm.setPerm('homeassistant','lights.control',false); const x=await run(r,'lights_control',{target:'desk',action:'on'}); assert.equal(x.needs,'permission'); assert.match(x.error,/permission/); assert.ok(!r.ha.calls.length);
  await r.pm.setPerm('homeassistant','lights.control',true); assert.equal((await run(r,'lights_control',{target:'desk',action:'on'})).ok,true);
  await r.pm.disconnect('homeassistant'); assert.equal(r.pm.secrets.has('homeassistant.token'),false); assert.equal(r.pm.status('homeassistant').state,'disconnected');
  const y=await run(r,'lights_control',{target:'desk',action:'off'}); assert.equal(y.needs,'enable'); await r.ha.stop();
});
