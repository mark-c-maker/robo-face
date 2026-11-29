import test from 'node:test'; import assert from 'node:assert/strict';
import {Proactive,LEVELS} from '../js/persona/proactive.js';
const at=(h,m=0)=>new Date(2026,10,28,h,m).getTime(); const mk=(t)=>{ const c={t}; const p=new Proactive({now:()=>c.t}); return {p,c}; };
test('quiet hours wrap past midnight and can be turned off',()=>{
  const {p}=mk(at(12)); const q=h=>p.inQuietHours(new Date(2026,10,28,h));
  assert.equal(q(23),true); assert.equal(q(3),true); assert.equal(q(7),false); assert.equal(q(12),false); assert.equal(q(22),true);
  p.cfg.quiet.on=false; assert.equal(q(23),false); p.cfg.quiet={on:true,from:'13:00',to:'15:00'}; assert.equal(q(14),true); assert.equal(q(16),false);
});
test('decide: normal daytime speaks; quiet hours + DND suppress (emote for pri>=2 or emote flag); critical bypasses quiet hours but not DND voice',()=>{
  const {p,c}=mk(at(12)); assert.equal(p.decide({key:'a',pri:2}).action,'speak');
  c.t=at(23); assert.deepEqual(p.decide({key:'b',pri:2}),{action:'emote',reason:'quiet-hours'}); assert.equal(p.decide({key:'c',pri:1}).action,'drop'); assert.equal(p.decide({key:'d',pri:1,emote:true}).action,'emote');
  assert.equal(p.decide({key:'r',pri:3}).action,'speak');
  c.t=at(12,30); p.cfg.dndUntil=c.t+3600000; assert.equal(p.decide({key:'e',pri:2}).reason,'dnd'); assert.equal(p.decide({key:'e2',pri:1}).action,'drop'); assert.deepEqual(p.decide({key:'r2',pri:3}),{action:'emote',reason:'dnd'});
  c.t+=3600001; assert.equal(p.dndActive(),false);
});
test('decide: per-key cooldown, min gap, activity levels',async()=>{
  const {p,c}=mk(at(12)); assert.equal(p.decide({key:'k',pri:2,cd:600000}).action,'speak');
  c.t+=60000; assert.equal(p.decide({key:'k',pri:2,cd:600000}).reason,'cooldown'); assert.equal(p.decide({key:'other',pri:2}).action,'speak');
  c.t+=10000; assert.equal(p.decide({key:'z',pri:2}).reason,'min-gap');
  const q=mk(at(12)); q.p.cfg.level='quiet'; assert.equal(q.p.decide({key:'low',pri:1}).reason,'activity-level'); assert.equal(q.p.decide({key:'norm',pri:2}).action,'speak');
  const ch=mk(at(12)); await ch.p.setLevel('chatty'); assert.equal(ch.p.decide({key:'amb',pri:0}).action,'speak');
});
test('interruption budget: small burst, then steady refill; low priorities need more headroom',()=>{
  const {p,c}=mk(at(12)); p.cfg.level='chatty'; p.tokens=p.cap(); assert.equal(p.cap(),4); let spoken=0;
  for(let i=0;i<6;i++){ if(p.decide({key:'k'+i,pri:2}).action==='speak') spoken++; c.t+=46000; }   // 6 attempts in ~4.6 min
  assert.equal(spoken,4,'burst limited to capacity, got '+spoken);                       // not 8, not 12
  assert.equal(p.decide({key:'x',pri:2}).reason,'budget'); c.t+=5*60000; assert.equal(p.decide({key:'y',pri:2}).action,'speak');   // ~1 refilled per 5 min at 12/h
  // sustained: over 2 simulated hours it can never exceed burst + rate*time
  const q=mk(at(12)); q.p.cfg.level='normal'; q.p.tokens=q.p.cap(); let n=0; const t0=q.c.t;
  for(let i=0;i<160;i++){ if(q.p.decide({key:'s'+i,pri:2}).action==='speak') n++; q.c.t+=46000; if(q.c.t-t0>=2*3600000) break; }
  assert.ok(n<=2+12+1&&n>=10,'sustained '+n);
  const l=mk(at(12)); l.p.tokens=1.5; assert.equal(l.p.decide({key:'low',pri:1}).reason,'budget'); assert.equal(l.p.decide({key:'norm',pri:2}).action,'speak');
});
test('backOff halves the budget; setLevel/setDnd/setQuiet validate and persist',async()=>{
  const {p,c}=mk(at(12)); const full=p.cap(); p.backOff(); assert.equal(p.cap(),full/2); c.t+=2*3600000+1; assert.equal(p.cap(),full);
  await p.setLevel('bogus'); assert.equal(p.cfg.level,'normal'); await p.setLevel('quiet'); assert.equal(p.cfg.level,'quiet');
  await p.setDnd(30); assert.equal(p.dndActive(),true); await p.setDnd(0); assert.equal(p.dndActive(),false);
  const {memStore}=await import('./helpers.js'); const s=memStore(); const a=new Proactive({store:s}); await a.setLevel('chatty'); await a.setQuiet({from:'21:00'}); const b=new Proactive({store:s}); await b.load(); assert.equal(b.cfg.level,'chatty'); assert.equal(b.cfg.quiet.from,'21:00'); assert.equal(b.cfg.quiet.to,'07:00');
});
