import test from 'node:test'; import assert from 'node:assert/strict';
import {freshStore,memStore} from './helpers.js';
for(const [label,mk] of [['IndexedDB',freshStore],['memory fallback',async()=>memStore()]]){
  test(`store (${label}): kv + collections + trim`,async()=>{
    const s=await mk();
    assert.equal(await s.get('x','dflt'),'dflt'); await s.set('x',{a:1}); assert.deepEqual(await s.get('x'),{a:1}); await s.del('x'); assert.equal(await s.get('x'),null);
    const id1=await s.add('memory',{text:'a'}), id2=await s.add('memory',{text:'b'}); assert.ok(id2>id1);
    assert.equal((await s.all('memory')).length,2); assert.equal(await s.count('memory'),2);
    const rec=await s.getOne('memory',id1); rec.text='z'; await s.put('memory',rec); assert.equal((await s.getOne('memory',id1)).text,'z');
    await s.remove('memory',id1); assert.equal(await s.getOne('memory',id1),null);
    for(let i=0;i<10;i++) await s.add('convo',{i}); await s.trim('convo',4); const left=await s.all('convo'); assert.equal(left.length,4); assert.deepEqual(left.map(r=>r.i).sort((a,b)=>a-b),[6,7,8,9]);
    await s.clear('convo'); assert.equal(await s.count('convo'),0);
    await assert.rejects(()=>s.put('memory',{text:'no id'}));
  });
}
test('store: data persists across reopen (IndexedDB)',async()=>{
  const {Store}=await import('../js/core/store.js'); const name='persist'+Math.random(); const a=await new Store().open(name); await a.add('notes',{title:'keep'}); a.db.close();
  const b=await new Store().open(name); assert.equal((await b.all('notes'))[0].title,'keep'); assert.equal(b.persistent,true);
});
