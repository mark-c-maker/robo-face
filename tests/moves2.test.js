import test from 'node:test'; import assert from 'node:assert/strict';
import {buildRegistry,validateRegistry,buildMoves,POSE_KEYS} from '../js/anim/registry.js'; import {buildMoves2} from '../js/anim/moves2.js'; import {Choreo} from '../js/anim/choreo.js'; import {EMO,ACT,FXD,PRESET} from '../js/data.js';
const reg=buildRegistry(), m2=[...buildMoves2().values()], all=reg.all().filter(d=>d.kf.length);
test('v5 moves: merged cleanly, registry still validates, unique ids/tags, none collide with emotions/actions/effects/props, AI tag list stays small',()=>{
  assert.deepEqual(validateRegistry(reg),[]); const ids=reg.all().map(d=>d.id); assert.equal(new Set(ids).size,ids.length); for(const d of m2) assert.ok(reg.has(d.id),d.id);
  const reserved=new Set([...EMO,...ACT,...Object.keys(FXD),...PRESET.keys()]); for(const d of m2) assert.ok(!reserved.has(d.tag),d.tag); const v4=new Set([...buildMoves().keys()]); for(const d of m2) assert.ok(!v4.has(d.id),'collides with v4 move '+d.id);
  assert.ok(reg.aiTags().length<=45,'prompt tag list '+reg.aiTags().length); const st=reg.stats(); assert.ok(m2.length>=40,'new moves '+m2.length); assert.ok(st.moves>=buildMoves().size+m2.length); // v5 part 2 merges more sets (moves3a/3b) console.log(`    registry: ${st.moves} choreographed + ${st.legacy} prop reactions = ${st.total} (v4 had 66 + 107 = 173)`);
});
test('every v5 move declares what the brief asks for: id, description, trigger, priority, duration, interruption policy, cooldown, face movement, effects/sound',()=>{
  for(const d of m2){ assert.ok(d.desc&&d.desc.length>=20,d.id+' desc'); assert.ok(d.trigger&&d.trigger.length>=6,d.id+' trigger'); assert.ok(d.pri>=1&&d.pri<=9,d.id); assert.ok(d.dur>0&&d.dur<10,d.id); assert.ok(d.cd>=0,d.id); assert.equal(typeof d.interruptible,'boolean'); assert.equal(typeof d.whileTalking,'boolean');
    assert.ok(d.kf.length>=2,d.id+' needs a real timeline'); assert.ok(d.kf.some(k=>k.pose.h!==1||k.pose.tilt||k.pose.droop||k.pose.smile||k.pose.bob||k.pose.shk||k.pose.love||k.pose.l!==1||k.pose.r!==1||k.g),d.id+' actually moves the face');
    assert.ok(d.kf.some(k=>k.fx||k.snd||k.prop||k.g||k.hub||k.pose.c.join()!=='120,220,255'),d.id+' has effects, sound, gaze or colour'); }
});
test('GENUINELY distinct: no two moves share a timeline signature, and no two are near-duplicates (same effects+sounds+props+palette, almost the same pose motion and length)',()=>{
  const sig=d=>JSON.stringify(d.kf.map(k=>[k.t,POSE_KEYS.map(x=>k.pose[x]),k.g||null,k.fx?(Array.isArray(k.fx)?k.fx[0]:k.fx):null,k.snd||null,k.prop||null,k.hub||null])); const seen=new Map();
  for(const d of all){ const s=sig(d); assert.ok(!seen.has(s),`${d.id} is identical to ${seen.get(s)}`); seen.set(s,d.id); }
  const prof=d=>{ const rng=Object.fromEntries(POSE_KEYS.filter(k=>k!=='c'&&k!=='k'&&k!=='gk').map(key=>{ const v=d.kf.map(k=>k.pose[key]); return [key,Math.max(...v)-Math.min(...v)]; })); const mean=Object.fromEntries(['h','tilt','smile','y','droop','mouth','blush'].map(key=>[key,d.kf.reduce((s,k)=>s+k.pose[key],0)/d.kf.length]));
    return {rng,mean,fx:[...new Set(d.kf.map(k=>k.fx&&(Array.isArray(k.fx)?k.fx[0]:k.fx)).filter(Boolean))].sort().join(),snd:[...new Set(d.kf.map(k=>k.snd).filter(Boolean))].sort().join(),prop:[...new Set(d.kf.map(k=>k.prop?.[0]).filter(Boolean))].join(),col:[...new Set(d.kf.map(k=>k.pose.c.join()))].sort().join(),gaze:d.kf.filter(k=>k.g).length,dur:d.dur}; };
  const P=all.map(d=>[d,prof(d)]); const near=(a,b)=>a.fx===b.fx&&a.snd===b.snd&&a.prop===b.prop&&a.col===b.col&&Math.abs(a.dur-b.dur)<.3&&Math.abs(a.gaze-b.gaze)<=0&&Object.keys(a.rng).every(k=>Math.abs(a.rng[k]-b.rng[k])<.05)&&Object.keys(a.mean).every(k=>Math.abs(a.mean[k]-b.mean[k])<.05);
  for(let i=0;i<P.length;i++) for(let j=i+1;j<P.length;j++) assert.ok(!near(P[i][1],P[j][1]),`${P[i][0].id} ≈ ${P[j][0].id}`);
});
// choreographer rig (same stubs as the v4 animation tests)
function rig(ctx={asleep:false,speaking:false}){ const log=[],clock={t:1e6}; const face={pose:null,setPose(p){ this.pose=p; },clearPose(){ this.pose=null; },gaze(){},setState(s){ log.push('state:'+s); }};
  const anim={cur:null,hooks:[],fx(n){ log.push('fx:'+n); },stop(){ this.cur=null; },play(...a){ this.cur={a}; log.push('prop:'+a[1]+':'+a[2]); return true; }}; const sfx={played:[],play(n){ this.sfx=1; this.played.push(n); }};
  const c=new Choreo({face,anim,sfx,hub:{send(){}},reg,now:()=>clock.t,ctx:()=>ctx}); return {c,face,anim,sfx,log,clock,run:s=>{ for(let i=0;i<Math.round(s*60);i++) c.update(1/60); }}; }
