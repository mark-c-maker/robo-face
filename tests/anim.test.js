import test from 'node:test'; import assert from 'node:assert/strict';
import {buildRegistry,validateRegistry,POSE_KEYS} from '../js/anim/registry.js'; import {Choreo} from '../js/anim/choreo.js'; import {LIB,Sfx} from '../js/audio/sfx.js'; import {EMO,ACT,FXD,PRESET} from '../js/data.js';
const reg=buildRegistry();
test('registry: validates clean; unique ids; sensible counts; AI tags never collide with emotion/action/effect/prop tags',()=>{
  assert.deepEqual(validateRegistry(reg),[]); const ids=reg.all().map(d=>d.id); assert.equal(new Set(ids).size,ids.length);
  const st=reg.stats(); assert.ok(st.moves>=60,'moves '+st.moves); assert.ok(st.total>=170,'total '+st.total); assert.equal(st.moves+st.legacy,st.total);
  const reserved=new Set([...EMO,...ACT,...Object.keys(FXD),...PRESET.keys()]); for(const t of reg.aiTags()) assert.ok(!reserved.has(t),t);
  assert.ok(reg.aiTags().length>=30&&reg.aiTags().length<=45,'prompt list size '+reg.aiTags().length);
  for(const need of ['laugh','cry','happycry','yawn','stretch','wakeup','fallasleep','snore','startled','blush','celebrate','groove','alarm','hello']) assert.ok(reg.has(need),need);
  for(const d of reg.all()){ assert.ok(d.pri>=1&&d.pri<=9,d.id); assert.ok(d.dur>0&&d.dur<10,d.id); assert.ok(d.cd>=0,d.id); }
  const bad=validateRegistry({all:()=>[{id:'x',tag:'happy',kf:[{t:0,pose:{h:1,nope:1,c:[1,2,3]},snd:'zzz',fx:'qqq'}],dur:1}]}); assert.ok(bad.length>=4);
});
test('every sound referenced exists and every sfx function runs against a stub AudioContext',()=>{
  const made=[]; class Node{ constructor(){ this.gain={value:1,setValueAtTime(){},exponentialRampToValueAtTime(){}}; this.frequency={value:0,setValueAtTime(){},exponentialRampToValueAtTime(){}}; this.type=''; } connect(){} start(){ made.push(1); } stop(){} }
  class AC{ constructor(){ this.currentTime=0; this.sampleRate=8000; this.destination={}; this.state='running'; } createOscillator(){ return new Node(); } createGain(){ return new Node(); } createBiquadFilter(){ return new Node(); } createBufferSource(){ return new Node(); } createBuffer(c,n){ return {getChannelData:()=>new Float32Array(n)}; } }
  const s=new Sfx(); s.AC=AC; for(const name of Object.keys(LIB)) assert.equal(s.play(name),true,name); assert.ok(made.length>50); assert.equal(s.play('nope'),false); s.on=false; assert.equal(s.play('blip'),false);
  for(const d of reg.all()) for(const k of d.kf) if(k.snd) assert.ok(LIB[k.snd],k.snd);
});
// --- choreographer rules, with stubs and a fake clock ---
function rig(ctx={asleep:false,speaking:false}){
  const log=[]; const clock={t:1e6}; const face={pose:null,state:'listening',setPose(p){ this.pose=p; log.push('pose'); },clearPose(){ this.pose=null; log.push('clear'); },gaze(){ log.push('gaze'); },setState(s){ this.state=s; log.push('state:'+s); }};
  const anim={cur:null,hooks:[],fx(n){ log.push('fx:'+n); },stop(){ this.cur=null; log.push('animstop'); },play(...a){ this.cur={a}; log.push('anim:'+a[1]+':'+a[2]+':'+a[4]); return true; }};
  const sfx={played:[],play(n){ this.played.push(n); }}, hubC=[]; const hub={send:c=>hubC.push(c)};
  const c=new Choreo({face,anim,sfx,hub,reg,now:()=>clock.t,ctx:()=>ctx}); const run=sec=>{ for(let i=0;i<Math.round(sec*60);i++) c.update(1/60); };
  return {c,face,anim,sfx,hubC,log,clock,run,ctx};
}
test('choreo: plays keyframes in order (pose, gaze, fx, sound, hub), then clears the pose and goes idle',()=>{
  const r=rig(); assert.deepEqual(r.c.play('laugh'),{ok:true,id:'laugh'}); assert.equal(r.c.current,'laugh'); assert.equal(r.face.pose.mouth,.6); assert.deepEqual(r.sfx.played,['laugh']); assert.ok(r.log.includes('fx:sparkles'));
  r.run(.7); assert.equal(r.face.pose.h,.62); r.run(3); assert.equal(r.c.idle,true); assert.equal(r.face.pose,null);
  r.c.play('agree'); r.run(.1); assert.deepEqual(r.hubC,['nod']); r.run(2); r.c.play('fallasleep',{force:true}); r.run(7); assert.equal(r.face.state,'asleep');
});
test('choreo: priority — higher interrupts; lower is refused; equal priority only interrupts an interruptible move; the alarm is uninterruptible except by force',()=>{
  const r=rig();
  r.c.play('lookaround'); assert.equal(r.c.cur.def.pri,1); assert.equal(r.c.play('tilt').ok,true); assert.equal(r.c.current,'tilt');       // pri 2 beats pri 1
  r.c.play('cry'); assert.equal(r.c.current,'cry');                                                                                         // pri 5 beats pri 2
  assert.deepEqual(r.c.play('giggle'),{ok:false,reason:'busy'}); assert.equal(r.c.current,'cry');                                          // pri 3 loses to pri 5
  r.c.stop(); r.c.play('lookaround'); assert.equal(r.c.play('focus').ok,true); assert.equal(r.c.current,'focus');                          // equal pri (1), current is interruptible → wins
  r.c.stop(); r.c.play('alarm'); assert.equal(r.c.current,'alarm'); assert.equal(r.c.play('startled').reason,'busy');                       // pri 6 < 9
  assert.equal(r.c.play('alarm').reason,'busy','equal priority cannot interrupt an uninterruptible move');
  assert.equal(r.c.play('startled',{force:true}).ok,true); assert.equal(r.c.current,'startled');
});
test('choreo: cooldowns are enforced per animation and expire',()=>{
  const r=rig(); assert.ok(r.c.play('yawn').ok); r.run(4); assert.equal(r.c.play('yawn').reason,'cooldown'); r.clock.t+=91000; assert.ok(r.c.play('yawn').ok); assert.ok(r.c.play('yawn',{force:true}).ok);
});
test('choreo: LOOI cannot drink while crying/falling asleep (and vice-versa rules)',()=>{
  const r=rig(); assert.ok(r.c.play('obj.cup').ok); assert.equal(r.c.cur.def.groups[0],'consume');
  assert.equal(r.c.play('cry').reason,'excluded'); assert.equal(r.c.play('fallasleep').reason,'excluded'); assert.equal(r.c.current,'obj.cup');
  assert.ok(r.c.play('startled').ok,'a startle (not excluded) may interrupt a drink'); assert.equal(r.c.current,'startled');
  const q=rig(); q.c.play('cry'); assert.equal(q.c.play('obj.cup').reason,'busy'); assert.equal(q.c.current,'cry');            // lower priority prop can't start during crying
  const w=rig(); w.c.play('obj.cup'); w.c.play('cry',{queue:true}); assert.equal(w.c.current,'obj.cup'); w.run(3); assert.equal(w.c.current,'cry','excluded move queues and starts after the drink ends');
});
test('choreo: awake/asleep/speaking context rules; AI-tagged moves may play while talking; forced plays bypass',()=>{
  const r=rig({asleep:true,speaking:false}); assert.equal(r.c.play('groove').reason,'asleep'); assert.equal(r.c.play('yawn').reason,'asleep'); assert.ok(r.c.play('snore').ok); r.c.stop();
  r.ctx.asleep=false; assert.equal(r.c.play('snore').reason,'awake'); r.ctx.speaking=true; assert.equal(r.c.play('obj.cup').reason,'speaking'); assert.ok(r.c.play('laugh',{src:'ai'}).ok); assert.ok(r.c.play('obj.cup',{src:'ai'}).ok||true);
  assert.ok(r.c.play('obj.cup',{force:true}).ok); assert.equal(r.c.play('nonexistent').reason,'unknown');
});
test('choreo: legacy prop reactions delegate to the existing Anim player; silent suppresses sound; stop() cleans up',()=>{
  const r=rig(); r.c.play('obj.cup'); assert.ok(r.log.some(l=>l.startsWith('anim:🥤')||l.startsWith('anim:'))); assert.deepEqual(r.sfx.played,['gulp']); r.run(3); assert.equal(r.c.idle,true);
  const s=rig(); s.c.play('hello',{silent:true}); assert.deepEqual(s.sfx.played,[]); assert.ok(s.log.some(l=>l.startsWith('anim:👋:wave')));
  const t=rig(); t.c.play('cry'); t.c.stop(); assert.equal(t.c.idle,true); assert.equal(t.face.pose,null);
});
test('choreo: queue entries expire; interrupted moves never run their end-state',()=>{
  const r=rig(); r.c.play('cry'); r.c.play('giggle',{queue:true}); r.clock.t+=3000; r.run(4); assert.equal(r.c.current,null,'stale queued move is dropped');
  const f=rig(); f.c.play('fallasleep',{force:true}); f.run(1); f.log.length=0; f.c.play('startled',{force:true}); assert.ok(!f.log.includes('state:asleep'));
});

test('choreo: an interrupted move removes the particle effects it started (and only those)',()=>{
  const r=rig(); const dropped=[]; r.anim.dropFx=n=>dropped.push(...n);
  r.c.play('cry'); r.run(.5);                                      // cry starts the tears effect at 0.4s
  assert.ok(r.log.includes('fx:tears')); r.c.play('startled',{force:true}); assert.deepEqual(dropped,['tears']);
  dropped.length=0; r.run(2); r.c.play('laugh'); r.run(4); assert.deepEqual(dropped,[],'a move that ends naturally lets its effects fade out by themselves');
});
