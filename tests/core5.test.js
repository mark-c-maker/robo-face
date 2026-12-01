import test from 'node:test'; import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Store} from '../js/core/store.js'; import {VisionTap,clampBox} from '../js/vision/tap.js'; import {LIB} from '../js/audio/sfx.js'; import {LIB2} from '../js/audio/sfx2.js';
import {Convo} from '../js/memory/convo.js'; import {bus} from '../js/core/bus.js'; import {memStore} from './helpers.js';

test('store keeps the v4 database at version 1 (rollback-safe), keeps every record, and adds objects/alerts in a side database',async()=>{
  const name='upg'+Math.random();
  // build a genuine v1 database the way v4 did (same stores, version 1)
  const v1=await new Promise((res,rej)=>{ const r=indexedDB.open(name,1); r.onupgradeneeded=()=>{ const d=r.result; d.createObjectStore('kv'); for(const c of ['memory','todos','reminders','notes','files','convo','actions']) d.createObjectStore(c,{keyPath:'id',autoIncrement:true}); }; r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
  await new Promise((res,rej)=>{ const t=v1.transaction(['memory','kv'],'readwrite'); t.objectStore('memory').add({text:'Name is Mark',cat:'profile',source:'user',ts:1,upd:1}); t.objectStore('kv').put({s:{energy:.5}},'persona'); t.oncomplete=res; t.onerror=()=>rej(t.error); });
  v1.close();
  const s=await new Store().open(name); assert.equal(s.persistent,true); assert.equal(s.db.version,1); assert.equal(s.db.objectStoreNames.contains('objects'),false); assert.equal(s.db5.name,name+'5');
  const mem=await s.all('memory'); assert.equal(mem.length,1); assert.equal(mem[0].text,'Name is Mark'); assert.deepEqual(await s.get('persona'),{s:{energy:.5}});
  for(const c of ['objects','alerts']){ const id=await s.add(c,{x:1}); assert.ok(id>0); assert.equal((await s.all(c)).length,1); }
  const m2=memStore(); assert.ok(await m2.add('objects',{a:1}));
});
test('convo.add emits convo:add (chat view listens to it)',async()=>{
  const got=[]; const off=bus.on('convo:add',e=>got.push(e)); const c=new Convo(memStore()); await c.add('user','[happy] hello'); off(); assert.equal(got.length,1); assert.equal(got[0].text,'hello'); assert.equal(got[0].role,'user');
});
test('sfx2 sounds are merged into LIB without overriding v4 sounds',()=>{
  for(const k of Object.keys(LIB2)) assert.equal(typeof LIB[k],'function',k); assert.ok(Object.keys(LIB).length>=Object.keys(LIB2).length+35,'v4 has 37 sounds'); assert.equal(LIB.laugh.toString().includes('520'),true,'v4 laugh untouched');
});
test('VisionTap: wraps detectors without changing their results; hands, gesture, handBox, subscribers',()=>{
  const det={detections:[{categories:[{categoryName:'cup',score:.8}],boundingBox:{originX:10,originY:20,width:30,height:40}}]};
  const vision={v:{videoWidth:480,videoHeight:360},od:{detectForVideo:()=>det},gr:{recognizeForVideo:()=>({gestures:[[{categoryName:'Victory',score:.9}]],landmarks:[[{x:.5,y:.5,z:0},{x:.6,y:.7,z:0}]]})}};
  let t=1000; const tap=new VisionTap({now:()=>t}).attach(vision); let seen=0; const off=tap.on(()=>seen++);
  assert.equal(vision.gr.recognizeForVideo(null,1).gestures[0][0].categoryName,'Victory'); assert.equal(vision.od.detectForVideo(vision.v,1),det);
  assert.deepEqual(tap.gesture,{name:'Victory',score:.9}); assert.equal(tap.hands[0].length,2); assert.deepEqual(tap.dets[0],{label:'cup',score:.8,box:{x:10,y:20,w:30,h:40}}); assert.equal(seen,1);
  const hb=tap.handBox(); assert.ok(Math.abs(hb.x-240)<1e-9&&Math.abs(hb.w-48)<1e-9&&Math.abs(hb.h-72)<1e-9);
  tap.attach(vision); vision.od.detectForVideo(vision.v,2); assert.equal(seen,2,'double attach does not double-wrap'); off();
  tap.feedHands({gestures:[[{categoryName:'None',score:.9}]]}); assert.equal(tap.gesture,null);
  assert.deepEqual(clampBox({x:-5,y:350,w:20,h:20},{w:480,h:360}),{x:0,y:350,w:15,h:10}); assert.equal(tap.grab(),null,'no DOM in node → null, never throws');
});
