import test from 'node:test'; import assert from 'node:assert/strict';
import {freshStore} from './helpers.js'; import {Tasks,Notes,parseWhen} from '../js/skills/tasks.js'; import {bus} from '../js/core/bus.js';
const NOW=new Date(2026,10,28,10,0,0).getTime();
test('parseWhen: relative, local ISO, past, garbage, bounds',()=>{
  assert.equal(parseWhen({in_seconds:90},NOW).due,NOW+90000);
  assert.equal(parseWhen({at:'2026-11-29T09:30'},NOW).due,new Date(2026,10,29,9,30).getTime());
  assert.equal(parseWhen({at:'2026-11-29 09:30:15'},NOW).ok,true);
  assert.match(parseWhen({at:'2026-11-27T09:30'},NOW).error,/passed/); assert.equal(parseWhen({at:'tomorrow-ish'},NOW).ok,false);
  assert.equal(parseWhen({in_seconds:0},NOW).ok,false); assert.equal(parseWhen({in_seconds:1e9},NOW).ok,false); assert.equal(parseWhen({},NOW).ok,false);
  assert.equal(parseWhen({at:'2030-01-01T00:00'},NOW).ok,false); // > 1 year
});
test('reminders: fire once at the right time, then never again',async()=>{
  let t=NOW; const s=await freshStore(), tk=new Tasks(s,()=>t), fired=[]; const off=bus.on('reminder:due',r=>fired.push(r));
  await tk.start(); const r=await tk.addReminder('stretch',{in_seconds:60}); assert.ok(r.ok&&r.due_local);
  t=NOW+59000; await tk.tick(); assert.equal(fired.length,0); t=NOW+61000; await tk.tick(); assert.equal(fired.length,1); assert.equal(fired[0].text,'stretch'); assert.equal(fired[0].missed,false);
  await tk.tick(); assert.equal(fired.length,1); assert.equal((await tk.reminders())[0].fired,true); tk.stop(); off();
});
test('reminders: survive a restart; overdue ones are flagged missed',async()=>{
  let t=NOW; const s=await freshStore(); const a=new Tasks(s,()=>t); await a.start(); await a.addReminder('late one',{in_seconds:60}); await a.addReminder('soon one',{in_seconds:600}); a.stop();
  t=NOW+400000; const fired=[]; const off=bus.on('reminder:due',r=>fired.push(r)); const b=new Tasks(s,()=>t); await b.start();
  assert.deepEqual(fired.map(f=>[f.text,f.missed]),[['late one',true]]); t=NOW+700000; await b.tick(); assert.equal(fired.length,2); assert.equal(fired[1].missed,false); b.stop(); off();
});
test('reminders: cancel works; cancelled never fires; empty text rejected',async()=>{
  let t=NOW; const s=await freshStore(), tk=new Tasks(s,()=>t), fired=[]; const off=bus.on('reminder:due',r=>fired.push(r)); await tk.start();
  const r=await tk.addReminder('nope',{in_seconds:5}); assert.ok((await tk.cancelReminder(r.id)).ok); t=NOW+9000; await tk.tick(); assert.equal(fired.length,0);
  assert.equal((await tk.addReminder('  ',{in_seconds:5})).ok,false); assert.equal((await tk.cancelReminder(12345)).ok,false); tk.stop(); off();
});
test('todos + notes CRUD',async()=>{
  const s=await freshStore(), tk=new Tasks(s), n=new Notes(s);
  const a=await tk.addTodo('buy milk'); await tk.addTodo('call mom'); assert.equal((await tk.todos()).length,2); assert.ok((await tk.setDone(a.id)).ok); assert.equal((await tk.todos())[0].done,true);
  assert.equal((await tk.removeTodo(a.id)).removed,'buy milk'); assert.equal((await tk.setDone(999)).ok,false); assert.equal((await tk.addTodo('')).ok,false);
  const note=await n.add({title:'Ideas',text:'robot should wave at the cat',tags:['robot']}); assert.ok(note.ok); await n.add({text:'groceries: eggs'});
  assert.equal((await n.search('robot cat'))[0].title,'Ideas'); assert.equal((await n.search('')).length,2); assert.ok((await n.remove(note.id)).ok); assert.equal((await n.add({text:' '})).ok,false);
});
