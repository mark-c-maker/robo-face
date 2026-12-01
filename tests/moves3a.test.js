import test from 'node:test'; import assert from 'node:assert/strict';
import {buildRegistry,validateRegistry,buildMoves,POSE_KEYS} from '../js/anim/registry.js'; import {buildMoves2} from '../js/anim/moves2.js'; import {buildMoves3a} from '../js/anim/moves3a.js';
import {Choreo} from '../js/anim/choreo.js'; import {LIB} from '../js/audio/sfx.js'; import {COMMANDS} from '../js/hub.js'; import {EMO,ACT,FXD,PRESET} from '../js/data.js';
const M3=buildMoves3a(), m3=[...M3.values()], base=buildRegistry();
// the existing moves, without set A (so this test works both before and after registry.js merges moves3a)
const existing=new Map(); for(const d of [...buildMoves().values(),...buildMoves2().values(),...base.all().filter(d=>d.kf.length)]) if(!M3.has(d.id)) existing.set(d.id,d);
const REQUIRED=['beatbob','headbang2','conductor','airguitar','chillsway','discospin','songlove','musicstop','touchdown','fieldgoal_cheer','safety_cheer','score_cheer','wearepennstate','flyeaglesfly','bigwin','tough_loss','nailbiter','kickoff_hype','opp_scores','to_chat','to_eyes','light_flick','color_cycle','dim_down'];
const small=map=>({all:()=>[...map.values()],get:id=>map.get(id)});
test('moves3a: validates clean (pose keys, colours, fx, sounds, props, keyframe order), and the validator still catches junk',()=>{
  assert.deepEqual(validateRegistry(small(M3)),[]);
  const bad=new Map([['x',{...m3[0],id:'x',tag:'happy',kf:[{t:2,pose:{h:1,c:[1,2,3]},snd:'nope'},{t:1,pose:{h:1,zz:1,c:[1,2,3]},fx:'qqq'}]}]]); assert.ok(validateRegistry(small(bad)).length>=4);
});
test('moves3a: every required id exists, plus at least 12 originals; ids/tags never collide with existing moves or reserved tags',()=>{
  for(const id of REQUIRED) assert.ok(M3.has(id),'missing '+id);
  assert.ok(m3.length-REQUIRED.length>=12,'extra moves '+(m3.length-REQUIRED.length));
  // compare against the v4 + moves2 sources directly: `existing` drops every set-A id, so it cannot detect an id clash
  const prior=new Map([...buildMoves(),...buildMoves2()]), reserved=new Set([...EMO,...ACT,...Object.keys(FXD),...PRESET.keys()]), tags=new Set([...prior.values()].map(d=>d.tag).filter(Boolean));
  for(const d of m3){ assert.equal(d.id,d.tag); assert.ok(!reserved.has(d.tag),d.id+' reserved tag'); assert.ok(!prior.has(d.id),d.id+' collides with an existing move');
    assert.ok(!tags.has(d.tag),d.id+' tag taken'); if(base.has(d.id)) assert.equal(base.get(d.id).desc,d.desc,d.id+' registry holds a different move under this id'); }
});
test('moves3a: each declares desc/trigger, sane timing, only known sounds/effects/hub commands/pose keys, and actually does something',()=>{
  for(const d of m3){
    assert.ok(typeof d.desc==='string'&&d.desc.length>=20,d.id+' desc'); assert.ok(typeof d.trigger==='string'&&d.trigger.length>=6,d.id+' trigger');
    assert.ok(d.dur>=1&&d.dur<=6,d.id+' dur '+d.dur); assert.ok(d.pri>=1&&d.pri<=6,d.id); assert.ok(d.cd>=0,d.id); assert.ok(['any','awake','asleep'].includes(d.needs));
    assert.ok(d.kf.length>=3,d.id+' needs a real timeline'); assert.equal(d.kf[0].t,0,d.id+' starts at 0');
    for(const k of d.kf){ assert.ok(k.t<=d.dur,d.id); for(const key of Object.keys(k.pose)) assert.ok(POSE_KEYS.includes(key),d.id+' pose key '+key);
      for(const v of k.pose.c) assert.ok(v>=0&&v<=255,d.id+' colour');
      if(k.snd) assert.ok(LIB[k.snd],d.id+' sound '+k.snd); if(k.fx) assert.ok(FXD[Array.isArray(k.fx)?k.fx[0]:k.fx],d.id+' fx'); if(k.hub) assert.ok(COMMANDS.includes(k.hub),d.id+' hub '+k.hub);
      if(k.g){ assert.equal(k.g.length,3); assert.ok(Math.abs(k.g[0])<=1&&Math.abs(k.g[1])<=1,d.id+' gaze range'); } }
    assert.ok(d.kf.some(k=>k.fx||k.snd||k.prop||k.g||k.hub),d.id+' has effects, sound or gaze');
  }
});
test('moves3a: priority policy — celebrations 5-6, tough_loss 4, music dances are low-pri awake-only dance-group moves, mode switches never cool down, few AI tags',()=>{
  for(const id of ['touchdown','fieldgoal_cheer','safety_cheer','score_cheer','wearepennstate','flyeaglesfly','bigwin','victorylap']){ const p=M3.get(id).pri; assert.ok(p>=5&&p<=6,id+' pri '+p); }
  assert.equal(M3.get('tough_loss').pri,4);
  for(const d of m3.filter(d=>d.groups.includes('dance'))){ assert.ok(d.pri<=2,d.id+' dance pri'); assert.equal(d.needs,'awake',d.id); assert.ok(d.interruptible,d.id); }
  for(const id of ['beatbob','chillsway','lullaby']){ const d=M3.get(id); assert.ok(d.pri<=2&&d.groups.includes('dance'),id); }
  assert.ok(M3.get('musicstop').pri>M3.get('beatbob').pri&&!M3.get('musicstop').groups.includes('dance'),'musicstop must be able to cut a dance');
  for(const id of ['to_chat','to_eyes']){ const d=M3.get(id); assert.equal(d.cd,0); assert.ok(d.whileTalking); assert.ok(d.dur<=1.5); }
  const ai=m3.filter(d=>d.ai); assert.ok(ai.length<=2,'AI tags added '+ai.length);
  const allAi=new Set([...base.aiTags(),...ai.map(d=>d.tag)]); assert.ok(allAi.size<=45,'prompt tag list '+allAi.size);
});
// Same similarity logic as tests/moves2.test.js, run over every existing move plus set A.
test('moves3a: GENUINELY distinct from every existing move and from each other (no identical timelines, no near-duplicates)',()=>{
  const all=[...existing.values(),...m3];
  const sig=d=>JSON.stringify(d.kf.map(k=>[k.t,POSE_KEYS.map(x=>k.pose[x]),k.g||null,k.fx?(Array.isArray(k.fx)?k.fx[0]:k.fx):null,k.snd||null,k.prop||null,k.hub||null])); const seen=new Map();
  for(const d of all){ const s=sig(d); assert.ok(!seen.has(s),`${d.id} is identical to ${seen.get(s)}`); seen.set(s,d.id); }
  const prof=d=>{ const rng=Object.fromEntries(POSE_KEYS.filter(k=>k!=='c'&&k!=='k'&&k!=='gk').map(key=>{ const v=d.kf.map(k=>k.pose[key]); return [key,Math.max(...v)-Math.min(...v)]; })); const mean=Object.fromEntries(['h','tilt','smile','y','droop','mouth','blush'].map(key=>[key,d.kf.reduce((s,k)=>s+k.pose[key],0)/d.kf.length]));
    return {rng,mean,fx:[...new Set(d.kf.map(k=>k.fx&&(Array.isArray(k.fx)?k.fx[0]:k.fx)).filter(Boolean))].sort().join(),snd:[...new Set(d.kf.map(k=>k.snd).filter(Boolean))].sort().join(),prop:[...new Set(d.kf.map(k=>k.prop?.[0]).filter(Boolean))].join(),col:[...new Set(d.kf.map(k=>k.pose.c.join()))].sort().join(),gaze:d.kf.filter(k=>k.g).length,dur:d.dur}; };
  const near=(a,b)=>a.fx===b.fx&&a.snd===b.snd&&a.prop===b.prop&&a.col===b.col&&Math.abs(a.dur-b.dur)<.3&&Math.abs(a.gaze-b.gaze)<=0&&Object.keys(a.rng).every(k=>Math.abs(a.rng[k]-b.rng[k])<.05)&&Object.keys(a.mean).every(k=>Math.abs(a.mean[k]-b.mean[k])<.05);
  const P=all.map(d=>[d,prof(d)]);
  for(let i=0;i<P.length;i++) for(let j=i+1;j<P.length;j++) if(M3.has(P[i][0].id)||M3.has(P[j][0].id)) assert.ok(!near(P[i][1],P[j][1]),`${P[i][0].id} ≈ ${P[j][0].id}`);
  // stricter for set A: no two of its moves share the same sound set AND the same effect set (keeps the themes from blurring together)
  const pa=m3.map(d=>[d.id,prof(d)]); for(let i=0;i<pa.length;i++) for(let j=i+1;j<pa.length;j++) assert.ok(!(pa[i][1].snd===pa[j][1].snd&&pa[i][1].fx===pa[j][1].fx),`${pa[i][0]} and ${pa[j][0]} use the same sounds+effects`);
});
// choreographer rig (same stubs as tests/anim.test.js), with set A merged over the live registry
function rig(ctx={asleep:false,speaking:false}){ const log=[],clock={t:1e6},hubC=[];
  const face={pose:null,gazes:[],setPose(p){ this.pose=p; },clearPose(){ this.pose=null; },gaze(x,y,ms){ this.gazes.push([x,y,ms]); },setState(s){ log.push('state:'+s); }};
  const anim={cur:null,hooks:[],fx(n){ log.push('fx:'+n); },stop(){ this.cur=null; },play(...a){ this.cur={a}; log.push('prop:'+a[1]+':'+a[2]); return true; }}; const sfx={played:[],play(n){ this.played.push(n); }};
  const reg={get:id=>M3.get(id)||base.get(id),has:id=>M3.has(id)||base.has(id)};
  const c=new Choreo({face,anim,sfx,hub:{send:x=>hubC.push(x)},reg,now:()=>clock.t,ctx:()=>ctx}); return {c,face,anim,sfx,log,clock,hubC,run:s=>{ for(let i=0;i<Math.round(s*60);i++) c.update(1/60); }}; }
