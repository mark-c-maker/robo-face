import test from 'node:test'; import assert from 'node:assert/strict';
import {Director} from '../js/persona/director.js'; import {Proactive} from '../js/persona/proactive.js'; import {Mood} from '../js/persona/mood.js'; import {buildRegistry} from '../js/anim/registry.js';
const at=(h,m=0)=>new Date(2026,10,28,h,m).getTime();
function rig({game,useGlobal=false}={}){
  const c={t:at(12)}, S={mode:'awake',idle:true,game:!!game}, calls={play:[],say:[],ask:[]};
  const choreo={reg:buildRegistry(),idle:true,play:(id,o)=>{ calls.play.push([id,o||{}]); return {ok:true}; }};
  const proactive=new Proactive({now:()=>c.t}), mood=new Mood({now:()=>c.t}); proactive.cfg.aiChatter=true; // these tests cover chatty mode (Me tab); the quiet-helper default is tested in helper.test.js
  const env={mode:()=>S.mode,busy:()=>false,speaking:()=>false,idle:()=>S.idle,muted:()=>false,camera:()=>true,personVisible:()=>true,
    wake(){},say:(t,m)=>{ calls.say.push([t,m]); },toast(){},askEvent:async(t,l)=>{ calls.ask.push([t,l]); return 'spoke'; }};
  const o={choreo,proactive,mood,env,now:()=>c.t,rng:()=>0}; if(!useGlobal) o.gameActive=()=>S.game;
  const d=new Director(o); return {d,c,S,calls,ids:()=>calls.play.map(p=>p[0])};
}
const flush=()=>new Promise(r=>setTimeout(r,5));
test('during a game: no idle moves between throws; they resume when the game ends',()=>{
  const r=rig({game:true}); r.c.t+=10000; r.d.tick(); r.c.t+=60000; r.d.tick(); assert.deepEqual(r.ids(),[]);
  r.S.game=false; r.d.tick(); assert.equal(r.ids().length,1,'idle move after the game');
});
test('during a game: being ignored never plays offended/sulk or speaks',()=>{
  const r=rig({game:true}); r.c.t+=10000; r.d.tick(); r.d.ignored=1; r.d.awaitReply=r.c.t; r.c.t+=26000; r.d.tick();
  assert.equal(r.d.ignored,2); assert.deepEqual(r.ids(),[]); assert.equal(r.calls.say.length,0);
});
test('during a game: object/arrive/gesture/dark/crowd are dropped; tick and leave still work',async()=>{
  const r=rig({game:true});
  r.d.onVision({type:'object',label:'cup',first:true}); r.d.onVision({type:'gesture',name:'Thumb_Up'}); r.d.onVision({type:'dark'}); r.d.onVision({type:'crowd'});
  await r.d.onVision({type:'arrive'}); await flush();
  assert.deepEqual(r.ids(),[]); assert.equal(r.calls.ask.length,0);
  r.d.onVision({type:'tick'}); assert.ok(r.d.presence.start>0,'presence still tracked');
  r.d.onVision({type:'leave'}); assert.equal(r.d.leftAt,r.c.t); assert.deepEqual(r.ids(),['goodbye']);
  r.S.game=false; r.c.t+=10000; r.d.onVision({type:'object',label:'cup',first:true}); await flush(); assert.ok(r.ids().includes('obj.cup')); assert.equal(r.calls.ask.length,1);
});
test('default game check reads the v5 games feature from globalThis.__looi5 and tolerates its absence',()=>{
  const prev=globalThis.__looi5;
  try{
    delete globalThis.__looi5; const a=rig({useGlobal:true}); a.c.t+=10000; a.d.tick(); assert.equal(a.ids().length,1,'no v5: v4 behaviour');
    globalThis.__looi5={games:{active:true}}; const b=rig({useGlobal:true}); b.c.t+=10000; b.d.tick(); assert.deepEqual(b.ids(),[]);
    globalThis.__looi5.games.active=false; b.d.tick(); assert.equal(b.ids().length,1);
  }finally{ if(prev===undefined) delete globalThis.__looi5; else globalThis.__looi5=prev; }
});
