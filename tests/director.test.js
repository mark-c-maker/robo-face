import test from 'node:test'; import assert from 'node:assert/strict';
import {Director,GREET,fmtAway} from '../js/persona/director.js'; import {Proactive} from '../js/persona/proactive.js'; import {Mood} from '../js/persona/mood.js'; import {buildRegistry} from '../js/anim/registry.js';
const at=(h,m=0)=>new Date(2026,10,28,h,m).getTime();
function rig({t=at(12),mode='awake',idle=true,muted=false,rng=()=>0,ask='spoke'}={}){
  const c={t}, S={mode,idle,muted,busy:false,speaking:false}, calls={play:[],say:[],ask:[],toast:[],wake:0}; const reg=buildRegistry();
  const choreo={reg,idle:true,play:(id,o)=>{ calls.play.push([id,o||{}]); return {ok:true}; }};
  const proactive=new Proactive({now:()=>c.t}), mood=new Mood({now:()=>c.t}); proactive.cfg.aiChatter=true; // these tests cover chatty mode (Me tab); the quiet-helper default is tested in helper.test.js
  const env={mode:()=>S.mode,busy:()=>S.busy,speaking:()=>S.speaking,idle:()=>S.idle,muted:()=>S.muted,camera:()=>true,personVisible:()=>S.person??true,
    wake:()=>{ calls.wake++; S.mode='awake'; },say:(t,m)=>{ calls.say.push([t,m]); },toast:m=>calls.toast.push(m),askEvent:async(t,l)=>{ calls.ask.push([t,l]); return typeof ask==='function'?ask():ask; }};
  const d=new Director({choreo,proactive,mood,env,now:()=>c.t,rng}); const ids=()=>calls.play.map(p=>p[0]);
  return {d,c,S,calls,proactive,mood,ids};
}
test('arrival while asleep (daytime): wakes up, waves, asks the AI to greet; mentions how long they were away',async()=>{
  const r=rig({mode:'asleep'}); r.d.onVision({type:'leave'}); r.c.t+=20*60000; await r.d.onVision({type:'arrive'}); await new Promise(x=>setTimeout(x,5));
  assert.equal(r.calls.wake,1); assert.deepEqual(r.ids(),['wakeup','hello']); assert.equal(r.calls.play[0][1].force,true); assert.equal(r.calls.play[1][1].queue,true);
  assert.match(r.calls.ask[0][0],/walked in after 20 minutes away/); assert.ok(r.mood.s.affection>.2); assert.ok(r.d.awaitReply>0);
});
test('arrival: AI failure falls back to a canned greeting; muted stays silent',async()=>{
  const r=rig({mode:'asleep',ask:'error'}); await r.d.onVision({type:'arrive'}); await new Promise(x=>setTimeout(x,5)); assert.equal(r.calls.say.length,1); assert.ok(GREET.afternoon.includes(r.calls.say[0][0]));
  const m=rig({mode:'asleep',ask:'error',muted:true}); await m.d.onVision({type:'arrive'}); await new Promise(x=>setTimeout(x,5)); assert.equal(m.calls.say.length,0);
});
test('arrival in quiet hours or DND: no wake, no speech (silent wave only if already awake); mic off: ignored; short absence is on cooldown',async()=>{
  const q=rig({t:at(23),mode:'asleep'}); await q.d.onVision({type:'arrive'}); assert.equal(q.calls.wake,0); assert.equal(q.calls.ask.length,0); assert.deepEqual(q.ids(),[]);
  const qa=rig({t:at(23),mode:'awake'}); await qa.d.onVision({type:'arrive'}); assert.deepEqual(qa.calls.play[0],['hello',{silent:true,src:'vision'}]); assert.equal(qa.calls.ask.length,0);
  const dn=rig(); await dn.proactive.setDnd(60); await dn.d.onVision({type:'arrive'}); assert.equal(dn.calls.ask.length,0);
  const off=rig({mode:'off'}); await off.d.onVision({type:'arrive'}); assert.equal(off.calls.play.length,0);
  const s=rig(); await s.d.onVision({type:'arrive'}); s.d.onVision({type:'leave'}); s.c.t+=2*60000; await s.d.onVision({type:'arrive'}); assert.equal(s.calls.ask.length,1,'brief step-out does not re-greet');
});
test('vision reactions: awake only, 6 s global gap, first sightings may speak, repeats stay silent, interests recorded, busy blocks',async()=>{
  const r=rig(); r.d.onVision({type:'object',label:'cup',first:true}); await new Promise(x=>setTimeout(x,5)); assert.deepEqual(r.ids(),['obj.cup']); assert.equal(r.calls.ask.length,1); assert.match(r.calls.ask[0][0],/\[event: you just noticed a cup \(first time/);
  r.c.t+=2000; r.d.onVision({type:'object',label:'book',first:true}); assert.equal(r.ids().length,1,'6 s ambient gap');
  r.c.t+=70000; r.d.onVision({type:'object',label:'cat',first:false}); assert.deepEqual(r.ids().at(-1),'obj.cat'); assert.equal(r.calls.ask.length,1,'non-first objects never trigger speech');
  r.c.t+=70000; r.d.onVision({type:'object',label:'dog'}); assert.equal(r.mood.rel.interests.animals,2,'cat + dog both count as interest in animals'); assert.equal(r.mood.interests().length,0,'but 2 sightings is not yet an interest');
  const a=rig({mode:'asleep'}); a.d.onVision({type:'object',label:'cup',first:true}); assert.equal(a.calls.play.length,0);
  const b=rig(); b.S.busy=true; b.d.onVision({type:'object',label:'cup',first:true}); assert.equal(b.calls.play.length,0);
  const g=rig(); g.d.onVision({type:'gesture',name:'Thumb_Up'}); assert.ok(g.mood.s.valence>.2); assert.deepEqual(g.ids(),['gest.Thumb_Up']); const g2=rig(); g2.d.onVision({type:'gesture',name:'Thumb_Down'}); assert.ok(g2.mood.s.valence<.2);
  const u=rig(); u.d.onVision({type:'object',label:'unobtainium'}); assert.equal(u.calls.play.length,0,'unknown labels are ignored, not crashed on');
  const dk=rig(); dk.d.onVision({type:'dark'}); assert.deepEqual(dk.ids(),['scene.dark']);
});
test('reminders: critical alarm + toast; speaks unless muted/mic off; DND silences voice only; missed ones never speak',()=>{
  const r=rig(); r.d.onReminder({id:1,text:'call mom',missed:false}); assert.deepEqual(r.calls.play[0],['alarm',{force:true}]); assert.match(r.calls.toast[0],/call mom/); assert.deepEqual(r.calls.say[0],['Reminder: call mom','surprise']);
  const q=rig({t:at(23),mode:'asleep'}); q.d.onReminder({id:2,text:'night one'}); assert.equal(q.calls.wake,1); assert.equal(q.calls.say.length,1,'user-set reminders bypass quiet hours');
  const d=rig(); d.proactive.cfg.dndUntil=d.c.t+1e6; d.d.onReminder({id:3,text:'x'}); assert.equal(d.calls.say.length,0); assert.equal(d.calls.toast.length,1);
  const m=rig({muted:true}); m.d.onReminder({id:4,text:'x'}); assert.equal(m.calls.say.length,0); const off=rig({mode:'off'}); off.d.onReminder({id:5,text:'x'}); assert.equal(off.calls.say.length,0); assert.equal(off.calls.toast.length,1);
  const ms=rig(); ms.d.onReminder({id:6,text:'old',missed:true}); assert.equal(ms.calls.say.length,0); assert.match(ms.calls.toast[0],/missed/);
});
test('touch: tap → boop, annoy → huff + line + irritation, angry → rage, stroke → love; blocked while speaking',()=>{
  const lines={annoy:['Seriously?'],angry:['Hey!'],love:['Aww']}; const r=rig({rng:()=>.9});
  r.d.touch('tap'); r.d.touch('annoy',lines); r.d.touch('angry',lines); r.d.touch('stroke',lines); assert.deepEqual(r.ids(),['boop','huff','rage','inlove']); assert.deepEqual(r.calls.say.map(s=>s[0]),['Seriously?','Hey!','Aww']);
  assert.ok(r.mood.rel.pokes===2&&r.mood.rel.strokes===1); const t=rig({rng:()=>.1}); t.d.touch('stroke',lines); assert.deepEqual(t.ids(),['ticklish']);
  const s=rig(); s.S.speaking=true; s.d.touch('tap'); assert.equal(s.calls.play.length,0);
});
test('idle life: snores when asleep, picks idle moves when awake (tired → yawns), silent unless chatty, never while busy',()=>{
  const a=rig({mode:'asleep'}); a.c.t+=9000; a.d.tick(); assert.deepEqual(a.calls.play[0],['snore',{src:'idle',silent:true}]);
  const w=rig(); w.c.t+=9000; w.d.tick(); assert.equal(w.ids()[0],'lookaround'); const tired=rig(); tired.mood.s.energy=.2; tired.c.t+=9000; tired.d.tick(); assert.equal(tired.ids()[0],'yawn');
  const ch=rig({mode:'asleep'}); ch.proactive.cfg.level='chatty'; ch.c.t+=9000; ch.d.tick(); assert.equal(ch.calls.play[0][1].silent,false);
  const qh=rig({t:at(23),mode:'asleep'}); qh.proactive.cfg.level='chatty'; qh.c.t+=9000; qh.d.tick(); assert.equal(qh.calls.play[0][1].silent,true,'no snore sound in quiet hours');
  const b=rig(); b.S.idle=false; b.c.t+=9000; b.d.tick(); assert.equal(b.calls.play.length,0); const off=rig({mode:'off'}); off.c.t+=9000; off.d.tick(); assert.equal(off.calls.play.length,0);
  const spaced=rig(); spaced.c.t+=9000; spaced.d.tick(); spaced.c.t+=1000; spaced.d.tick(); assert.equal(spaced.calls.play.length,1,'idle moves are spaced out');
});
test('feeling ignored: after proactive speech goes unanswered LOOI gets offended, then backs off; any user activity resets',()=>{
  const r=rig(); r.d.nextIdle=Infinity; r.d._spoke(); r.c.t+=26000; r.d.tick(); assert.equal(r.d.ignored,1); assert.equal(r.calls.play.length,0);
  r.d._spoke(); r.c.t+=26000; r.d.tick(); assert.equal(r.d.ignored,2); assert.equal(r.ids().at(-1),'offended'); assert.equal(r.calls.say.length,1); assert.ok(r.mood.s.irritation>.2);
  const cap=r.proactive.cap(); r.d._spoke(); r.c.t+=26000; r.d.tick(); assert.equal(r.ids().at(-1),'sulk'); assert.ok(r.proactive.cap()<cap); assert.equal(r.d.ignored,0);
  const u=rig(); u.d._spoke(); u.d.userActive(); u.c.t+=60000; u.d.tick(); assert.equal(u.d.ignored,0);
});
test('break nudge: only after 90 min of continuous presence; absence resets the clock',()=>{
  const r=rig(); const see=()=>r.d.onVision({type:'tick'}); see(); r.c.t+=60*60000; see(); r.d.tick(); assert.ok(!r.ids().includes('stretch'));
  r.c.t+=31*60000; see(); r.d.tick(); assert.ok(r.ids().includes('stretch')); assert.match(r.calls.say.at(-1)[0],/Stretch break/);
  const a=rig(); a.S.person=true; a.d.onVision({type:'tick'}); a.c.t+=60*60000; a.S.person=false; a.d.onVision({type:'tick'}); a.c.t+=4*60000; a.d.onVision({type:'tick'}); assert.equal(a.d.presence.start,0);
  assert.equal(fmtAway(20*60000),'20 minutes'); assert.equal(fmtAway(90*60000),'1.5 hours');
});
