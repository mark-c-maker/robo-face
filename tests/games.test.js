// Gesture games: pure state machines (RPS scoring, commit-before-capture, stable frames, Simon tricks/levels/window) and the controller
// driven by a hand-made fake clock + fake VisionTap. Mocked: camera frames (we feed {name,score} like tap.gesture), voice, face moves, store.
// Real: all game logic, the plugin tools through the real Tools/Router/Plugins rig, and the overlay/tab DOM in jsdom.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {memStore} from './helpers.js'; import {rig5} from './rig5.js';
import {Bus} from '../js/core/bus.js';
import {rpsOutcome,Stable,RpsRound,RpsMatch,MOVES,RPS,SimonRound,SimonGame,SIMON,windowMs,TRICK_FROM,installGames,QUIT,cryptoRng} from '../js/v5/games.js';
import {createOverlay,installGamesTab} from '../js/ui/games.js';

const G=(name,score=.9)=>name?{name,score}:null;
const seq=(...v)=>{ let i=0; return ()=>v[Math.min(i++,v.length-1)]; };
const flush=async()=>{ for(let i=0;i<30;i++) await Promise.resolve(); };
function clock(){ let t=1e6, q=[], id=0; const c={now:()=>t,
  set(fn,ms){ q.push({id:++id,at:t+Math.max(0,ms|0),fn}); return id; }, clear(i){ q=q.filter(x=>x.id!==i); },
  async advance(ms){ const end=t+ms; for(;;){ await flush(); q.sort((a,b)=>a.at-b.at||a.id-b.id); const n=q[0]; if(!n||n.at>end) break; q.shift(); t=n.at; n.fn(); } t=end; await flush(); },
  pending:()=>q.length}; return c; }
function fakeTap(){ const subs=new Set(); return {gesture:null,on(fn){ subs.add(fn); return ()=>subs.delete(fn); },get subs(){ return subs.size; },frame(g){ this.gesture=g; for(const f of [...subs]) f(this); }}; }
// a frame every `ms` for `n` frames while the clock advances (the vision loop at 150 ms)
async function hold(ck,tap,g,n,ms=150){ for(let i=0;i<n;i++){ tap.frame(g); await ck.advance(ms); } }
function rig({on=true,muted=false,known=[],startCamera,rng}={}){
  const dom=new JSDOM('<!doctype html><body></body>'), doc=dom.window.document, ck=clock(), tap=fakeTap(), bus=new Bus(), store=memStore();
  const said=[], plays=[], sfx=[], flags={}, notes=[], events=[]; let mute=muted;
  bus.on('*',(d,t)=>{ if(t.startsWith('game:')) events.push([t,d]); });
  const F={bus,store,tap,now:ck.now,vision:{on,interval:280},arbiter:{set:(k,v)=>{ flags[k]=v; }},profile:{note:(k,d)=>notes.push([k,d])},
    choreo:{play:(id,o)=>{ plays.push(id); return known.includes(id)?{ok:true}:{ok:false,reason:'unknown'}; }},
    env:{muted:()=>mute,say:t=>{ said.push(t); return Promise.resolve(); },speaking:()=>false,mode:()=>'awake'},sfx:{play:n=>sfx.push(n)},voice:{stopSpeaking(){ said.push('<cut>'); }},
    startCamera};
  const api=installGames(F,{doc,timers:ck,rng:rng||seq(0),tab:false});
  return {F,api,ck,tap,doc,said,plays,sfx,flags,notes,events,store,setMute:v=>{ mute=v; },ov:()=>doc.getElementById('gameov')};
}
const txt=(doc,sel)=>doc.querySelector(sel)?.textContent||'';

