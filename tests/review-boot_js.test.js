// Review fix for js/v5/boot.js:
//  1. env.say lines (the spoken "Please tap Yes or No" prompt, game-over, arbiter/battery/focus/sports lines) never fed v4's echo filter, so the mic heard them
//     as the user: an interim result barged in on LOOI's pending reply (turn++) and the final one was answered. boot now filters them before app.js sees them.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<!doctype html><body></body>',{url:'https://looi.example/'}); Object.assign(globalThis,{document:dom.window.document,window:dom.window}); try{ Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true}); }catch{}
const {sayEcho,bootV5}=await import('../js/v5/boot.js'); const {TAP}=await import('../js/plugins/manager.js'); const {bus}=await import('../js/core/bus.js');

// a stand-in for app.js voice.cb: speaking + 2+ words interim = barge-in; final = respond()
function appVoice(){ const v={speaking:false,heard:[],barged:0,answered:[]}; v.cb=(t,fin)=>{ v.heard.push([t,fin]); if(v.speaking){ if(!fin&&t.split(/\s+/).length<2) return; v.barged++; } if(fin) v.answered.push(t); }; return v; }
function sayRig(o={}){ const clock={t:1e6}, v=appVoice(); let finish; const env={mode:()=>o.mode||'awake',muted:()=>!!o.muted,said:[],say(t){ env.said.push(t); v.speaking=true; return new Promise(r=>{ finish=()=>{ v.speaking=false; r(); }; }); }};
  const e=sayEcho(env,v,o.skip,()=>clock.t); return {env,v,e,clock,finish:async()=>{ finish(); await new Promise(r=>setTimeout(r,0)); }}; }

test('fix 1: LOOI hearing its own env.say line is neither a barge-in nor a question; real speech still gets through',async()=>{
  const x=sayRig(); const p=x.env.say('Please tap Yes or No on the screen.','curious'); assert.equal(x.env.said.length,1,'the original say still runs');
  x.v.cb('please tap yes',false); x.v.cb('please tap yes or no on the screen',true); assert.equal(x.v.barged,0,'no self barge-in'); assert.deepEqual(x.v.answered,[],'LOOI does not answer its own sentence');
  x.v.cb('what time is it',false); assert.equal(x.v.barged,1,'the user can still barge in'); await x.finish(); await p;
  x.clock.t+=2000; x.v.cb('tap yes or no',true); assert.deepEqual(x.v.answered,[],'the 2.5 s tail after the line is covered too');
  x.v.cb('turn on the lights',true); assert.deepEqual(x.v.answered,['turn on the lights']);
  x.clock.t+=1000; x.v.cb('yes or no',true); assert.deepEqual(x.v.answered.at(-1),'yes or no','after the tail, the same words are the user again');
});
test('fix 1: stale words are forgotten; muted/off says are not tracked; a running game keeps its own guard; a say that never settles stops filtering after 30 s',async()=>{
  const x=sayRig(); x.env.say('Game over, I win!'); await x.finish(); x.clock.t+=5000; x.env.say('Your battery is low.'); x.v.cb('game over',true); assert.deepEqual(x.v.answered,['game over'],'an old line does not swallow new speech'); await x.finish();
  const m=sayRig({muted:true}); m.env.say('Please tap Yes or No on the screen.'); m.v.speaking=false; m.v.cb('yes or no',true); assert.deepEqual(m.v.answered,['yes or no']);
  const g=sayRig({skip:()=>true}); g.env.say('Rock, paper, scissors, shoot!'); g.v.cb('rock paper scissors',true); assert.deepEqual(g.v.answered,['rock paper scissors'],'games filter in app.js, unchanged');
  const s=sayRig(); s.env.say('Hello there friend'); s.clock.t+=31000; s.v.speaking=false; s.v.cb('hello there friend',true); assert.deepEqual(s.v.answered,['hello there friend']);
  const t=sayRig(); t.env.say=()=>{ throw new Error('tts'); }; const u=sayEcho(t.env,null,()=>false,()=>t.clock.t); assert.throws(()=>t.env.say('x'),/tts/); assert.equal(u.active(),true,'a throwing say still opens the 2.5 s tail only'); t.clock.t+=3000; assert.equal(u.active(),false);
});
test('fix 1 via bootV5: the spoken tap-only prompt is filtered from the mic, and the prompt is still spoken',async()=>{
  const {Tools}=await import('../js/brain/tools.js'), {ActionLog}=await import('../js/core/actionlog.js'), {freshStore}=await import('./helpers.js'), {Brain}=await import('../js/brain/ai.js'); const store=await freshStore();
  const tools=new Tools(new ActionLog(store)); let resolveConfirm; const ui={toast(){},dot(){},confirm:()=>new Promise(r=>{ resolveConfirm=r; }),answerConfirm:v=>{ resolveConfirm?.(v); return true; }};
  const v=appVoice(), said=[]; const director={env:{mode:()=>'awake',idle:()=>true,speaking:()=>v.speaking,muted:()=>false,toast(){},askEvent:async()=>'spoke',say:t=>{ said.push(t); v.speaking=true; return new Promise(r=>setTimeout(()=>{ v.speaking=false; r(); },20)); }}};
  const brain=new Brain({tools,memory:{forPrompt:async()=>[],line:()=>''},convo:{add:async()=>{},seed:async()=>[]},mood:null,key:()=>'k',model:()=>''});
  const vision={cb(){},start:async()=>{},describe:()=>'',stop(){}};
  const r=await bootV5({tools,brain,store,ui,bus,choreo:{idle:true,play:()=>({ok:true})},vision,director,voice:v,tasks:{todos:async()=>[],reminders:async()=>[]},face:{gaze(){}},mood:{},proactive:{decide:()=>({action:'drop'})}}); assert.ok(r);
  const p=ui.confirm(TAP+'Send this email?'); assert.match(said.at(-1),/tap Yes or No/i);
  v.cb('please tap yes',false); v.cb('please tap yes or no on the screen',true); assert.equal(v.barged,0); assert.deepEqual(v.answered,[]);
  v.cb('actually wait a second',false); assert.equal(v.barged,1,'the owner can still interrupt');
  resolveConfirm(true); await p; r.stop();
});
