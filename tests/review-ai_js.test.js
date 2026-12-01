import test from 'node:test'; import assert from 'node:assert/strict';
import {mockFetch,reply,call} from './helpers.js'; import {rig} from './rig.js'; import {CLAIM,READ_ONLY} from '../js/brain/ai.js';
const lastUser=body=>body.messages.at(-1);
const P0={type:'object',properties:{}};
async function lightsRig({controlOk=true}={}){
  const r=await rig();
  r.tools.register({name:'lights_status',description:'status',parameters:P0,run:async()=>({ok:true,lights:[{name:'desk',state:'on'}]})});
  r.tools.register({name:'lights_control',description:'control',parameters:P0,run:async()=>controlOk?{ok:true}:{ok:false,error:'did not reach the requested state'}});
  r.tools.register({name:'music_now',description:'now',parameters:P0,run:async()=>({ok:true,track:'Bohemian Rhapsody'})});
  return r;
}
const CORR="[sad] Actually I haven't done that yet. Want me to?";
test('CLAIM covers v5 success verbs and state claims (music, focus, objects, printer)',()=>{
  for(const s of ["I've paused the music","I've played your Liked Songs","Now playing X on Kitchen","I've moved the music to the kitchen","I've started a 25 minute focus session","I've learned your blue mug","The lights are now off",
    "I've skipped to the next track.","I just started watching your printer.","I've paused the print.","I've stopped listening.","Done! The lights are off.","Now playing Bohemian Rhapsody on Kitchen speaker!","I've turned on the lights"]) assert.ok(CLAIM.test(s),s);
  for(const s of ['Want me to pause it?','I can play something if you like','Is the printer on?','The lights are on a switch','Sounds good!','I can turn on the lights if you want','Should I archive these?','Noted!']) assert.ok(!CLAIM.test(s),s);
});
test('READ_ONLY classifies status/list/search tools as reads and actions as writes',()=>{
  for(const n of ['lights_status','device_status','music_now','music_devices','printer_status','sports_scores','recall','list_reminders','email_search','email_read','calendar_events','object_where']) assert.ok(READ_ONLY.test(n),n);
  for(const n of ['lights_control','music_control','music_play','set_reminder','remember','email_send_draft','object_learn','printer_monitor','water_count']) assert.ok(!READ_ONLY.test(n),n);
});
test('honesty: a music claim with no tool call is challenged (paused was not covered before)',async()=>{
  const r=await rig(); const calls=mockFetch([reply("[happy] I've paused it!"),reply(CORR)]);
  assert.equal(await r.brain.ask('pause the music',{}),CORR); assert.equal(calls.length,2); assert.match(lastUser(calls[1].body).content,/^\[system check\]/);
});
test('honesty: a successful read-only call does not hide a false action claim',async()=>{
  const r=await lightsRig(); const calls=mockFetch([reply(null,[call('lights_status',{})]),reply("[happy] I've turned off the lights"),reply(CORR)]);
  assert.equal(await r.brain.ask('turn off the lights',{}),CORR); assert.equal(calls.length,3); assert.match(lastUser(calls[2].body).content,/^\[system check\]/);
});
test('honesty: a failed action plus a successful read is still challenged',async()=>{
  const r=await lightsRig({controlOk:false}); const calls=mockFetch([reply(null,[call('lights_control',{},'a'),call('lights_status',{},'b')]),reply("[happy] I've turned off the lights"),reply(CORR)]);
  assert.equal(await r.brain.ask('turn off the lights',{}),CORR); assert.equal(calls.length,3); assert.match(lastUser(calls[2].body).content,/^\[system check\]/);
});
test('honesty: a successful action passes; a plain status answer after a read passes',async()=>{
  const r=await lightsRig(); let calls=mockFetch([reply(null,[call('lights_control',{})]),reply("[happy] I've turned off the lights")]);
  assert.equal(await r.brain.ask('turn off the lights',{}),"[happy] I've turned off the lights"); assert.equal(calls.length,2);
  calls=mockFetch([reply(null,[call('lights_status',{})]),reply('[happy] The lights are on.')]); assert.equal(await r.brain.ask('are the lights on?',{}),'[happy] The lights are on.'); assert.equal(calls.length,2);
  calls=mockFetch([reply(null,[call('music_now',{})]),reply('[happy] Now playing Bohemian Rhapsody!')]); assert.equal(await r.brain.ask("what's playing?",{}),'[happy] Now playing Bohemian Rhapsody!'); assert.equal(calls.length,2);
});
test('honesty: degraded (no-tools) mode still challenges an action claim with a no-tools check',async()=>{
  const r=await rig(); const calls=mockFetch(b=>b.tools?{status:400,text:'{"error":{"code":"tool_use_failed"}}'}:(b.messages.at(-1).content.startsWith('[system check]')?reply("[sad] I couldn't do that right now."):reply("[happy] I've turned off the lights!")));
  const out=await r.brain.ask('turn off the lights',{}); assert.equal(out,"[sad] I couldn't do that right now.");
  const last=calls.at(-1).body; assert.equal(last.tools,undefined); assert.match(lastUser(last).content,/Tools are unavailable/); assert.equal(r.brain.hist.at(-1).content,out);
});
test('honesty: the check round does not exhaust the round budget when the claim arrives on the last round',async()=>{
  const r=await lightsRig(); const calls=mockFetch([0,1,2,3].map(i=>reply(null,[call('lights_status',{},'s'+i)])).concat([reply("[happy] I've turned off the lights"),reply(CORR)]));
  assert.equal(await r.brain.ask('turn off the lights',{}),CORR); assert.equal(calls.length,6);
});