test('moves3a: every move plays start to finish on the real choreographer (unforced, awake), fires all its sounds, then clears the pose and goes idle',()=>{
  for(const d of m3){ const r=rig(); assert.deepEqual(r.c.play(d.id),{ok:true,id:d.id}); assert.equal(r.c.current,d.id); r.run(d.dur+.5);
    assert.equal(r.c.idle,true,d.id); assert.equal(r.face.pose,null,d.id); assert.deepEqual(r.sfx.played,d.kf.filter(k=>k.snd).map(k=>k.snd),d.id+' sounds');
    assert.equal(r.face.gazes.length,d.kf.filter(k=>k.g).length,d.id+' gaze'); assert.deepEqual(r.hubC,d.kf.filter(k=>k.hub).map(k=>k.hub),d.id+' hub'); }
});
test('moves3a: interplay — musicstop cuts a dance, a touchdown beats nerves, the alarm beats a touchdown, dances wait when asleep, quiet idles sit out speech, mode switches play while talking and repeat',()=>{
  const a=rig(); a.c.play('beatbob'); assert.ok(a.c.play('musicstop').ok); assert.equal(a.c.current,'musicstop');
  const b=rig(); b.c.play('nailbiter'); assert.ok(b.c.play('touchdown').ok); assert.equal(b.c.play('opp_scores').reason,'busy'); assert.ok(b.c.play('alarm').ok);
  const s=rig({asleep:true,speaking:false}); assert.equal(s.c.play('discospin').reason,'asleep'); assert.ok(s.c.play('dim_down').ok);
  const t=rig({asleep:false,speaking:true}); assert.equal(t.c.play('chillsway').reason,'speaking'); assert.ok(t.c.play('to_chat').ok); t.run(2); assert.ok(t.c.play('to_eyes').ok); t.run(2); assert.ok(t.c.play('to_chat').ok,'cd 0: a second tap still animates');
  const g=rig(); g.c.play('score_cheer'); g.run(3); assert.equal(g.c.play('score_cheer').reason,'cooldown'); g.clock.t+=8001; assert.ok(g.c.play('score_cheer').ok);
  const u=rig(); assert.deepEqual(u.c.play('no_such_move'),{ok:false,reason:'unknown'});
  const p=rig(); p.c.play('touchdown'); p.run(.5); assert.ok(p.log.includes('prop:🏈:fly')); assert.ok(p.log.includes('fx:confetti'));
});
