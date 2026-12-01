// Review fix: reactions.js speaks unprompted only through the arbiter (contract rule 8) and shares the HA away-lights key.
import test from 'node:test'; import assert from 'node:assert/strict';
import {wireReactions} from '../js/v5/reactions.js';
import {Arbiter} from '../js/persona/arbiter.js';

const noTimers={set:()=>0,clear(){}};
function rig(o={}){
  const clock={t:5e6}, played=[], toasts=[], said=[], asked=[], decided=[];
  const env={mode:()=>o.mode||'awake',idle:()=>true,speaking:()=>false,busy:()=>false,muted:()=>!!o.muted,
    toast:(m,a)=>toasts.push([m,a]),say:async(t,e)=>{ said.push([t,e]); },askEvent:async(t,l)=>{ asked.push([t,l]); return 'spoke'; }};
  const choreo={idle:true,play:(id,opts)=>{ played.push([id,opts]); return {ok:true}; }};
  const proactive={decide:d=>{ decided.push(d); return {action:'speak',reason:'ok'}; }};
  const arbiter=o.arbiter===false?null:new Arbiter({proactive,env,choreo,now:()=>clock.t,timers:noTimers,doc:null});
  if(arbiter&&o.context) Object.assign(arbiter.context,o.context);
  if(arbiter&&o.weights) Object.assign(arbiter.weights,o.weights);
  const ha={api:{lightsOn:async()=>['Desk Lamp'],allOff:async()=>({ok:true})}};
  const pm={get:id=>id==='homeassistant'?ha:null,precheck:()=>null,note(){},connect:async()=>({ok:true})};
  const subs=new Map(), bus={on:(t,f)=>{ subs.set(t,f); return ()=>subs.delete(t); }};
  const R=wireReactions({bus,choreo,pm,env,proactive,mood:{},face:{gaze(){}},arbiter,now:()=>clock.t,rng:()=>0,hour:()=>14});
  return {R,arbiter,clock,played,toasts,said,asked,decided};
}
const held={type:'held_up',cat:'drink',label:'bottle'};

test('onScene: held-up speech goes through the arbiter (ask + label, social, 5 min cooldown)',()=>{
  const x=rig(); x.R.onScene(held);
  assert.equal(x.played[0][0],'doubletake');
  assert.equal(x.asked.length,1); assert.match(x.asked[0][0],/holding a bottle up to your camera/); assert.equal(x.asked[0][1],'they are holding a bottle up to your camera');
  const l=x.arbiter.log.at(-1); assert.equal(l.action,'speak'); assert.equal(l.cat,'social'); assert.equal(l.key,'scene:held_upbottle');
  x.clock.t+=7000; x.R.onScene(held); assert.equal(x.asked.length,1,'same key within 5 min is not said again'); assert.equal(x.arbiter.log.at(-1).reason,'mentioned');
});
test('onScene: music playing, mic music, a game, or social weight 0 keep it to the face (no askEvent)',()=>{
  for(const [o,why] of [[{context:{musicPlaying:true}},'music'],[{context:{micMusic:true}},'music'],[{context:{gameActive:true}},'game'],[{weights:{social:0}},'category-off']]){
    const x=rig(o); x.R.onScene({type:'vanished',cat:'device',label:'laptop'});
    assert.equal(x.played[0][0],'confused','the face still reacts to what really happened');
    assert.equal(x.asked.length,0,why); assert.match(x.arbiter.log.at(-1).reason,new RegExp(why));
  }
});
test('onLeave: offer toast stays, the spoken line goes through the arbiter with the HA key',async()=>{
  const x=rig(); await x.R.onLeave();
  assert.equal(x.toasts.length,1); assert.match(x.toasts[0][0],/1 light\(s\) still on: Desk Lamp/); assert.equal(x.toasts[0][1].label,'Turn off');
  assert.deepEqual(x.said,[['Hey, you left some lights on. Want them off?','curious']]);
  const l=x.arbiter.log.at(-1); assert.equal(l.key,'ha:lights-nobody'); assert.equal(l.action,'speak');
  assert.equal(x.decided.at(-1).key,'ha:lights-nobody','v4 proactive.decide still runs, via the arbiter');
  // the HA feature's own away offer (same key) within 30 min is not spoken a second time
  x.clock.t+=29*60000; const r=x.arbiter.offer({cat:'social',key:'ha:lights-nobody',importance:.4,text:'Nobody has been around for a while and some lights are still on.',cd:30*60000});
  assert.equal(r.action,'drop'); assert.equal(r.reason,'mentioned'); assert.equal(x.said.length,1);
});
test('onLeave: music, game, Me-tab weight 0 and mute silence the line; the toast (the approval button) still shows',async()=>{
  for(const o of [{context:{musicPlaying:true}},{context:{gameActive:true}},{weights:{social:0}},{muted:true}]){
    const x=rig(o); await x.R.onLeave(); assert.equal(x.toasts.length,1); assert.equal(x.said.length,0,JSON.stringify(o));
  }
});
test('without an arbiter the v4 proactive path is unchanged',async()=>{
  const x=rig({arbiter:false}); x.R.onScene(held); assert.equal(x.asked.length,1); assert.equal(x.decided[0].key,'scene:held_upbottle');
  await x.R.onLeave(); assert.equal(x.said.length,1); assert.equal(x.decided.at(-1).key,'lights-away');
  const m=rig({arbiter:false,muted:true}); await m.R.onLeave(); assert.equal(m.said.length,0);
});
