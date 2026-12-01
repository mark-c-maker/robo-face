// Review fix: v4's auto-sleep timer must not put LOOI to sleep in the middle of a gesture game,
// and sleep()/micOff() must end a running game so it never runs on a sleeping face.
// app.js is the DOM composition root (top-level await, document.*), so the relevant lines are lifted from the source and run against stubs.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const SRC=fs.readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
const line=re=>{ const m=SRC.match(re); assert.ok(m,'app.js still contains '+re); return m[0]; };
const PARTS=[
  line(/^const hold=.*$/m),
  line(/^const endGame=.*$/m),
  line(/^function sleep\(auto=false\)\{[^\n]*\n[^\n]*\}\s*$/m),
  line(/^function micOff\(\)\{.*$/m),
  line(/^setInterval\(\(\)=>\{.*$/m),
].join('\n');

function rig({active=false,deadline=0}={}){
  const log=[], S={mode:'awake',busy:false,deadline,tick:null,now:100000};
  const games={stopped:[],active,stop(r){ this.stopped.push(r); this.active=false; return {ok:true}; }};
  const g={__looi5:{games}};
  const stub=n=>(...a)=>log.push([n,...a]);
  const env={choreo:{stop:stub('choreo.stop'),play:stub('choreo.play')},anim:{stop:stub('anim.stop')},
    voice:{speaking:false,stopSpeaking:stub('voice.stopSpeaking'),stop:stub('voice.stop')},face:{setTalking(){},setState:stub('face')},
    ui:{confirmPending:false},status(){},caption(){},uiBtn(){},
    Date:{now:()=>S.now},setInterval:f=>{ S.tick=f; },globalThis:g};
  const body=`let mode=S.mode, busy=S.busy, turn=0, deadline=S.deadline;\n${PARTS}\n`+
    `return {get mode(){return mode;}, set mode(v){mode=v;}, get deadline(){return deadline;}, sleep, micOff, hold};`;
  const api=new Function('S',...Object.keys(env),body)(S,...Object.values(env));
  return {S,api,games,log};
}

test('auto-sleep: a running game keeps refreshing the deadline, so the timer never sleeps LOOI mid-game',()=>{
  const r=rig({active:true,deadline:0});   // deadline long passed, awake, not busy, not speaking (a silent game gap)
  for(let i=0;i<40;i++){ r.S.now+=500; r.S.tick(); }   // 20 s of game time
  assert.equal(r.api.mode,'awake'); assert.deepEqual(r.games.stopped,[]);
  assert.ok(!r.log.some(([n,id])=>n==='choreo.play'&&id==='fallasleep'),'no fallasleep move during the game');
});
test('auto-sleep: after the game ends LOOI gets 10 s of grace, then sleeps as before',()=>{
  const r=rig({active:true,deadline:0});
  r.S.now+=500; r.S.tick(); r.games.active=false;          // game ends right after this tick
  for(let t=0;t<9500;t+=500){ r.S.now+=500; r.S.tick(); }  // ~9.5 s later: still awake (end-of-game line not cut off)
  assert.equal(r.api.mode,'awake');
  r.S.now+=1000; r.S.tick();
  assert.equal(r.api.mode,'asleep');
  assert.ok(r.log.some(([n,id])=>n==='choreo.play'&&id==='fallasleep'));
});
test('auto-sleep: with no game the v4 behaviour is unchanged',()=>{
  const r=rig({active:false,deadline:0}); r.S.now+=500; r.S.tick(); assert.equal(r.api.mode,'asleep'); assert.deepEqual(r.games.stopped,[]);
});
test('sleep() (Sleep button / auto) ends a running game before the face goes to sleep',()=>{
  const r=rig({active:true}); r.api.sleep(); assert.deepEqual(r.games.stopped,['quit']); assert.equal(r.api.mode,'asleep');
});
test('micOff() ends a running game',()=>{
  const r=rig({active:true}); r.api.micOff(); assert.deepEqual(r.games.stopped,['quit']); assert.equal(r.api.mode,'off');
});
test('sleep()/micOff() with no game do not call games.stop, and a throwing games.stop never breaks sleep',()=>{
  const r=rig({active:false}); r.api.sleep(); r.api.micOff(); assert.deepEqual(r.games.stopped,[]);
  const t=rig({active:true}); t.games.stop=()=>{ throw new Error('boom'); }; t.api.sleep(); assert.equal(t.api.mode,'asleep');
});
