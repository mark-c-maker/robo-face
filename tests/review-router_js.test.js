import test from 'node:test'; import assert from 'node:assert/strict';
import {mockFetch,reply,call} from './helpers.js'; import {rig5} from './rig5.js';
import {Brain} from '../js/brain/ai.js'; import {Memory} from '../js/memory/memory.js'; import {Convo} from '../js/memory/convo.js'; import {wireBrain} from '../js/plugins/router.js';
// Groq-like: a call to a tool missing from body.tools is rejected with 400 tool_use_failed (as the real API does).
const strict=script=>(body,n)=>{
  const next=typeof script==='function'?script(body,n):script.shift(); const names=new Set((body.tools||[]).map(t=>t.function.name));
  const bad=(next?.json?.choices?.[0]?.message?.tool_calls||[]).find(c=>!names.has(c.function.name));
  return bad?{status:400,text:JSON.stringify({error:{code:'tool_use_failed',message:`attempted to call tool '${bad.function.name}' which was not in request.tools`}})}:next;
};
const names=body=>(body.tools||[]).map(t=>t.function.name);
async function brainRig(){
  const r=await rig5(); const obj=p=>({type:'object',properties:p}); const ran=[];
  for(const n of ['remember','recall','set_reminder','list_reminders']) r.tools.register({name:n,description:n,parameters:obj({}),run:async()=>({ok:true})});
  r.tools.register({name:'cancel_reminder',description:'cancel a reminder',parameters:obj({id:{type:'string'}}),run:async a=>{ ran.push(a); return {ok:true}; }});
  const brain=new Brain({tools:r.tools,memory:new Memory(r.store),convo:new Convo(r.store),mood:null,key:()=>'k',model:()=>''}); wireBrain(brain,r.tools,r.router);
  return {...r,brain,ran};
}
test('a hidden v4 tool the model calls anyway is retried with the full list (not dropped to no-tools), and the action really runs',async()=>{
  const r=await brainRig();
  const seq=body=>names(body).includes('cancel_reminder')?(body.messages.at(-1).role==='tool'?reply("[happy] I've cancelled it."):reply(null,[call('cancel_reminder',{id:'dentist'})])):reply(null,[call('cancel_reminder',{id:'dentist'})]);
  const c2=mockFetch(strict(seq));
  const out=await r.brain.ask('cancel my dentist thing at noon',{});
  assert.equal(out,"[happy] I've cancelled it."); assert.deepEqual(r.ran,[{id:'dentist'}],'cancel_reminder really ran');
  assert.ok(!names(c2[0].body).includes('cancel_reminder'),'first request was routed (reminders hidden)');
  const wide=c2.findIndex(c=>names(c.body).includes('cancel_reminder')); assert.ok(wide>0,'a later request carries the full list');
  assert.equal(names(c2[wide].body).length,r.tools.names().length,'widened = every tool (v4 behaviour)');
  assert.ok(c2.every(c=>c.body.tools?.length),'no request was sent without tools (turn never degraded)');
  assert.ok(names(c2.at(-1).body).includes('cancel_reminder'),'the round after the tool result stays widened');
  assert.ok(c2.length<=wide+2,'widened once, no extra failures afterwards: '+c2.length);
});
test('a routed turn that needs no hidden tool is unchanged: one request, routed list only',async()=>{
  const r=await brainRig(); const calls=mockFetch(strict([reply('[happy] hi')]));
  assert.equal(await r.brain.ask('hello there',{}),'[happy] hi'); assert.equal(calls.length,1); assert.deepEqual(names(calls[0].body).sort(),['recall','remember','request_tools']);
});
test('if the full list also fails, Brain still degrades exactly as before (and the honesty guard still answers truthfully)',async()=>{
  const r=await brainRig();
  const calls=mockFetch(body=>body.tools?.length?{status:400,text:'{"error":{"code":"tool_use_failed"}}'}:(body.messages.at(-1).content.startsWith('[system check]')?reply("[sad] Sorry, I couldn't do that right now."):reply("[happy] I've cancelled it.")));
  const out=await r.brain.ask('cancel my dentist thing at noon',{}); assert.match(out,/couldn't/);
  const withTools=calls.filter(c=>c.body.tools?.length); assert.ok(withTools.some(c=>names(c.body).length===r.tools.names().length),'full list was tried before degrading');
  assert.ok(calls.some(c=>!c.body.tools),'then degraded to no tools');
});
test('a non-routed (full list) ToolFail is not retried by the router: v4 path untouched',async()=>{
  const r=await brainRig(); r.brain._specs=undefined;   // as if routing were off; _chat wrapper must not double the requests
  const calls=mockFetch(body=>body.tools?.length?{status:400,text:'{"error":{"code":"tool_use_failed"}}'}:reply('[happy] hi'));
  assert.equal(await r.brain.ask('hello',{}),'[happy] hi'); assert.equal(calls.filter(c=>c.body.tools?.length).length,6,'6 failed tries (3 models x 2), not 12');
});
