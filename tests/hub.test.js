import test from 'node:test'; import assert from 'node:assert/strict';
import {sendToHub,setTransport,hubHistory,COMMANDS} from '../js/hub.js'; import {bus} from '../js/core/bus.js';
test('hub: normalises commands, rejects unknown, rate-limits repeats, isolates transport failures, emits events',async()=>{
  const got=[]; setTransport({name:'t',async send(c){ got.push(c); return true; }}); const ev=[]; const off=bus.on('hub:cmd',c=>ev.push(c.name));
  let t=1e6; assert.equal(await sendToHub('spin',t),true); assert.equal(await sendToHub('spin',t+100),false); assert.equal(await sendToHub('spin',t+300),true);
  assert.equal(await sendToHub({name:'turn',angle:30},t+400),true); assert.equal(got.at(-1).angle,30); assert.equal(await sendToHub('explode',t+900),false); assert.equal(await sendToHub('',t+900),false);
  assert.deepEqual(ev,['spin','spin','turn']); assert.ok(hubHistory().length>=3);
  setTransport({name:'bad',async send(){ throw new Error('bt lost'); }}); assert.equal(await sendToHub('nod',t+2000),false);
  for(const c of ['nod','shake','dance','stop','forward','back','left','right','wiggle']) assert.ok(COMMANDS.includes(c)); off();
});
