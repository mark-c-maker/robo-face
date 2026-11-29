import test from 'node:test'; import assert from 'node:assert/strict';
import {mockFetch,reply,call} from './helpers.js'; import {rig,flush} from './rig.js'; import {CLAIM} from '../js/brain/ai.js';
const lastUser=body=>body.messages.at(-1);
test('tool round-trip: remember (verified quote) → tool result fed back → final reply; history keeps only user+assistant',async()=>{
  const r=await rig(); const calls=mockFetch([reply(null,[call('remember',{text:'Likes lo-fi music',category:'preference',quote:'I really like lo-fi music'})]),reply('[happy] Got it.')]);
  const out=await r.brain.ask('I really like lo-fi music, remember that',{camera:'a cup'}); assert.equal(out,'[happy] Got it.');
  assert.equal(calls.length,2); assert.ok(calls[0].body.tools.length>10); assert.equal(calls[0].body.tool_choice,'auto'); assert.equal(calls[0].body.model,'openai/gpt-oss-120b'); assert.equal(calls[0].body.reasoning_effort,'low');
  const m2=calls[1].body.messages, tool=m2.at(-1); assert.equal(tool.role,'tool'); assert.equal(tool.tool_call_id,'c1'); assert.equal(JSON.parse(tool.content).ok,true); assert.equal(m2.at(-2).role,'assistant'); assert.ok(m2.at(-2).tool_calls);
  assert.equal((await r.memory.all()).length,1); assert.equal((await r.memory.all())[0].source,'user');
  assert.deepEqual(r.brain.hist.map(h=>h.role),['user','assistant']); assert.equal(r.brain.hist[0].content,'I really like lo-fi music, remember that');   // context prefix NOT stored
  await flush(); assert.deepEqual((await r.convo.all()).map(e=>e.role),['user','assistant']); assert.ok((await r.actionlog.recent()).some(e=>e.tool==='remember'&&e.status==='ok'));
});
test('context prefix: [now] [mood] [memory] [camera] only on the newest user message',async()=>{
  const r=await rig(); await r.memory.add({text:'Name is Mark',cat:'profile'}); const calls=mockFetch([reply('[happy] Hi.')]);
  await r.brain.ask('hello there',{camera:'sees: laptop'}); const u=lastUser(calls[0].body).content; assert.match(u,/^\[now: .*\]\n\[mood: .*\]\n\[memory\]\n- #\d+ \[profile\] Name is Mark \(user said\)/); assert.match(u,/\[camera: sees: laptop\]\nhello there$/);
  assert.match(calls[0].body.messages[0].content,/You are LOOI/); assert.match(calls[0].body.messages[0].content,/\[laugh\] \[cry\]/);
});
test('anti-invention: a quote the user never said is rejected by the tool, nothing is saved, model is told',async()=>{
  const r=await rig(); const calls=mockFetch([reply(null,[call('remember',{text:'Loves skydiving',quote:'I love skydiving'})]),reply("[sad] I couldn't save that.")]);
  await r.brain.ask('what should I eat for dinner',{}); const res=JSON.parse(calls[1].body.messages.at(-1).content); assert.equal(res.ok,false); assert.match(res.error,/only save things they actually said/); assert.equal((await r.memory.all()).length,0);
  assert.ok((await r.actionlog.recent()).some(e=>e.tool==='remember'&&e.status==='error'));
});
test('honesty guard: claiming an action with no successful tool triggers one correction round',async()=>{
  const r=await rig(); const calls=mockFetch([reply("[happy] Done, I've saved that to your list."),reply("[sad] Actually I haven't yet. Want me to add it?")]);
  const out=await r.brain.ask('add milk to my list',{}); assert.match(out,/Actually I haven't/); assert.equal(calls.length,2); assert.match(lastUser(calls[1].body).content,/^\[system check\]/); assert.equal(r.brain.hist.length,2);
  const c2=mockFetch([reply('[happy] Noted! Sounds fun.')]); await r.brain.ask('I like trains',{}); assert.equal(c2.length,1);                       // casual "noted" is not challenged
  assert.ok(CLAIM.test("I've set a reminder for you")); assert.ok(CLAIM.test('Your reminder has been set')); assert.ok(!CLAIM.test('I can set a reminder if you want')); assert.ok(!CLAIM.test('Noted!'));
  const c3=mockFetch([reply(null,[call('add_todo',{text:'milk'})]),reply("[happy] Added milk to your list.")]); await r.brain.ask('add milk',{}); assert.equal(c3.length,2);   // honest claim after a real tool call passes
});
test('failure replies: tool error / denial are reported truthfully even when the model says nothing',async()=>{
  const r=await rig(); r.tools.confirmFn=async()=>false;
  mockFetch([reply(null,[call('clear_memory',{})]),reply('')]); assert.match(await r.brain.ask('wipe my memory',{}),/won't/);
  mockFetch([reply(null,[call('cancel_reminder',{id:999})]),reply('')]); assert.match(await r.brain.ask('cancel it',{}),/didn't work/);
  mockFetch([reply(null,[call('add_todo',{text:'x'})]),reply('')]); assert.match(await r.brain.ask('todo x',{}),/Done/);
  mockFetch([reply('')]); await assert.rejects(()=>r.brain.ask('hi',{}),/returned nothing/);
});
test('model fallback chain: 429 → next model; 401 stops; all-429 gives a rate-limit message; 5xx retried',async()=>{
  const r=await rig(); let calls=mockFetch([{status:429,text:'{}'},{status:429,text:'{}'},reply('[happy] ok from 20b')]);
  assert.match(await r.brain.ask('hi',{}),/20b/); assert.deepEqual(calls.map(c=>c.body.model),['openai/gpt-oss-120b','openai/gpt-oss-20b','llama-3.3-70b-versatile']);   // limits are per-model, so each 429 moves on
  mockFetch([{status:401,text:'{}'}]); await assert.rejects(()=>r.brain.ask('hi',{}),/rejected the key/);
  mockFetch(()=>({status:429,text:'{}'})); await assert.rejects(()=>r.brain.ask('hi',{}),/rate limit/);
  calls=mockFetch([{status:503,text:'{}'},reply('[happy] recovered')]); assert.match(await r.brain.ask('hi',{}),/recovered/); assert.equal(calls.length,2);
  const before=r.brain.hist.length; mockFetch([{throw:true}]); await assert.rejects(()=>r.brain.ask('hi',{}),/Network error/); assert.equal(r.brain.hist.length,before,'failed turns must not pollute history');
});
test('tool_use_failed on every model degrades gracefully to chat without tools',async()=>{
  const r=await rig(); const calls=mockFetch(b=>b.tools?{status:400,text:'{"error":{"code":"tool_use_failed","failed_generation":"..."}}'}:reply('[happy] Chat only.'));
  assert.match(await r.brain.ask('hello',{}),/Chat only/); assert.equal(calls.at(-1).body.tools,undefined); assert.ok(calls.length>=3);
});
test('requests are serialised; a second user turn never interleaves history',async()=>{
  const r=await rig(); let inflight=0,max=0,n=0; globalThis.fetch=async(u,init)=>{ inflight++; max=Math.max(max,inflight); await new Promise(res=>setTimeout(res,30)); inflight--; n++; return {ok:true,status:200,text:async()=>JSON.stringify(reply('[happy] r'+n).json)}; };
  const [a,b]=await Promise.all([r.brain.ask('first',{}),r.brain.ask('second',{})]); assert.equal(max,1); assert.deepEqual(r.brain.hist.map(h=>h.content),['first','[happy] r1','second','[happy] r2']); assert.ok(a&&b);
});
test('proactive turns: [quiet] is dropped silently; skipped while busy; cancelled when the user speaks',async()=>{
  const r=await rig(); mockFetch([reply('[quiet]')]); assert.equal(await r.brain.ask('[event: x]',{pro:true}),''); assert.equal(r.brain.hist.length,0);
  mockFetch([reply('[happy] Hey, welcome back!')]); assert.match(await r.brain.ask('[event: arrived] long text',{pro:true,label:'[event: arrived]'}),/welcome back/); assert.equal(r.brain.hist[0].content,'[event: arrived]');
  const c=mockFetch([{hang:true}]); const pro=r.brain.ask('[event: y]',{pro:true}); await flush(); assert.equal(await r.brain.ask('dropped',{pro:true}),'');   // busy → skipped
  mockFetch([reply('[happy] user wins')]); const user=r.brain.ask('hello',{}); await assert.rejects(()=>pro,e=>e==='aborted'); assert.match(await user,/user wins/); assert.equal(c[0].signal.aborted,true);
  const c2=mockFetch([reply('[happy] x')]); await r.brain.ask('[event: z]',{pro:true}); assert.equal(c2[0].body.tools,undefined,'proactive turns carry no tools');
});
test('runaway tool loops are cut off; history window is bounded; seed() restores recent exchanges',async()=>{
  const r=await rig(); mockFetch(()=>reply(null,[call('list_todos',{})])); await assert.rejects(()=>r.brain.ask('loop',{}),/tangled/);
  mockFetch(()=>reply('[happy] ok')); for(let i=0;i<8;i++) await r.brain.ask('msg '+i,{}); assert.equal(r.brain.hist.length,10); await flush();
  const b2=(await import('../js/brain/ai.js')).Brain; const again=new b2({tools:r.tools,memory:r.memory,convo:r.convo,mood:r.mood,key:()=>'k',model:()=>''}); await again.seed();
  assert.equal(again.hist.length,10); assert.equal(again.hist[0].role,'user'); assert.equal(again.hist.at(-2).content,'msg 7');
});