// ---------- pure logic ----------
test('RPS scoring table: all 9 combinations (player side)',()=>{
  const want={rock:{rock:'tie',paper:'lose',scissors:'win'},paper:{rock:'win',paper:'tie',scissors:'lose'},scissors:{rock:'lose',paper:'win',scissors:'tie'}};
  let n=0; for(const y of MOVES) for(const l of MOVES){ assert.equal(rpsOutcome(y,l),want[y][l],`${y} vs ${l}`); n++; } assert.equal(n,9);
  assert.deepEqual(RPS,{Closed_Fist:'rock',Open_Palm:'paper',Victory:'scissors'});
  for(let i=0;i<50;i++){ const x=cryptoRng(); assert.ok(x>=0&&x<1); }
});
test('stable-frame rule: same gesture, score ≥ .6, on 3 consecutive frames; ambiguous / None / no hand / a different gesture break the run',()=>{
  const s=new Stable();
  assert.equal(s.feed(G('Victory')),null); assert.equal(s.feed(G('Victory')),null); assert.equal(s.feed(G('Victory')),'Victory'); assert.equal(s.feed(G('Victory')),'Victory');
  s.reset(); s.feed(G('Victory')); s.feed(G('Victory')); assert.equal(s.feed(G('Victory',.59)),null,'low score breaks'); assert.equal(s.feed(G('Victory')),null); assert.equal(s.feed(G('Victory')),null); assert.equal(s.feed(G('Victory')),'Victory');
  s.reset(); s.feed(G('Closed_Fist')); s.feed(G('Closed_Fist')); assert.equal(s.feed(null),null); s.feed(G('Closed_Fist')); s.feed(G('Closed_Fist')); assert.equal(s.feed(G('None')),null);
  s.reset(); s.feed(G('Closed_Fist')); s.feed(G('Closed_Fist')); assert.equal(s.feed(G('Open_Palm')),null,'switching restarts'); assert.equal(s.frames,3);
  assert.equal(s.feed(G('Open_Palm',.6)),null); assert.equal(s.feed(G('Open_Palm',.6)),'Open_Palm','exactly .6 counts');
});
test('RPS: LOOI\'s move is drawn at construction (before countdown and capture), read-only, and independent of your throw',()=>{
  let calls=0; const rng=()=>{ calls++; return .5; };       // .5 -> paper
  const rd=new RpsRound({rng}); assert.equal(calls,1); assert.equal(rd.looi,'paper');
  assert.throws(()=>{ rd.looi='rock'; },TypeError); assert.equal(Object.keys(rd).includes('looi'),false,'not enumerable: not leaked by a JSON dump of the round');
  rd.start(0); rd.tick(1500); for(let i=0;i<3;i++) rd.frame(G('Victory'),1600+i*150); assert.equal(calls,1,'no new draw after seeing your hand'); assert.equal(rd.result.looi,'paper'); assert.equal(rd.result.outcome,'win');
  for(const [g,you] of Object.entries(RPS)){ const r=new RpsRound({rng:()=>.1}).start(0); r.tick(1500); let e; for(let i=0;i<3;i++) e=r.frame(G(g),1500+i*100)||e; assert.equal(e.looi,'rock'); assert.equal(e.you,you); }
});
test('RPS round timeline: Rock/Paper/Scissors beats, Shoot, frames before Shoot ignored, 1.6 s capture, first clear throw locks, unclear on timeout',()=>{
  const rd=new RpsRound({rng:()=>0,beat:500,capture:1600}).start(0);
  assert.deepEqual(rd.tick(0).map(e=>e.word),['Rock…']); assert.equal(rd.due(),500);
  for(let i=0;i<5;i++) assert.equal(rd.frame(G('Closed_Fist'),100+i),null,'held before shoot: not judged');
  assert.deepEqual(rd.tick(1000).map(e=>e.word),['Paper…','Scissors…']); assert.equal(rd.due(),1500);
  assert.deepEqual(rd.tick(1500).map(e=>e.type),['shoot']); assert.equal(rd.due(),3100);
  assert.equal(rd.frame(G('Thumb_Up'),1600),null); rd.frame(G('Thumb_Up'),1700); assert.equal(rd.frame(G('Thumb_Up'),1800),null,'non-RPS gesture ignored');
  rd.frame(G('Closed_Fist'),1900); rd.frame(G('Closed_Fist'),2000); const e=rd.frame(G('Closed_Fist'),2100);
  assert.deepEqual(e,{type:'result',you:'rock',looi:'rock',outcome:'tie'}); assert.equal(rd.frame(G('Open_Palm'),2200),null,'locked: cannot switch later');
  const u=new RpsRound({rng:()=>0}).start(0); u.tick(1500); u.frame(G('Victory'),1600); u.frame(G('Victory'),1700);
  assert.equal(u.frame(G('Victory'),3200),null,'frame after the window closed does not count'); const out=u.tick(3100); assert.equal(out.at(-1).type,'unclear'); assert.equal(out.at(-1).looi,undefined,'LOOI\'s move is not revealed for an unclear throw');
});
test('RPS match: streak (ties keep it), best-of-3 ends at 2 wins, three unclear throws in a row give up, unclear scores nothing',()=>{
  const m=new RpsMatch({rounds:3,bestStreak:1});
  assert.deepEqual(m.record({type:'unclear'}),{replay:true,over:false}); assert.deepEqual(m.score,{you:0,looi:0,ties:0,streak:0});
  let r=m.record({type:'result',outcome:'win'}); assert.equal(r.newBest,false); r=m.record({type:'result',outcome:'tie'}); assert.equal(m.streak,1);
  r=m.record({type:'result',outcome:'win'}); assert.equal(m.streak,2); assert.equal(r.newBest,true); assert.equal(r.over,true); assert.equal(r.winner,'you');
  const e=new RpsMatch(); e.record({type:'result',outcome:'win'}); e.record({type:'result',outcome:'lose'}); assert.equal(e.streak,0); assert.equal(e.record({type:'result',outcome:'lose'}).over,false,'endless');
  const u=new RpsMatch(); u.record({type:'unclear'}); u.record({type:'unclear'}); assert.equal(u.record({type:'unclear'}).over,true); u.unclearRun=2; u.record({type:'result',outcome:'tie'}); assert.equal(u.unclearRun,0);
});
test('Simon window: 4 s at level 1, −0.25 s per level, floor 1.5 s',()=>{
  assert.deepEqual([1,2,3,4,5,10,11,12,20].map(windowMs),[4000,3750,3500,3250,3000,1750,1500,1500,1500]);
});
test('Simon round: "Simon says" + gesture = pass; too slow = fail; other gestures neither; trick: doing it = fail, neutral/other = pass; no camera frames = replay',()=>{
  const n=new SimonRound({g:'Thumb_Up',say:'Thumbs up',window:2000}); assert.equal(n.text,'Simon says: thumbs up!');
  n.frame(G('Thumb_Up'),0); n.frame(G('Thumb_Up'),100); const p=n.frame(G('Thumb_Up'),200); assert.equal(p.outcome,'pass','frames while the instruction is shown count');
  const s=new SimonRound({g:'Thumb_Up',say:'Thumbs up',window:2000}).open(0); for(let i=0;i<6;i++) assert.equal(s.frame(G('Victory'),i*100),null,'wrong gesture is not a fail by itself');
  s.frame(G('Thumb_Up',.5),700); s.frame(G('Thumb_Up',.5),800); assert.equal(s.frame(G('Thumb_Up',.5),900),null,'low confidence never counts');
  assert.equal(s.tick(1999),null); assert.deepEqual([s.tick(2000).outcome,s.result.why],['fail','slow']);
  const t=new SimonRound({g:'Closed_Fist',say:'Make a fist',trick:true,window:2000}); assert.equal(t.text,'Make a fist!'); t.open(0);
  t.frame(G('Closed_Fist'),0); t.frame(G('Closed_Fist'),100); assert.deepEqual([t.frame(G('Closed_Fist'),200).outcome,t.result.why],['fail','trick']);
  const t2=new SimonRound({g:'Closed_Fist',say:'Make a fist',trick:true,window:2000}).open(0); t2.frame(null,0); t2.frame(G('Open_Palm'),100); t2.frame(G('Open_Palm'),200); t2.frame(G('Open_Palm'),300);
  t2.frame(G('Closed_Fist'),400); t2.frame(G('Closed_Fist'),500); assert.equal(t2.tick(2000).outcome,'pass','a flicker of 2 frames is not doing it');
  const z=new SimonRound({g:'Victory',say:'Peace sign',window:1500}).open(0); assert.equal(z.tick(1500).outcome,'replay');
  const zt=new SimonRound({g:'Victory',say:'Peace sign',trick:true,window:1500}).open(0); assert.equal(zt.tick(1500).outcome,'replay','trick with no frames is not a free pass');
});
test('Simon game: level every 3 passes, tricks only from level 4, target never repeats the previous one, 3 lives, best tracked',()=>{
  const g=new SimonGame({rng:()=>0,best:4});               // rng 0: trick roll always "yes" once allowed
  let prev=null; for(let i=0;i<9;i++){ const r=g.next(); assert.notEqual(r.g,prev); prev=r.g; assert.equal(r.trick,g.level>=TRICK_FROM); assert.equal(r.window,windowMs(g.level));
    const x=g.record({outcome:'pass'}); assert.equal(x.levelUp,(i+1)%3===0); }
  assert.equal(g.level,4); assert.equal(g.score,9); assert.equal(g.best,9); assert.equal(g.bestLevel,4); assert.equal(g.next().trick,true);
  const g2=new SimonGame({rng:()=>.99}); for(let i=0;i<20;i++){ g2.level=1+(i%8); assert.equal(g2.next().trick,false,'roll above trickP'); }
  assert.ok(SIMON.every(s=>['Pointing_Up','Thumb_Up','Thumb_Down','Closed_Fist','Open_Palm','Victory','ILoveYou'].includes(s.g)));
  const l=new SimonGame(); assert.equal(l.record({outcome:'fail'}).over,false); l.record({outcome:'fail'}); assert.equal(l.record({outcome:'fail'}).over,true);
  const rp=new SimonGame(); rp.record({outcome:'replay'}); rp.record({outcome:'replay'}); assert.equal(rp.record({outcome:'replay'}).over,true); assert.equal(rp.lives,3,'replays cost no life');
});
test('QUIT words',()=>{ for(const t of ['stop','Quit!','ok stop the game','end the game','I\'m done','enough']) assert.match(t,QUIT); for(const t of ['rock','paper','what time is it','again']) assert.doesNotMatch(t,QUIT); });

