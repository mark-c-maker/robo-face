import test from 'node:test'; import assert from 'node:assert/strict';
import {buildRegistry,validateRegistry,buildMoves,POSE_KEYS} from '../js/anim/registry.js'; import {buildMoves2} from '../js/anim/moves2.js'; import {buildMoves3b} from '../js/anim/moves3b.js';
import {Choreo} from '../js/anim/choreo.js'; import {EMO,ACT,FXD,PRESET} from '../js/data.js'; import {COMMANDS} from '../js/hub.js'; import {LIB} from '../js/audio/sfx.js';
// Set A is written by another feature at the same time; compare against it when it loads, but never fail because of it.
let m3a=[]; try{ m3a=[...(await import('../js/anim/moves3a.js')).buildMoves3a().values()]; }catch{ /* not there yet */ }
const m3b=[...buildMoves3b().values()];
// Merge exactly like registry.js does (first wins, later duplicates skipped) so these tests hold before and after the registry is updated.
const base=buildRegistry(), map=new Map(base.all().map(d=>[d.id,d]));
for(const d of [...m3a,...m3b]) if(!map.has(d.id)) map.set(d.id,d);
const reg={get:id=>map.get(id),has:id=>map.has(id),all:()=>[...map.values()],aiTags:()=>[...map.values()].filter(d=>d.ai&&d.kf.length).map(d=>d.tag)};
const all=reg.all().filter(d=>d.kf.length);
const REQUIRED='printer_watch printer_concern printer_alarm printer_done hungry_power low_battery battery_critical charging_up full_charge learn_object scan_object recognize_object unsure_object rps_count rps_win rps_lose rps_tie simon_ok simon_fail level_up game_over game_start focus_mode break_time hydrate_cheer'.split(' ');

