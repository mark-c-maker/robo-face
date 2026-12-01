import test from 'node:test'; import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Store} from '../js/core/store.js';

const V4=['memory','todos','reminders','notes','files','convo','actions'];
const rawOpen=(name,ver,up)=>new Promise((res,rej)=>{ const r=ver==null?indexedDB.open(name):indexedDB.open(name,ver); if(up) r.onupgradeneeded=()=>up(r.result); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
const getAll=(d,c)=>new Promise((res,rej)=>{ const r=d.transaction(c,'readonly').objectStore(c).getAll(); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
const uid=p=>p+Math.random().toString(36).slice(2);

test('defect 1: v5 leaves the v4 database at version 1, so a rolled-back v4 build (open(name,1)) still reads everything',async()=>{
  const name=uid('rb');
  const s=await new Store().open(name); assert.equal(s.persistent,true); assert.equal(s.db.version,1);
  assert.deepEqual([...s.db.objectStoreNames].sort(),['kv',...V4].sort(),'v4 schema only');
  await s.add('memory',{text:'keep me'}); await s.set('persona',{x:1});
  const oid=await s.add('objects',{name:'mug'}); await s.add('alerts',{src:'printer',ts:1});
  s.db.close(); s.db5.close();
  // what v4's store.js does: open at version 1; must not be a VersionError
  const v4=await rawOpen(name,1); assert.equal((await getAll(v4,'memory'))[0].text,'keep me'); v4.close();
  // and v5 sees its extra collections again after reopen
  const b=await new Store().open(name); assert.equal((await b.getOne('objects',oid)).name,'mug'); assert.equal(await b.count('alerts'),1); assert.deepEqual(await b.get('persona'),{x:1});
  b.db.close(); b.db5.close();
});

test('defect 1: a database a v5 beta already left at version 2 still opens (no VersionError) and its objects/alerts move over once, ids kept',async()=>{
  const name=uid('beta');
  const d=await rawOpen(name,2,db=>{ db.createObjectStore('kv'); for(const c of [...V4,'objects','alerts']) db.createObjectStore(c,{keyPath:'id',autoIncrement:true}); });
  await new Promise((res,rej)=>{ const t=d.transaction(['memory','objects','alerts'],'readwrite'); t.objectStore('memory').add({text:'m'}); t.objectStore('objects').put({id:7,name:'keys'}); t.objectStore('alerts').add({src:'printer'}); t.oncomplete=res; t.onerror=()=>rej(t.error); });
  d.close();
  const s=await new Store().open(name); assert.equal(s.persistent,true); assert.equal(s.db.version,2,'not downgraded, just opened');
  assert.equal((await s.all('memory'))[0].text,'m'); assert.equal((await s.getOne('objects',7)).name,'keys'); assert.equal(await s.count('alerts'),1);
  const next=await s.add('objects',{name:'new'}); assert.ok(next>7,'key generator continues after migrated ids');
  s.db.close(); s.db5.close();
  const again=await new Store().open(name); assert.equal(await again.count('objects'),2,'migration runs once, no duplicates'); again.db.close(); again.db5.close();
});

test('defect 2: blocked open waits for the other tab instead of falling back to memory',async()=>{
  const name=uid('blk');
  const other=await rawOpen(name,1,db=>db.createObjectStore('kv')); // like a v4 tab: no onversionchange, never closes by itself
  const s=new Store(); const p=s.idb(name,2,V4);
  await new Promise(r=>setTimeout(r,30)); assert.equal(s.blocked,true,'flagged as waiting');
  other.close();
  const {d}=await p; assert.equal(d.version,2); assert.equal(s.blocked,false); d.close();
});

test('defect 2: a blocked open gives up only after blockedWait, and the late connection is closed so it does not block anyone',async()=>{
  const name=uid('blk2');
  const other=await rawOpen(name,1,db=>db.createObjectStore('kv'));
  const s=new Store(); s.blockedWait=40;
  await assert.rejects(()=>s.idb(name,2,V4),/blocked/);
  other.close(); await new Promise(r=>setTimeout(r,30));
  const later=await Promise.race([rawOpen(name,3),new Promise((_,rej)=>setTimeout(()=>rej(new Error('still blocked by the abandoned connection')),500))]);
  assert.equal(later.version,3); later.close();
});

test('defect 2: a Store connection gives way to another tab upgrading, then keeps working from memory',async()=>{
  const name=uid('vc');
  const s=await new Store().open(name); await s.add('notes',{title:'a'});
  const up=await Promise.race([rawOpen(name,5),new Promise((_,rej)=>setTimeout(()=>rej(new Error('blocked by Store connection')),500))]);
  assert.equal(up.version,5); up.close();
  assert.equal(s.persistent,false); assert.equal(s.db,null);
  await s.add('notes',{title:'b'}); assert.equal(await s.count('notes'),1); await s.set('k',1); assert.equal(await s.get('k'),1);
  assert.ok(await s.add('objects',{n:1}),'extra collections still on their own database'); s.db5.close();
});

test('memory fallback still covers every collection including objects/alerts',async()=>{
  const m=new Store().fallback(); for(const c of [...V4,'objects','alerts']) assert.ok(await m.add(c,{a:1}),c);
});