// ---------- controller ----------
test('RPS end to end: snappy frames + gameActive while playing, countdown overlay + beeps, both moves revealed at once, score/streak, reaction with fallback, best streak persisted',async()=>{
  const R=rig({known:['sulk','smug','shrug','excited'],rng:seq(.9)});         // .9 -> LOOI throws scissors
  const r=await R.api.start('rps',{rounds:3}); assert.equal(r.ok,true); assert.equal(R.api.active,true); assert.equal(R.api.game,'rps');
  assert.equal(R.F.vision.interval,150); assert.equal(R.flags.gameActive,true); assert.equal(R.events[0][0],'game:start'); assert.equal(R.tap.subs,1);
  assert.match(R.said[0],/best of 3/); await R.ck.advance(400);                            // intro + 400 ms
  assert.ok(R.sfx.includes('countdown')); assert.equal(txt(R.doc,'.gm-big'),'Rock…'); assert.ok(R.said.includes('Rock, paper, scissors, shoot!'));
  assert.equal(R.ov().querySelector('.gm-reveal').hidden,true);
  await R.ck.advance(500); assert.equal(txt(R.doc,'.gm-big'),'Paper…'); await R.ck.advance(500); assert.equal(txt(R.doc,'.gm-big'),'Scissors…');
  await R.ck.advance(500); assert.equal(txt(R.doc,'.gm-big'),'Shoot!'); assert.equal(R.ov().querySelector('.gm-reveal').hidden,true,'nothing revealed before your throw');
  await hold(R.ck,R.tap,G('Closed_Fist'),3);
  const rv=R.ov().querySelector('.gm-reveal'); assert.equal(rv.hidden,false); const emo=[...rv.querySelectorAll('.gm-emo')].map(e=>e.textContent); assert.deepEqual(emo,['✊','✌️'],'yours and LOOI\'s together');
  assert.equal(rv.dataset.outcome,'win'); assert.match(txt(R.doc,'.gm-msg'),/Rock beats scissors\. You win!/); assert.match(txt(R.doc,'.gm-score'),/You 1 · LOOI 0/);
  assert.ok(R.plays.includes('rps_lose')&&R.plays.includes('sulk'),'v5 id tried first, v4 fallback when unknown');
  assert.equal((await R.store.get('games')).rps.won,1); assert.equal((await R.store.get('games')).rps.bestStreak,1);
  // second throw: also a win -> best of 3 over
  await R.ck.advance(2600+400); await R.ck.advance(1500); await hold(R.ck,R.tap,G('Closed_Fist'),3);
  assert.match(txt(R.doc,'.gm-msg'),/You win! New best streak!/); assert.equal(R.api.active,true,'the reveal stays up before the match summary'); await R.ck.advance(2600);
  assert.equal(R.api.active,false,'match over at 2 wins'); assert.equal(R.F.vision.interval,280); assert.equal(R.flags.gameActive,false); assert.equal(R.tap.subs,0);
  const end=R.events.find(e=>e[0]==='game:end')[1]; assert.deepEqual([end.game,end.you,end.looi,end.winner,end.reason],['rps',2,0,'you','match']);
  assert.deepEqual(R.notes[0],['game',{game:'rps',result:{you:2,looi:0,ties:0,streak:2,rounds:3,bestStreak:2,winner:'you',reason:'match'}}]);
  assert.equal((await R.store.get('games')).rps.bestStreak,2); assert.match(txt(R.doc,'.gm-msg'),/You won the match 2 to 0/);
  assert.ok([...R.ov().querySelectorAll('.gm-acts button')].some(b=>b.textContent==='Play again'));
  const R2=rig(); await R.api.ready; await R2.store.set('games',await R.store.get('games')); // persisted best is loaded by a fresh install
  const api2=installGames({...R2.F,store:R.store},{doc:R2.doc,timers:R2.ck,tab:false}); await api2.ready; assert.equal(api2.stats().rps.bestStreak,2);
});
test('RPS unclear: no clear hand in the 1.6 s window -> "couldn\'t see your hand clearly", no point, replay; 3 in a row ends the game',async()=>{
  const R=rig(); await R.api.start('rps'); await R.ck.advance(400+1500);
  await hold(R.ck,R.tap,G('Closed_Fist',.4),6); await hold(R.ck,R.tap,G('Victory'),2); await R.ck.advance(1000);
  assert.match(txt(R.doc,'.gm-msg'),/couldn’t see your hand clearly/); assert.match(R.said.at(-1),/couldn't see your hand clearly/); assert.match(txt(R.doc,'.gm-score'),/You 0 · LOOI 0/);
  assert.equal(R.ov().querySelector('.gm-reveal').hidden,true,'LOOI\'s move is not shown for an unclear throw'); assert.equal(R.api.active,true);
  await R.ck.advance(2200+1500+1600); assert.equal(R.api.active,true); await R.ck.advance(2200+1500+1600);
  assert.equal(R.api.active,false); assert.equal(R.events.at(-1)[1].reason,'nohand'); assert.equal((await R.store.get('games')).rps.played,0);
});
test('quit paths: ✕ button, saying "stop", game_stop; Open_Palm held 2 s does NOT quit; other speech is not consumed; cleanup restores everything',async()=>{
  const R=rig(); await R.api.start('rps'); await R.ck.advance(400);
  await hold(R.ck,R.tap,G('Open_Palm'),14);                                    // 2.1 s of open palm (it's "paper", not quit)
  assert.equal(R.api.active,true);
  assert.equal(R.api.onUserText('what is the weather'),false); assert.equal(R.api.onUserText('rock!'),true,'shouting along is swallowed, not sent to the AI');
  R.ov().querySelector('.gm-x').click(); assert.equal(R.api.active,false); assert.equal(R.F.vision.interval,280); assert.equal(R.flags.gameActive,false); assert.equal(R.events.at(-1)[1].reason,'quit');
  assert.ok(R.said.includes('<cut>'),'speech cut on quit'); assert.equal(txt(R.doc,'.gm-big'),'Game stopped'); await R.ck.advance(2600); assert.equal(R.ov().hidden,true);
  const n=R.ck.pending(); await R.ck.advance(20000); assert.equal(R.api.active,false); assert.ok(R.ck.pending()<=n,'no timers keep running after quit');
  assert.equal(R.api.onUserText('stop'),false,'not consumed when no game runs');
  await R.api.start('simon'); assert.equal(R.api.onUserText('ok stop'),true); assert.equal(R.api.active,false);
  const T=await rig5(); const R3=rig(); R3.F.pm=T.pm; const api3=installGames(R3.F,{doc:R3.doc,timers:R3.ck,tab:false});
  assert.equal((await T.tools.run('game_stop',{})).ok,false,'nothing to stop is not ok');
  assert.equal((await T.tools.run('game_start',{game:'rps'})).ok,true); assert.equal(api3.active,true);
  const s=await T.tools.run('game_stop',{}); assert.equal(s.ok,true); assert.equal(s.stopped,'rps'); assert.equal(api3.active,false);
});
test('camera off: offers "Turn camera on" (tap = consent) and starts once it is on; without a camera handler it explains; a failed start is reported',async()=>{
  let calls=0; const R=rig({on:false,startCamera:async()=>{ calls++; R.F.vision.on=true; }});
  const r=await R.api.start('simon'); assert.equal(r.ok,false); assert.equal(r.needs,'camera'); assert.equal(R.api.active,false); assert.equal(R.api.pending,'simon'); assert.equal(calls,0,'never turns the camera on by itself');
  const btn=[...R.ov().querySelectorAll('.gm-acts button')].find(b=>b.textContent==='Turn camera on'); assert.ok(btn); btn.click(); await R.ck.advance(0);
  assert.equal(calls,1); assert.equal(R.api.active,true); assert.equal(R.api.game,'simon'); R.api.stop();
  const N=rig({on:false}); const r2=await N.api.start('rps'); assert.match(r2.error,/Turn it on with the camera button/); assert.match(txt(N.doc,'.gm-msg'),/Tap 📷/);
  assert.equal(N.api.onUserText('cancel'),true); assert.equal(N.ov().hidden,true);
  const B=rig({on:false,startCamera:async()=>{ throw new Error('NotAllowedError'); }}); await B.api.start('rps'); const x=await B.api.cameraThenStart(); assert.equal(x.ok,false); assert.match(txt(B.doc,'.gm-msg'),/camera didn’t start/); assert.equal(B.api.active,false);
  const D=rig(); await D.api.start('rps'); assert.match((await D.api.start('simon')).error,/already playing rock paper scissors/); assert.match((await D.api.start('chess')).error,/Unknown game/);
  const T=rig(); delete T.F.tap; assert.match((await T.api.start('rps')).error,/not available/);
});
test('review regressions: cancel while the camera starts does not start the game; an old hide timer never hides a new camera prompt; multi-word chant is swallowed',async()=>{
  let release; const C=rig({on:false,startCamera:()=>new Promise(r=>{ release=()=>{ C.F.vision.on=true; r(); }; })});
  await C.api.start('rps'); const p=C.api.cameraThenStart(); C.ov().querySelector('.gm-x').click(); release(); const r=await p;
  assert.equal(r.ok,false); assert.equal(C.api.active,false,'cancelled game must not start'); assert.equal(C.ov().hidden,true);
  const H=rig(); await H.api.start('rps'); await H.ck.advance(400); H.api.stop(); H.F.vision.on=false;
  await H.api.start('rps'); assert.equal(H.api.pending,'rps'); await H.ck.advance(3000); assert.equal(H.ov().hidden,false,'camera prompt still shown');
  const N=rig(); await N.api.start('rps'); assert.equal(N.api.onUserText('Rock, paper, scissors, shoot!'),true); assert.equal(N.api.onUserText('rock paper what time is it'),false); N.api.stop();
});
test('Simon end to end: instruction shown + spoken, window bar, pass, trick fail, level up at 3, game over after 3 lives, best persisted',async()=>{
  // rng: each next() draws a target index, then (level ≥ 4 only) a trick roll
  const R=rig({known:['simon_ok','simon_fail','level_up','game_over','game_start'],rng:seq(0)}); await R.api.start('simon'); await R.ck.advance(400);
  assert.equal(txt(R.doc,'.gm-big'),'Simon says: show me one finger!'); assert.ok(R.said.includes('Simon says: show me one finger!'));
  assert.equal(R.ov().querySelector('.gm-bar').hidden,false); assert.match(R.ov().querySelector('.gm-bar i').style.transition,/4000ms/);
  await hold(R.ck,R.tap,G('Pointing_Up'),3); assert.ok(R.plays.includes('simon_ok')); assert.match(txt(R.doc,'.gm-score'),/Score 1 · Level 1/);
  await R.ck.advance(1300); assert.equal(txt(R.doc,'.gm-big'),'Simon says: thumbs up!','next target differs from the previous one');
  await hold(R.ck,R.tap,G('Thumb_Up'),3); await R.ck.advance(1300); await hold(R.ck,R.tap,G('Pointing_Up'),3);
  assert.ok(R.plays.includes('level_up')); assert.ok(R.sfx.includes('levelup')); assert.match(txt(R.doc,'.gm-score'),/Score 3 · Level 2/);
  await R.ck.advance(1300); assert.match(R.ov().querySelector('.gm-bar i').style.transition,/3750ms/,'window shrinks with the level');
  await hold(R.ck,R.tap,null,26); assert.ok(R.plays.includes('simon_fail')); assert.match(txt(R.doc,'.gm-msg'),/Too slow! 2 lives left/);
  assert.equal(R.events.filter(e=>e[0]==='game:end').length,0);
  await hold(R.ck,R.tap,null,34); await hold(R.ck,R.tap,null,34);
  assert.equal(R.api.active,false); assert.ok(R.plays.includes('game_over')); const end=R.events.at(-1); assert.deepEqual([end[0],end[1].score,end[1].level,end[1].reason],['game:end',3,2,'over']);
  assert.match(txt(R.doc,'.gm-msg'),/Game over! You scored 3\. New best!/); const st=await R.store.get('games'); assert.equal(st.simon.best,3); assert.equal(st.simon.bestLevel,2); assert.equal(st.simon.played,1);
});
test('Simon trick round in the controller: doing it without "Simon says" fails, holding still passes',async()=>{
  const R=rig({rng:seq(0)}); await R.api.ready; await R.api.start('simon'); await R.ck.advance(400);
  // jump straight to level 4 so tricks are possible (rng 0 => trick roll always yes)
  const g=R.api; for(let i=0;i<9;i++){ const want=txt(R.doc,'.gm-big').match(/: (.*)!/)?.[1]; const s=SIMON.find(x=>x.say.toLowerCase()===want); await hold(R.ck,R.tap,G(s.g),3); await R.ck.advance(1300); }
  assert.match(txt(R.doc,'.gm-score'),/Level 4/); const big=txt(R.doc,'.gm-big'); assert.doesNotMatch(big,/Simon says/,'trick wording'); const s=SIMON.find(x=>x.say+'!'===big); assert.ok(s);
  await hold(R.ck,R.tap,G(s.g),3); assert.match(txt(R.doc,'.gm-msg'),/Gotcha! I didn’t say Simon says/); assert.match(txt(R.doc,'.gm-score'),/♥♥$/);
  await R.ck.advance(1300); const s2=SIMON.find(x=>x.say+'!'===txt(R.doc,'.gm-big')); assert.ok(s2); await hold(R.ck,R.tap,G('Open_Palm'===s2.g?'Victory':'Open_Palm'),Math.ceil(3250/150)+1);
  assert.match(txt(R.doc,'.gm-msg'),/I didn’t say Simon says!/); assert.match(txt(R.doc,'.gm-score'),/Score 10/); g.stop();
});
test('going to the background ends the game (camera stops there): no fake results',async()=>{
  const R=rig(); await R.api.start('rps'); Object.defineProperty(R.doc,'hidden',{value:true,configurable:true}); R.doc.dispatchEvent(new R.doc.defaultView.Event('visibilitychange'));
  assert.equal(R.api.active,false); assert.equal(R.events.at(-1)[1].reason,'quit'); assert.equal(R.said.includes('<cut>'),false);
});

// ---------- plugin + UI ----------
test('plugin: game_start/game_stop registered with a hint, schema enum validated, routed only when relevant',async()=>{
  const T=await rig5(); const R=rig(); R.F.pm=T.pm; installGames(R.F,{doc:R.doc,timers:R.ck,tab:false});
  assert.ok(T.tools.has('game_start')&&T.tools.has('game_stop')); assert.equal((await T.tools.run('game_start',{game:'chess'})).ok,false);
  const desc=T.tools.specs(new Set(['game_start','game_stop'])).map(s=>s.function.description.length); assert.ok(desc.every(n=>n<100),'short descriptions (token budget)');
  const hint=T.pm.get('games').hint; for(const t of ["let's play rock paper scissors",'play simon says','stop the game','want to play a game?']) assert.match(t,hint); for(const t of ['turn on the lights','what is the weather']) assert.doesNotMatch(t,hint);
  const c=await T.tools.run('game_start',{game:'simon',rounds:3}); assert.equal(c.ok,true); assert.equal(c.rounds,null,'rounds only for rps');
});
test('overlay renders: hidden until used, ✕ is a 44px-class button with a label, reveal shows both at once, actions are buttons, text is text',()=>{
  const doc=new JSDOM('<!doctype html><body></body>').window.document; let q=0; const ov=createOverlay(doc,{onQuit:()=>q++});
  assert.equal(ov.el.hidden,true); ov.set({title:'T',big:'<img src=x onerror=alert(1)>',reveal:{you:'✊',looi:'✋',outcome:'lose'}});
  assert.equal(ov.visible,true); assert.ok(doc.body.classList.contains('game-on')); assert.equal(doc.querySelector('img'),null,'never parsed as HTML');
  assert.ok(doc.querySelector('.gm-hand.looi').classList.contains('won')); assert.equal(doc.querySelector('.gm-hand.you').classList.contains('won'),false);
  const x=doc.querySelector('.gm-x'); assert.equal(x.getAttribute('aria-label'),'Quit game'); x.click(); assert.equal(q,1);
  let a=0; ov.set({actions:[{label:'Play again',primary:true,fn:()=>a++}]}); doc.querySelector('.gm-acts button.primary').click(); assert.equal(a,1);
  ov.set({bar:{ms:2500}}); assert.equal(doc.querySelector('.gm-bar').hidden,false); ov.set({bar:null}); assert.equal(doc.querySelector('.gm-bar').hidden,true);
  ov.hide(); assert.equal(ov.visible,false); assert.equal(doc.body.classList.contains('game-on'),false);
});
test('☰ Games tab: launch buttons, rules, records from the store, reset asks first; launching closes the sheet and starts the game',async()=>{
  const R=rig(); const doc=R.doc, h=(tag,props={},...kids)=>{ const e=doc.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); } for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:doc.createTextNode(String(c))); return e; };
  await R.store.set('games',{rps:{played:5,won:3,lost:1,tied:1,bestStreak:2},simon:{played:2,best:7,bestLevel:3}});
  const api=installGames({...R.F,ext:null},{doc,timers:R.ck,tab:false}); const closed=[], asks=[]; const TABS=[['chat','Chat']], ext={R:{},TABS,h,render(){},close:()=>closed.push(1),confirm:async q=>{ asks.push(q); return true; },toast(){}};
  installGamesTab({...R.F,ext},api); assert.deepEqual(TABS.at(-1),['games','Games']); installGamesTab({...R.F,ext},api); assert.equal(TABS.length,2,'installs once');
  const box=doc.createElement('div'); box.append(...(await ext.R.games()).flat()); const t=box.textContent;
  assert.match(t,/Best win streak: 2/); assert.match(t,/3 won · 1 lost · 1 tied/); assert.match(t,/Best score: 7/); assert.match(t,/Highest level: 3/); assert.match(t,/How to play/);
  assert.ok(box.querySelectorAll('details.gm-rules').length===2); assert.ok([...box.querySelectorAll('button')].every(b=>b.getAttribute('aria-label')));
  const sel=box.querySelector('select'); sel.value='5'; sel.onchange(); [...box.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Play rock paper scissors').click(); await R.ck.advance(0);
  assert.equal(closed.length,1); assert.equal(api.active,true); assert.equal(api.game,'rps'); assert.equal(R.events.at(-1)[1].rounds,5); api.stop();
  [...box.querySelectorAll('button')].find(b=>b.textContent==='Reset scores').click(); await R.ck.advance(0); assert.equal(asks.length,1); assert.equal(api.stats().simon.best,0);
});