test('every v5 move plays start to finish on the real choreographer, clears the face pose, and leaves it idle (asleep-only moves excluded)',()=>{
  for(const d of m2){ const r=rig(); assert.equal(r.c.play(d.id,{force:true}).ok,true,d.id); assert.equal(r.c.current,d.id); r.run(d.dur+.5); assert.equal(r.c.idle,true,d.id); assert.equal(r.face.pose,null,d.id); }
});
test('interruption + exclusion rules hold for v5 moves: drinking blocks crying; a startle may interrupt; fallover (pri 5) beats a lower move; the alarm still wins; catnap needs to be awake',()=>{
  const r=rig(); assert.ok(r.c.play('drinking').ok); assert.ok(r.log.includes('prop:🥤:sip')); assert.equal(r.c.play('cry').reason,'excluded'); assert.ok(r.c.play('startled').ok);
  const f=rig(); f.c.play('workout'); assert.ok(f.c.play('fallover').ok,'higher priority interrupts'); const g=rig(); g.c.play('fallover'); assert.equal(g.c.play('sway').reason,'busy');
  const a=rig(); a.c.play('alarm'); assert.equal(a.c.play('fallover').reason,'busy'); const s=rig({asleep:true,speaking:false}); assert.equal(s.c.play('catnap').reason,'asleep'); assert.equal(s.c.play('sway').reason,'asleep');
  const t=rig(); assert.ok(t.c.play('drinking').ok); t.clock.t+=1000; t.c.stop(); assert.equal(t.c.play('drinking').reason,'cooldown');
});
test('glow takes its colour from the light: opts.color overrides every keyframe colour; without it the move keeps its own',()=>{
  const r=rig(); r.c.play('glow',{color:[0,60,255]}); assert.deepEqual(r.face.pose.c,[0,60,255]); r.run(1.2); assert.deepEqual(r.face.pose.c,[0,60,255]); r.run(3); const q=rig(); q.c.play('glow'); assert.deepEqual(q.face.pose.c,[255,210,90]);
});
test('idle moves referenced by the patcher (director idle pools) all exist and are idle-safe',()=>{
  for(const id of ['eavesdrop','sway','brainstorm','readbook','catnap']){ const d=reg.get(id); assert.ok(d,id); assert.ok(d.pri<=2,id+' idle moves must be low priority so they never interrupt real reactions'); assert.ok(d.interruptible,id); }
});
