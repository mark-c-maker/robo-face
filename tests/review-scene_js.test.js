import test from 'node:test'; import assert from 'node:assert/strict';
import {SceneTracker} from '../js/vision/scene.js';
const F={w:480,h:360}, box=(cx,cy,w=.1,h=.12)=>({x:(cx-w/2)*F.w,y:(cy-h/2)*F.h,w:w*F.w,h:h*F.h});
const det=(label,cx,cy,o={})=>({label,score:o.score??.9,box:box(cx,cy,o.w??.1,o.h??.12)});
function sim(){ let t=1e6; const ev=[], s=new SceneTracker({now:()=>t,emit:e=>ev.push(e)});
  const step=(dets,n=1)=>{ for(let i=0;i<n;i++){ s.feed(dets,t,F); t+=280; } }, skip=ms=>{ t+=ms; }, types=()=>ev.map(e=>e.type);
  return {s,ev,step,skip,types}; }
const cup=[det('cup',.3,.6)], person=(cx=.5)=>det('person',cx,.5,{w:.2,h:.3});

test('camera off for hours with a settled cup, back on and the cup is gone: no vanished/disappear, track dropped silently',()=>{
  const x=sim(); x.step(cup,250); assert.deepEqual(x.types(),['appear']); x.skip(3*3600e3);
  x.step([],30); assert.deepEqual(x.types(),['appear'],'it changed while LOOI was blind, not "just now"'); assert.equal(x.s.tr.size,0); assert.equal(x.s.describe(),'');
});
test('camera off and back on with the cup still there: re-matched, no events, keeps its age for describe()',()=>{
  const x=sim(); x.step(cup,3); x.skip(2*3600e3); x.step([],1); x.step(cup,10); assert.deepEqual(x.types(),['appear'],'a first-frame miss after the gap is not a vanish');
  assert.match(x.s.describe(),/sitting here: cup \(2 h\)/);
  x.step([],14); assert.deepEqual(x.types(),['appear','vanished'],'once seen again, a real later absence is reported normally (it has sat there 2 h)');
});
test('hidden/throttled page: a short gap followed by a detector miss does not skip the lost grace window',()=>{
  const x=sim(); x.step(cup,250); x.skip(5000); x.step([],2); x.step(cup,3); assert.deepEqual(x.types(),['appear']);
});
test('cup moved while the camera was off: no spurious pickup on the first frame back',()=>{
  const x=sim(); x.step(cup,30); x.skip(600e3); x.step([det('cup',.45,.6)],10); assert.deepEqual(x.types(),['appear']);
});
test('person in view after a restart but far from the old spot: no person_leave, a fresh person_enter',()=>{
  const x=sim(); x.step([person(.2)],3); assert.deepEqual(x.types(),['person_enter']); x.skip(3600e3);
  x.step([person(.8)],40); assert.deepEqual(x.types(),['person_enter','person_enter']); assert.ok(Math.abs(x.s.gaze().cx-.8)<.01);
});
test('person not yet in frame right after a restart: no instant person_leave (waits the normal personLostMs)',()=>{
  const x=sim(); x.step([person()],3); x.skip(3600e3); x.step([],10); assert.ok(!x.types().includes('person_leave'),'<6 s of real absence');
  x.step([person()],3); assert.ok(!x.types().includes('person_leave')); assert.equal(x.s.people,1);
  const y=sim(); y.step([person()],3); y.skip(3600e3); y.step([],30); assert.deepEqual(y.types(),['person_enter','person_leave'],'nobody there for > personLostMs after the restart: a real, observed leave');
});
test('two people re-seen after a gap, or a stale person plus a newcomer, do not re-announce a group; a real second arrival still does',()=>{
  const x=sim(); x.step([person(.2),person(.8)],3); assert.deepEqual(x.types(),['person_enter','person_enter','group']); x.skip(3600e3);
  x.step([person(.2),person(.8)],10); assert.equal(x.types().filter(t=>t==='group').length,1);
  const y=sim(); y.step([person(.2)],3); y.skip(3600e3); y.step([person(.8)],10); assert.ok(!y.types().includes('group'));
  y.step([person(.8),person(.3)],5); assert.equal(y.types().filter(t=>t==='group').length,1);
});
test('normal frame cadence is unaffected (no gap detected below lostMs)',()=>{
  const x=sim(); x.step(cup,250); x.step([],14); assert.deepEqual(x.types(),['appear','vanished']);
});
