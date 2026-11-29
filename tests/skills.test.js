import test from 'node:test'; import assert from 'node:assert/strict';
import {mockFetch,reply} from './helpers.js'; import {rig} from './rig.js';
const NAMES=['remember','recall','forget','clear_memory','add_todo','list_todos','complete_todo','remove_todo','set_reminder','list_reminders','cancel_reminder','save_note','find_notes','delete_note','create_file','list_files','search_files','read_file','delete_file','get_conversation','web_search','set_dnd','set_activity_level'];
test('every advertised tool is registered with a valid OpenAI schema (and no extras)',async()=>{
  const r=await rig(); assert.deepEqual(r.tools.names().sort(),[...NAMES].sort());
  for(const s of r.tools.specs()){ assert.equal(s.type,'function'); assert.match(s.function.name,/^[a-z_]+$/); assert.ok(s.function.description.length>10); assert.equal(s.function.parameters.type,'object'); for(const q of s.function.parameters.required||[]) assert.ok(q in s.function.parameters.properties,s.function.name+'.'+q); }
  assert.ok(JSON.stringify(r.tools.specs()).length<9000,'tool schema stays small for free-tier token limits: '+JSON.stringify(r.tools.specs()).length);
});
test('memory tools: remember needs a real quote; recall/forget work; clear_memory needs approval',async()=>{
  const r=await rig(); r.tools.ctx.userTexts=()=>['my dog is called Biscuit and I love hiking'];
  assert.equal((await r.tools.run('remember',{text:'Dog is called Biscuit',category:'profile',quote:'my dog is called Biscuit'})).ok,true);
  assert.equal((await r.tools.run('remember',{text:'Has a cat',quote:'I have a cat named Tom'})).ok,false);
  assert.equal((await r.tools.run('remember',{text:'Dog is called Biscuit',category:'profile',quote:'my dog is called Biscuit'})).duplicate,true);
  const rec=await r.tools.run('recall',{query:'dog name'}); assert.equal(rec.count,1); const id=rec.items[0].id;
  r.tools.confirmFn=async()=>false; assert.equal((await r.tools.run('clear_memory',{})).denied,true); assert.equal((await r.memory.all()).length,1);
  assert.equal((await r.tools.run('forget',{id})).ok,true); assert.equal((await r.tools.run('forget',{id})).ok,false);
  await r.memory.add({text:'x'}); r.tools.confirmFn=async q=>{ assert.match(q,/ALL memories/); return true; }; assert.equal((await r.tools.run('clear_memory',{})).removed,1);
});
test('task tools: todos, reminders, notes',async()=>{
  const r=await rig(); const a=await r.tools.run('add_todo',{text:'buy milk'}); assert.ok(a.ok); assert.equal((await r.tools.run('list_todos',{})).items[0].text,'buy milk');
  assert.ok((await r.tools.run('complete_todo',{id:a.id})).ok); assert.equal((await r.tools.run('list_todos',{})).items[0].done,true); assert.ok((await r.tools.run('remove_todo',{id:a.id})).ok);
  const rem=await r.tools.run('set_reminder',{text:'stretch',in_seconds:600}); assert.ok(rem.ok&&rem.due_local); assert.equal((await r.tools.run('list_reminders',{})).items.length,1);
  assert.equal((await r.tools.run('set_reminder',{text:'bad',at:'yesterday'})).ok,false); assert.equal((await r.tools.run('set_reminder',{text:'bad'})).ok,false); assert.ok((await r.tools.run('cancel_reminder',{id:rem.id})).ok);
  const n=await r.tools.run('save_note',{title:'Robot',text:'add a wave animation',tags:['robot']}); assert.ok(n.ok); assert.equal((await r.tools.run('find_notes',{query:'wave'})).items[0].title,'Robot'); assert.ok((await r.tools.run('delete_note',{id:n.id})).ok);
});
test('file tools: create (txt/md/csv), list, search, read, delete-with-approval, bad formats',async()=>{
  const r=await rig(); const f=await r.tools.run('create_file',{name:'Shopping List',format:'txt',content:'eggs\nmilk'}); assert.ok(f.ok); assert.equal(f.name,'Shopping-List.txt');
  assert.ok((await r.tools.run('create_file',{name:'items',format:'csv',rows:[['item','qty'],['eggs',12]]})).ok); assert.equal((await r.tools.run('create_file',{name:'x',format:'pdf',content:'y'})).ok,false);
  assert.equal((await r.tools.run('list_files',{})).items.length,2); assert.equal((await r.tools.run('search_files',{query:'milk'})).matches[0].name,'Shopping-List.txt');
  assert.equal((await r.tools.run('read_file',{name:'shopping'})).content,'eggs\nmilk'); assert.equal((await r.tools.run('read_file',{name:'zzz'})).ok,false);
  r.tools.confirmFn=async()=>false; assert.equal((await r.tools.run('delete_file',{id:f.id})).denied,true); assert.equal((await r.files.list()).length,2); r.tools.confirmFn=async()=>true; assert.ok((await r.tools.run('delete_file',{id:f.id})).ok); assert.equal((await r.files.list()).length,1);
});
test('get_conversation: window, last_n, query; summary-file workflow works end to end',async()=>{
  const r=await rig(); await r.convo.add('user','what is the capital of France'); await r.convo.add('assistant','[happy] Paris!'); await r.convo.add('user','and Spain?'); await r.convo.add('assistant','Madrid.');
  const all=await r.tools.run('get_conversation',{}); assert.equal(all.count,4); assert.equal(all.messages[1].text,'Paris!'); assert.equal((await r.tools.run('get_conversation',{last_n:2})).count,2);
  assert.equal((await r.tools.run('get_conversation',{query:'spain'})).count,1); assert.equal((await r.tools.run('get_conversation',{minutes:5})).count,4);
  const tr=await r.convo.transcript(); assert.match(tr,/You: what is the capital of France/); assert.match(tr,/LOOI: Paris!/);
});
test('control tools: DND and activity level change the real policy object',async()=>{
  const r=await rig(); assert.ok((await r.tools.run('set_dnd',{minutes:30})).dnd); assert.equal(r.proactive.dndActive(),true); assert.equal((await r.tools.run('set_dnd',{minutes:0})).dnd,false);
  await r.tools.run('set_activity_level',{level:'chatty'}); assert.equal(r.proactive.cfg.level,'chatty'); assert.equal((await r.tools.run('set_activity_level',{level:'loud'})).ok,false);
});
test('web_search: sends browser_search to Groq; surfaces failures honestly',async()=>{
  const r=await rig(); let c=mockFetch([reply('It is 5°C in Palmyra, per weather.gov.')]); const ok=await r.tools.run('web_search',{query:'weather palmyra pa'});
  assert.ok(ok.ok); assert.match(ok.answer,/5°C/); assert.deepEqual(c[0].body.tools,[{type:'browser_search'}]); assert.equal(c[0].body.tool_choice,'required'); assert.equal(c[0].body.model,'openai/gpt-oss-120b');
  mockFetch([{status:429,text:'{}'}]); const bad=await r.tools.run('web_search',{query:'x'}); assert.equal(bad.ok,false); assert.match(bad.error,/429/);
  mockFetch([{throw:true}]); assert.match((await r.tools.run('web_search',{query:'x'})).error,/network/); mockFetch([reply('')]); assert.equal((await r.tools.run('web_search',{query:'x'})).ok,false);
});