test('set B merges cleanly: registry validates, ids/tags unique and free (v4, moves2, set A, emotions/actions/effects/props), hub commands and sounds real',()=>{
  assert.deepEqual(validateRegistry(reg),[]);
  const taken=new Set([...buildMoves().keys(),...buildMoves2().keys(),...m3a.map(d=>d.id)]); const reserved=new Set([...EMO,...ACT,...Object.keys(FXD),...PRESET.keys()]);
  const ids=m3b.map(d=>d.id); assert.equal(new Set(ids).size,ids.length);
  for(const d of m3b){ assert.ok(!taken.has(d.id),'id taken: '+d.id); assert.ok(!reserved.has(d.tag),'reserved tag '+d.tag); assert.equal(d.tag,d.id); assert.deepEqual(reg.get(d.id),d,'merged '+d.id);
    for(const k of d.kf){ if(k.hub) assert.ok(COMMANDS.includes(k.hub),d.id+' hub '+k.hub); if(k.snd) assert.ok(LIB[k.snd],d.id+' snd '+k.snd); for(const key of Object.keys(k.pose)) assert.ok(POSE_KEYS.includes(key),d.id+' '+key);
      for(const v of k.pose.c) assert.ok(v>=0&&v<=255,d.id+' colour'); if(k.g){ assert.ok(Math.abs(k.g[0])<=1&&Math.abs(k.g[1])<=1&&k.g[2]>0,d.id+' gaze'); } } }
  assert.ok(m3b.filter(d=>d.ai).length<=2,'only a couple of AI tags'); assert.ok(reg.aiTags().length<=45,'prompt tag list '+reg.aiTags().length);
});
test('every required id exists (other features call them by name) and there are 25+ extra everyday-life moves',()=>{
  for(const id of REQUIRED) assert.ok(m3b.some(d=>d.id===id),'missing '+id);
  const extra=m3b.filter(d=>!REQUIRED.includes(d.id)); assert.ok(extra.length>=25,'extra life moves '+extra.length); console.log(`    set B: ${REQUIRED.length} feature moves + ${extra.length} life moves; merged registry ${all.length} choreographed`);
});
test('every move declares desc, trigger, priority, duration 1-6 s, policy, cooldown, and genuinely moves the face',()=>{
  for(const d of m3b){ assert.ok(d.desc&&d.desc.length>=20,d.id+' desc'); assert.ok(d.trigger&&d.trigger.length>=6,d.id+' trigger'); assert.ok(d.pri>=1&&d.pri<=9,d.id); assert.ok(d.dur>=1&&d.dur<=6,d.id+' dur '+d.dur); assert.ok(d.cd>=0,d.id);
    assert.equal(typeof d.interruptible,'boolean'); assert.equal(typeof d.whileTalking,'boolean'); assert.ok(['any','awake','asleep'].includes(d.needs),d.id);
    assert.ok(d.kf.length>=2,d.id+' needs a real timeline'); assert.ok(d.kf.some(k=>k.pose.h!==1||k.pose.tilt||k.pose.droop||k.pose.smile||k.pose.bob||k.pose.shk||k.pose.love||k.pose.l!==1||k.pose.r!==1||k.g),d.id+' moves');
    assert.ok(d.kf.some(k=>k.fx||k.snd||k.prop||k.g||k.hub||k.pose.c.join()!=='120,220,255'),d.id+' has effects, sound, gaze or colour'); assert.ok(d.kf.some(k=>k.snd||k.fx),d.id+' has a sound or effect'); }
});
test('GENUINELY distinct from every move in the registry (v4 + moves2 + set A + set B): no identical timelines, no near-duplicates',()=>{
  // same checker as tests/moves2.test.js, run over the whole merged set
  const sig=d=>JSON.stringify(d.kf.map(k=>[k.t,POSE_KEYS.map(x=>k.pose[x]),k.g||null,k.fx?(Array.isArray(k.fx)?k.fx[0]:k.fx):null,k.snd||null,k.prop||null,k.hub||null])); const seen=new Map();
  for(const d of all){ const s=sig(d); assert.ok(!seen.has(s),`${d.id} is identical to ${seen.get(s)}`); seen.set(s,d.id); }
  const prof=d=>{ const rng=Object.fromEntries(POSE_KEYS.filter(k=>k!=='c'&&k!=='k'&&k!=='gk').map(key=>{ const v=d.kf.map(k=>k.pose[key]); return [key,Math.max(...v)-Math.min(...v)]; })); const mean=Object.fromEntries(['h','tilt','smile','y','droop','mouth','blush'].map(key=>[key,d.kf.reduce((s,k)=>s+k.pose[key],0)/d.kf.length]));
    return {rng,mean,fx:[...new Set(d.kf.map(k=>k.fx&&(Array.isArray(k.fx)?k.fx[0]:k.fx)).filter(Boolean))].sort().join(),snd:[...new Set(d.kf.map(k=>k.snd).filter(Boolean))].sort().join(),prop:[...new Set(d.kf.map(k=>k.prop?.[0]).filter(Boolean))].join(),col:[...new Set(d.kf.map(k=>k.pose.c.join()))].sort().join(),gaze:d.kf.filter(k=>k.g).length,dur:d.dur}; };
  const P=all.map(d=>[d,prof(d)]); const near=(a,b)=>a.fx===b.fx&&a.snd===b.snd&&a.prop===b.prop&&a.col===b.col&&Math.abs(a.dur-b.dur)<.3&&Math.abs(a.gaze-b.gaze)<=0&&Object.keys(a.rng).every(k=>Math.abs(a.rng[k]-b.rng[k])<.05)&&Object.keys(a.mean).every(k=>Math.abs(a.mean[k]-b.mean[k])<.05);
  for(let i=0;i<P.length;i++) for(let j=i+1;j<P.length;j++) assert.ok(!near(P[i][1],P[j][1]),`${P[i][0].id} ≈ ${P[j][0].id}`);
  // stricter within set B: no two of ours share the same sound set AND the same effect set AND the same prop
  const mine=P.filter(([d])=>m3b.includes(d)); for(let i=0;i<mine.length;i++) for(let j=i+1;j<mine.length;j++){ const a=mine[i][1],b=mine[j][1]; assert.ok(!(a.snd===b.snd&&a.fx===b.fx&&a.prop===b.prop),`${mine[i][0].id} too close to ${mine[j][0].id}`); }
});
// choreographer rig (same stubs as the v4/v5 animation tests)
function rig(ctx={asleep:false,speaking:false}){ const log=[],clock={t:1e6},hubs=[]; const face={pose:null,setPose(p){ this.pose=p; },clearPose(){ this.pose=null; },gaze(){},setState(s){ log.push('state:'+s); }};
  const anim={cur:null,hooks:[],fx(n){ log.push('fx:'+n); },dropFx(){},stop(){ this.cur=null; },play(...a){ this.cur={a}; log.push('prop:'+a[1]+':'+a[2]); return true; }}; const sfx={played:[],play(n){ this.played.push(n); }};
  const c=new Choreo({face,anim,sfx,hub:{send(x){ hubs.push(x); }},reg,now:()=>clock.t,ctx:()=>ctx}); return {c,face,anim,sfx,log,clock,hubs,run:s=>{ for(let i=0;i<Math.round(s*60);i++){ clock.t+=1000/60; c.update(1/60); } }}; }
