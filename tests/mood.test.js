import test from 'node:test'; import assert from 'node:assert/strict';
import {Mood} from '../js/persona/mood.js'; import {memStore} from './helpers.js';
const at=(h)=>new Date(2026,10,28,h).getTime();
test('mood: events move state, clamp, and labels follow',()=>{
  const c={t:at(12)}; const m=new Mood({now:()=>c.t});
  for(let i=0;i<8;i++) m.event('praise'); assert.equal(m.label(),'cheerful'); assert.ok(m.s.valence<=1);
  for(let i=0;i<10;i++) m.event('poke_many'); assert.equal(m.label(),'grumpy'); assert.ok(m.s.irritation<=1);
  m.event('nonsense'); assert.equal(m.rel.pokes,10);
});
test('mood: energy follows time of day; irritation cools; loneliness grows',()=>{
  const c={t:at(23)}; const m=new Mood({now:()=>c.t}); m.s.energy=.9; for(let i=0;i<60;i++){ c.t+=60000; m.tick(); } assert.ok(m.s.energy<.6,'night energy '+m.s.energy); assert.equal(m.energyLevel()==='high',false);
  m.s.energy=.5; m.s.irritation=.8; c.t+=10*60000; m.tick(); assert.ok(m.s.irritation<.2);
  const d={t:at(12)}; const k=new Mood({now:()=>d.t}); d.t+=2*3600000; k.tick(); assert.ok(k.s.social>.8); assert.equal(k.label(),'lonely');
});
test('mood: persists, tracks relationship + interests (not invented) and prompt line is honest',async()=>{
  const s=memStore(), c={t:at(12)}; const a=new Mood({store:s,now:()=>c.t}); await a.load(); assert.match(a.promptLine(),/just met/);
  for(let i=0;i<4;i++) a.like('animals'); assert.deepEqual(a.interests(),[]); a.like('animals'); assert.deepEqual(a.interests(),['animals']); a.event('speech'); await a.save();
  c.t+=3*864e5; const b=new Mood({store:s,now:()=>c.t}); await b.load(); assert.equal(b.rel.chats,1); assert.equal(b.daysKnown,3); assert.match(b.promptLine(),/known your owner 3 days/); assert.match(b.promptLine(),/into: animals/);
});
