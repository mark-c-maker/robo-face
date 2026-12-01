import test from 'node:test'; import assert from 'node:assert/strict';
import {SceneTracker,catOf} from '../js/vision/scene.js';
const F={w:480,h:360}, box=(cx,cy,w=.1,h=.12)=>({x:(cx-w/2)*F.w,y:(cy-h/2)*F.h,w:w*F.w,h:h*F.h});
const det=(label,cx,cy,o={})=>({label,score:o.score??.9,box:box(cx,cy,o.w??.1,o.h??.12)});
function sim(){ let t=1e6; const ev=[], s=new SceneTracker({now:()=>t,emit:e=>ev.push(e)});
  const step=(dets,n=1)=>{ for(let i=0;i<n;i++){ s.feed(dets,t,F); t+=280; } }, skip=ms=>{ t+=ms; }, types=()=>ev.map(e=>e.type);
  return {s,ev,step,skip,types,get t(){ return t; }}; }
test('appear once (not per frame), jitter does not spawn tracks, brief dropouts are ignored, real absence → disappear with dwell',()=>{
  const x=sim(); x.step([det('cup',.3,.6)],3); assert.deepEqual(x.types(),['appear']); assert.equal(x.ev[0].cat,'drink');
  for(let i=0;i<10;i++) x.step([det('cup',.3+(i%2)*.01,.6)]); assert.deepEqual(x.types(),['appear'],'jitter');
  x.step([],2); x.step([det('cup',.3,.6)],2); assert.deepEqual(x.types(),['appear'],'2-frame flicker is invisible');
  x.step([],14); assert.deepEqual(x.types(),['appear','disappear']); assert.ok(x.ev[1].dwellMs>3000);
});
test('a lost object that comes back in the same place is the same object (no second "appear")',()=>{
  const x=sim(); x.step([det('book',.5,.5)],3); x.step([],14); x.step([det('book',.52,.5)],4); assert.deepEqual(x.types(),['appear','disappear']);
  x.step([det('book',.9,.1)],3); assert.deepEqual(x.types().filter(t=>t==='appear').length,2,'but a book somewhere else is new');
});
test('pickup needs the object to have been settled; placing it back is reported; objects that arrive already moving do not "pickup"',()=>{
  const x=sim(); x.step([det('cup',.3,.6)],20); assert.ok(x.s.describe().includes('cup')); x.step([det('cup',.45,.5)]); x.step([det('cup',.6,.4)]);
  assert.deepEqual(x.types(),['appear','pickup']); assert.ok(x.ev[1].dwellMs>=4000); x.step([det('cup',.6,.4)],5); assert.deepEqual(x.types(),['appear','pickup','place']);
  const y=sim(); y.step([det('bottle',.2,.5)],2); y.step([det('bottle',.4,.5)]); y.step([det('bottle',.6,.5)]); y.step([det('bottle',.8,.5)]); assert.ok(!y.types().includes('pickup'),'never sat still, so not a pickup');
});
test('picked up then carried out of view → disappear flagged afterPickup; something that sat for a minute and silently vanished → vanished',()=>{
  const x=sim(); x.step([det('cup',.3,.6)],20); x.step([det('cup',.5,.5)]); x.step([det('cup',.7,.4)]); x.step([],14); const d=x.ev.find(e=>e.type==='disappear'); assert.equal(d.afterPickup,true);
  const y=sim(); y.step([det('laptop',.5,.5,{w:.2,h:.15})],3); for(let i=0;i<230;i++) y.step([det('laptop',.5,.5,{w:.2,h:.15})]); y.step([],14); assert.deepEqual(y.types(),['appear','vanished']);
});
test('two cups are two tracks; removing one reports only that one',()=>{
  const x=sim(); x.step([det('cup',.2,.6),det('cup',.8,.6)],3); assert.equal(x.types().length,2); assert.notEqual(x.ev[0].id,x.ev[1].id); x.step([det('cup',.2,.6)],14); assert.equal(x.types().filter(t=>t==='disappear').length,1); assert.equal(x.ev.at(-1).id,x.ev[1].id,'the cup on the right is the one that left');
});
test('held up to the camera: big object in the middle, once, re-armed after it shrinks; low-confidence detections are ignored',()=>{
  const x=sim(); x.step([det('bottle',.5,.5,{w:.35,h:.5})],4); assert.deepEqual(x.types().filter(t=>t==='held_up'),['held_up']); x.step([det('bottle',.5,.5,{w:.35,h:.5})],4); assert.equal(x.types().filter(t=>t==='held_up').length,1);
  x.step([det('bottle',.5,.5,{w:.1,h:.2})],2); x.step([det('bottle',.5,.5,{w:.4,h:.5})],4); assert.equal(x.types().filter(t=>t==='held_up').length,2);
  const y=sim(); y.step([det('cup',.3,.6,{score:.3})],6); assert.deepEqual(y.types(),[]);
});
test('people: enter, approach (box grows fast), group, leave only after they are really gone; gaze target follows the biggest person',()=>{
  const x=sim(); x.step([det('person',.5,.5,{w:.2,h:.3})],3); assert.deepEqual(x.types(),['person_enter']); assert.ok(Math.abs(x.s.gaze().cx-.5)<.01);
  x.step([det('person',.5,.5,{w:.28,h:.4})]); x.step([det('person',.5,.5,{w:.34,h:.5})]); x.step([det('person',.5,.5,{w:.4,h:.6})]); assert.ok(x.types().includes('approach')); assert.equal(x.types().filter(t=>t==='approach').length,1);
  x.step([det('person',.5,.5,{w:.4,h:.6}),det('person',.15,.5,{w:.1,h:.25})],3); assert.ok(x.types().includes('group'));
  x.step([],10); assert.ok(!x.types().includes('person_leave'),'<6 s'); x.step([],12); assert.equal(x.types().filter(t=>t==='person_leave').length,1); x.step([],10); assert.equal(x.types().filter(t=>t==='person_leave').length,1,'only once');
  const g=sim(); g.step([det('person',.2,.5,{w:.1,h:.2}),det('person',.7,.5,{w:.3,h:.5})],3); assert.ok(g.s.gaze().cx>.6,'looks at the larger/closer person');
});
test('describe(): separates things that just appeared from things sitting there for hours; categories',()=>{
  const x=sim(); x.step([det('laptop',.5,.4,{w:.2,h:.15})],3); x.skip(2*3600e3); x.step([det('laptop',.5,.4,{w:.2,h:.15}),det('cup',.2,.7)],3);
  const d=x.s.describe(); assert.match(d,/sitting here: laptop \(2 h\)/); assert.match(d,/new: cup \(just now\)/); assert.equal(catOf('cat'),'pet'); assert.equal(catOf('pizza'),'food'); assert.equal(catOf('zebra'),'thing'); assert.equal(catOf('person'),'person');
});
test('robustness: garbage input never throws; a throwing listener does not break tracking',()=>{
  const s=new SceneTracker({emit:()=>{ throw new Error('listener bug'); }}); assert.doesNotThrow(()=>{ s.feed(undefined); s.feed([{label:'cup',score:.9}],1,F); s.feed([det('cup',.3,.3)],2,F); s.feed([det('cup',.3,.3)],300,F); }); assert.equal(s.describe(1e9)==='',false);
});
