import test from 'node:test'; import assert from 'node:assert/strict';
import {freshStore} from './helpers.js'; import {Memory,verifyQuote,MAX_LEN} from '../js/memory/memory.js';
test('verifyQuote: accepts real quotes, rejects invented ones',()=>{
  const said=["my favorite music is lo-fi hip hop","I'm building a robot with my mindstorms kit"];
  assert.ok(verifyQuote('my favorite music is lo-fi hip hop',said));
  assert.ok(verifyQuote('favorite music lo-fi hip hop',said));          // token overlap
  assert.ok(!verifyQuote('I love jazz and saxophones',said));            // invented
  assert.ok(!verifyQuote('robot',said));                                  // too short
  assert.ok(!verifyQuote('',said));
});
test('memory: add, dedupe, update, remove, limits',async()=>{
  const m=new Memory(await freshStore());
  const a=await m.add({text:'Likes lo-fi music',cat:'preference'}); assert.ok(a.ok&&a.id);
  const dup=await m.add({text:'likes  LO-FI music!',cat:'preference'}); assert.ok(dup.dup); assert.equal((await m.all()).length,1);
  assert.equal((await m.add({text:'  '})).ok,false); assert.equal((await m.add({text:'x'.repeat(MAX_LEN+1)})).ok,false);
  assert.ok((await m.update(a.id,{text:'Likes jazz'})).ok); assert.equal((await m.all())[0].text,'Likes jazz');
  assert.equal((await m.update(999,{text:'x'})).ok,false);
  assert.ok((await m.remove(a.id)).ok); assert.equal((await m.all()).length,0); assert.equal((await m.remove(a.id)).ok,false);
});
test('memory: search ranks relevant items; forPrompt includes profile + matches',async()=>{
  const m=new Memory(await freshStore());
  await m.add({text:'Name is Mark',cat:'profile'}); await m.add({text:'Favorite music is lo-fi',cat:'preference'}); await m.add({text:'Working on the dragster car project',cat:'project'}); await m.add({text:'Dislikes cilantro',cat:'preference'});
  const r=await m.search('what music do I like'); assert.equal(r[0].text,'Favorite music is lo-fi');
  assert.equal((await m.search('zebra quantum')).length,0);
  const p=await m.forPrompt('how is the dragster going'); const texts=p.map(x=>x.text); assert.ok(texts.includes('Working on the dragster car project')); assert.ok(texts.includes('Name is Mark'));
  assert.ok(m.line(p[0]).match(/#\d+ \[\w+\]/));
});
test('memory: clear by category and provenance labels',async()=>{
  const m=new Memory(await freshStore()); await m.add({text:'a thing',cat:'project'}); await m.add({text:'other thing',cat:'preference'}); const g=await m.add({text:'maybe likes tea',source:'inferred'});
  assert.match(m.line((await m.all()).find(x=>x.id===g.id)),/\(guess\)/);
  assert.equal((await m.clear('project')).removed,1); assert.equal((await m.all()).length,2); assert.equal((await m.clear()).removed,2);
});