test('every set B move plays start to finish on the real choreographer, fires all its sounds, clears the pose and ends idle',()=>{
  for(const d of m3b){ const r=rig({asleep:d.needs==='asleep',speaking:false}); assert.equal(r.c.play(d.id).ok,true,d.id); assert.equal(r.c.current,d.id); r.run(d.dur+.5);
    assert.equal(r.c.idle,true,d.id); assert.equal(r.face.pose,null,d.id); assert.deepEqual(r.sfx.played,d.kf.filter(k=>k.snd).map(k=>k.snd),d.id+' sounds'); }
});
test('printer_alarm: priority 8-9, cannot be interrupted except by force, beats game and music moves; silent option mutes it',()=>{
  const d=reg.get('printer_alarm'); assert.ok(d.pri>=8&&d.pri<=9); assert.equal(d.interruptible,false); assert.equal(d.whileTalking,true);
  const r=rig(); assert.ok(r.c.play('rps_count').ok); assert.ok(r.c.play('printer_alarm').ok,'alarm wins over a game move');
  assert.equal(r.c.play('battery_critical').reason,'busy'); assert.equal(r.c.play('alarm').reason,'busy','same-priority alarm cannot cut it'); assert.ok(r.c.play('flinch',{force:true}).ok,'force still can');
  const s=rig({asleep:true,speaking:true}); assert.ok(s.c.play('printer_alarm',{silent:true}).ok,'plays while asleep and talking'); s.run(4); assert.deepEqual(s.sfx.played,[]);
  if(reg.has('beatbob')){ const m=rig(); assert.ok(m.c.play('beatbob').ok); assert.ok(m.c.play('printer_concern').ok,'printer concern interrupts a music dance'); }
});
test('game moves have no cooldown (they repeat every round) and rps_count shows "shoot" at 1.5 s, in time with the countdown beeps',()=>{
  const r=rig(); for(let i=0;i<3;i++){ assert.ok(r.c.play('simon_ok').ok,'round '+i); r.run(1.2); } assert.ok(r.c.play('rps_win').ok); assert.ok(r.c.play('rps_lose').ok,'same priority, interruptible: a correction replaces it');
  const c=rig(); c.c.play('rps_count'); c.run(1.45); assert.ok(!c.log.includes('fx:exclaim')); c.run(.1); assert.ok(c.log.includes('fx:exclaim')); assert.deepEqual(c.sfx.played,['countdown']);
  for(const id of ['rps_count','rps_win','rps_lose','rps_tie','simon_ok','simon_fail','level_up','game_over','game_start']) assert.equal(reg.get(id).cd,0,id);
});
test('needs/exclusion: consume moves block crying, sleepy moves need the right state, dream_smile only while asleep',()=>{
  const r=rig(); assert.ok(r.c.play('hydrate_cheer').ok); assert.ok(r.log.includes('prop:💧:hold')); assert.equal(r.c.play('cry').reason,'excluded');
  const j=rig(); assert.ok(j.c.play('coffee_jitters').ok); assert.equal(j.c.play('happycry').reason,'excluded');
  const a=rig({asleep:true,speaking:false}); for(const id of ['blink_off','tiptoe','meditate','counting_sheep']) assert.equal(a.c.play(id).reason,'asleep',id); assert.ok(a.c.play('dream_smile').ok);
  const w=rig(); assert.equal(w.c.play('dream_smile').reason,'awake');
  for(const id of ['hungry_power','low_battery']){ assert.equal(reg.get(id).needs,'awake',id); assert.equal(a.c.play(id).reason,'asleep',id+' never opens sleeping eyes'); assert.ok(rig().c.play(id).ok,id+' plays when awake'); }
  const t=rig({asleep:false,speaking:true}); assert.equal(t.c.play('coffee_jitters').reason,'speaking'); assert.ok(t.c.play('coffee_jitters',{src:'ai'}).ok,'AI may play it while it talks');
  for(const d of m3b.filter(d=>d.groups.includes('idle'))){ assert.ok(d.pri<=2,d.id+' idle moves must be low priority'); assert.ok(d.interruptible,d.id); assert.equal(d.needs,'awake',d.id+' idle moves open the eyes, so never while asleep'); }
});
test('hub commands fire through the choreographer (facepalm shakes, printer_done nods, cartwheel spins)',()=>{
  for(const [id,cmd] of [['facepalm','shake'],['printer_done','nod'],['cartwheel','spin']]){ const r=rig(); r.c.play(id); r.run(reg.get(id).dur+.2); assert.ok(r.hubs.includes(cmd),id); }
});
test('unknown id still degrades the documented way (callers check .ok)',()=>{ const r=rig(); assert.deepEqual(r.c.play('no_such_move'),{ok:false,reason:'unknown'}); });
