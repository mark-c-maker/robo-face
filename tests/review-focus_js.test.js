// Review fix: the focus timer's Do-Not-Disturb must not outlive the session after a page reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import {memStore} from './helpers.js';
import {installFocus} from '../js/v5/focus.js';
import {Proactive} from '../js/persona/proactive.js';

const MIN=60000;
const timers={set:()=>0,clear:()=>{}};
async function boot(store,clock){
  const now=()=>clock.t, proactive=new Proactive({store,now}); await proactive.load(); proactive.cfg.quiet.on=false;
  const fo=installFocus({store,proactive,now,env:{mode:()=>'awake',muted:()=>false,camera:()=>false}},{timers}); await fo.ready;
  return {fo,proactive};
}

test('reload mid-session: the DND the focus timer set is cleared on the next load', async ()=>{
  const store=memStore(), clock={t:Date.UTC(2026,10,30,15)};
  const a=await boot(store,clock); await a.fo.start({minutes:120}); assert.equal(a.proactive.dndActive(),true);
  clock.t+=10*MIN;                                                       // page reloads 10 min in
  const b=await boot(store,clock);
  assert.equal(b.proactive.dndActive(),false,'DND from the lost session is gone');
  assert.equal(b.proactive.decide({pri:3,key:'rem'}).action,'speak','reminders speak again');
  assert.equal((await store.get('proactive')).dndUntil,0,'and it is saved');
  assert.equal(await store.get('focus_dnd',null),null,'record cleared');
  const c=await boot(store,clock); assert.equal(c.proactive.dndActive(),false);
});

test('reload: a DND the user had before the session is kept; one the user changed during it is not touched', async ()=>{
  const clock={t:Date.UTC(2026,10,30,15)};
  const s1=memStore(), a=await boot(s1,clock); await a.proactive.setDnd(30); const prev=a.proactive.cfg.dndUntil;
  await a.fo.start({minutes:120}); assert.equal(a.proactive.cfg.dndUntil,clock.t+120*MIN);
  clock.t+=5*MIN; const b=await boot(s1,clock); assert.equal(b.proactive.cfg.dndUntil,prev,'user DND restored');
  const s2=memStore(), c=await boot(s2,clock); await c.fo.start({minutes:60}); await c.proactive.setDnd(240); const user=c.proactive.cfg.dndUntil;
  clock.t+=5*MIN; const d=await boot(s2,clock); assert.equal(d.proactive.cfg.dndUntil,user,'user change kept');
  assert.equal(await s2.get('focus_dnd',null),null);
});

test('normal stop clears the record; a session started right after load is not wiped by the clean-up', async ()=>{
  const store=memStore(), clock={t:Date.UTC(2026,10,30,15)};
  const a=await boot(store,clock); await a.fo.start({minutes:25}); assert.ok(await store.get('focus_dnd',null));
  await a.fo.stop(); assert.equal(await store.get('focus_dnd',null),null); assert.equal(a.proactive.dndActive(),false);
  await a.fo.start({minutes:25});                                        // orphan record, then reload and start at once (no await on ready)
  const now=()=>clock.t, p=new Proactive({store,now}); await p.load(); p.cfg.quiet.on=false;
  const fo=installFocus({store,proactive:p,now},{timers}); await fo.start({minutes:40});
  assert.equal(p.cfg.dndUntil,clock.t+40*MIN,'new session DND set'); assert.deepEqual(await store.get('focus_dnd',null),{ours:clock.t+40*MIN,prev:0});
  await fo.stop(); assert.equal(p.dndActive(),false);
});
