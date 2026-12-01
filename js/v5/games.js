// Gesture games: Rock-Paper-Scissors and Simon Says, played with the hand-gesture model v4 already runs (read via F.tap: no extra model).
// Pure state machines first (no browser, driven by an injected clock), then installGames(F) which wires them to camera frames, voice,
// face moves and the ☰ Games tab. Honesty: a gesture only counts when the model reported it confidently on several frames in a row;
// anything unclear is replayed without a point, never guessed.
import {createOverlay,installGamesTab,GEST} from '../ui/games.js';

export const MIN_SCORE=.6, MIN_FRAMES=3;                    // ≥3 frames ≈ .45 s at the 150 ms game frame rate (≈ .8 s at v4's 280 ms)
export const RPS={Closed_Fist:'rock',Open_Palm:'paper',Victory:'scissors'};
export const MOVES=['rock','paper','scissors'], EMOJI={rock:'✊',paper:'✋',scissors:'✌️'};
const BEATS={rock:'scissors',paper:'rock',scissors:'paper'};
export const rpsOutcome=(you,looi)=>you===looi?'tie':BEATS[you]===looi?'win':'lose';   // from the player's side
// Uniform 0..1 from the OS CSPRNG, so LOOI's throw can't be predicted from Math.random's state. Falls back only if crypto is missing.
export const cryptoRng=()=>{ const c=globalThis.crypto; if(!c?.getRandomValues) return Math.random(); const a=new Uint32Array(1); c.getRandomValues(a); return a[0]/4294967296; };
const pick=(rng,list)=>list[Math.min(list.length-1,Math.floor(rng()*list.length))];

// Debounces the recognizer: one processed frame in, a gesture name out only after MIN_FRAMES confident identical frames in a row.
// A low-score frame, 'None' or no hand breaks the run (ambiguous frames never count).
export class Stable{
  constructor({frames=MIN_FRAMES,minScore=MIN_SCORE}={}){ this.need=frames; this.min=minScore; this.reset(); }
  reset(){ this.name=null; this.run=0; this.frames=0; }
  feed(g){ this.frames++; const n=g&&g.name&&g.name!=='None'&&(g.score??0)>=this.min?g.name:null;
    if(!n){ this.name=null; this.run=0; return null; }
    this.run=n===this.name?this.run+1:1; this.name=n; return this.run>=this.need?n:null; }
}

// ---------- Rock-Paper-Scissors ----------
export const WORDS=['Rock…','Paper…','Scissors…'];
// One throw. LOOI's move is drawn in the constructor, i.e. before the countdown and before any frame is seen, and is read-only after that.
export class RpsRound{
  constructor({rng=cryptoRng,beat=500,capture=1600,stable}={}){
    Object.defineProperty(this,'looi',{value:pick(rng,MOVES),writable:false,enumerable:false,configurable:false});
    Object.assign(this,{beat,capture,phase:'ready',i:0,st:new Stable(stable),result:null});
  }
  start(t){ this.phase='count'; this.t0=t; this.i=0; return this; }
  get shootAt(){ return this.t0+3*this.beat; }
  due(){ return this.phase==='count'?(this.i<3?this.t0+this.i*this.beat:this.shootAt):this.phase==='capture'?this.shootAt+this.capture:null; }
  tick(t){ const out=[];
    if(this.phase==='count'){ while(this.i<3&&t>=this.t0+this.i*this.beat){ out.push({type:'beat',word:WORDS[this.i],i:this.i}); this.i++; }
      if(t>=this.shootAt){ this.phase='capture'; this.st.reset(); out.push({type:'shoot'}); } }   // only frames from "Shoot!" on are judged
    if(this.phase==='capture'&&t>=this.shootAt+this.capture) out.push(this._end(null));
    return out; }
  frame(g,t){ if(this.phase!=='capture'||t>this.shootAt+this.capture) return null; const n=this.st.feed(g), you=n&&RPS[n]; return you?this._end(you):null; }  // first clear throw locks
  _end(you){ this.phase='done'; return this.result=you?{type:'result',you,looi:this.looi,outcome:rpsOutcome(you,this.looi)}:{type:'unclear',frames:this.st.frames}; }
}
// Score, win streak, optional best-of-N, and the "can't see you" give-up rule.
export class RpsMatch{
  constructor({rounds=0,bestStreak=0}={}){ Object.assign(this,{rounds,need:rounds>0?Math.floor(rounds/2)+1:0,you:0,looi:0,ties:0,streak:0,bestStreak,unclearRun:0,played:0}); }
  record(r){
    if(r.type==='unclear'){ this.unclearRun++; return {replay:true,over:this.unclearRun>=3}; }
    this.unclearRun=0; this.played++; let newBest=false;
    if(r.outcome==='win'){ this.you++; this.streak++; if(this.streak>this.bestStreak){ this.bestStreak=this.streak; newBest=true; } }
    else if(r.outcome==='lose'){ this.looi++; this.streak=0; } else this.ties++;      // a tie neither adds to nor breaks the streak
    const over=this.need>0&&(this.you>=this.need||this.looi>=this.need);
    return {over,newBest,winner:over?(this.you>this.looi?'you':'looi'):null};
  }
  get score(){ return {you:this.you,looi:this.looi,ties:this.ties,streak:this.streak}; }
}

// ---------- Simon Says ----------
export const SIMON=[{g:'Pointing_Up',say:'Show me one finger'},{g:'Thumb_Up',say:'Thumbs up'},{g:'Thumb_Down',say:'Thumbs down'},{g:'Closed_Fist',say:'Make a fist'},
  {g:'Open_Palm',say:'Open hand'},{g:'Victory',say:'Peace sign'},{g:'ILoveYou',say:'Rock on sign'}];
export const TRICK_FROM=4, PER_LEVEL=3;
export const windowMs=level=>Math.max(1500,4000-250*(Math.max(1,level)-1));   // 4 s, −.25 s per level, floor 1.5 s
export class SimonRound{
  constructor({g,say,trick=false,window=4000,level=1,stable}){
    Object.assign(this,{g,say,trick,window,level,phase:'show',st:new Stable(stable),result:null,deadline:null});
    this.text=trick?say+'!':'Simon says: '+say.toLowerCase()+'!';
  }
  open(t){ if(this.phase==='show'){ this.phase='window'; this.deadline=t+this.window; } return this; }   // the clock starts once the instruction was said
  due(){ return this.phase==='window'?this.deadline:null; }
  // Frames count from the moment the instruction is shown. Only the target gesture matters: other gestures are neither pass nor fail.
  frame(g,t){ if(this.phase==='done'||(this.phase==='window'&&t>this.deadline)) return null;
    return this.st.feed(g)===this.g?this._end(this.trick?'fail':'pass',this.trick?'trick':'did'):null; }
  tick(t){ if(this.phase!=='window'||t<this.deadline) return null;
    if(!this.st.frames) return this._end('replay','nocam');                              // no camera frames at all: can't judge, replay
    return this._end(this.trick?'pass':'fail',this.trick?'held':'slow'); }
  _end(outcome,why){ this.phase='done'; return this.result={type:'simon',outcome,why,g:this.g,trick:this.trick}; }
}
export class SimonGame{
  constructor({rng=cryptoRng,lives=3,best=0,bestLevel=1,trickP=.35}={}){ Object.assign(this,{rng,lives,best,bestLevel,trickP,level:1,score:0,passes:0,prev:null,replays:0}); }
  // The target always differs from the previous one, so still holding the last gesture can't pass (or fail a trick) by accident.
  next(){ const s=pick(this.rng,SIMON.filter(x=>x.g!==this.prev)); this.prev=s.g;
    const trick=this.level>=TRICK_FROM&&this.rng()<this.trickP; return new SimonRound({...s,trick,window:windowMs(this.level),level:this.level}); }
  record(r){
    if(r.outcome==='replay'){ this.replays++; return {replay:true,over:this.replays>=3}; }
    this.replays=0;
    if(r.outcome==='pass'){ this.score++; this.passes++; let levelUp=false;
      if(this.passes%PER_LEVEL===0){ this.level++; levelUp=true; if(this.level>this.bestLevel) this.bestLevel=this.level; }
      const newBest=this.score>this.best; if(newBest) this.best=this.score; return {levelUp,newBest,over:false}; }
    this.lives--; return {over:this.lives<=0,newBest:false};
  }
}

// ---------- wiring ----------
export const STATS0=()=>({rps:{played:0,won:0,lost:0,tied:0,bestStreak:0},simon:{played:0,best:0,bestLevel:1}});
// LOOI's face reactions. rps_win/rps_lose are from LOOI's side (rps_win = LOOI won the throw). Fallbacks are v4 moves, for when a v5 id is missing.
export const REACT={looiWins:['rps_win','smug'],looiLoses:['rps_lose','sulk'],tie:['rps_tie','shrug'],ok:['simon_ok','agree'],fail:['simon_fail','disagree'],
  levelUp:['level_up','celebrate'],over:['game_over','sigh'],start:['game_start','excited'],youWinMatch:['celebrate','proud'],looiWinsMatch:['triumph','smug']};
export const QUIT=/\b(stop|quit|exit|enough|cancel|end (it|the game)|i'?m done|no more|game over)\b/i;
const NOISE=/^\W*((rock|paper|scissors|shoot|simon( says)?|go|ready|ok(ay)?|yes|yeah|yep|let'?s go)\W*)+$/i;   // review: also "rock, paper, scissors, shoot!" (several words), not only one   // shouted along with the game: not a question for the AI
export const GAME_NAME={rps:'rock paper scissors',simon:'Simon says'};

export function installGames(F,opts={}){
  const {bus,store,choreo,env,sfx,pm,arbiter}=F, now=F.now||(()=>Date.now()), rng=opts.rng||cryptoRng;
  const timers=opts.timers||{set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)};
  const doc=opts.doc!==undefined?opts.doc:(typeof document!=='undefined'?document:null);
  const T={beat:500,capture:1600,reveal:2600,gap:1300,unclear:2200,read:900,sayCap:5000,quietMax:6000,...opts.timing};
  let stats=STATS0(), G=null, gen=0, pending=null, hideT=null;
  const ready=Promise.resolve(store?.get?.('games',null)).then(v=>{ if(v&&typeof v==='object') stats={rps:{...stats.rps,...v.rps},simon:{...stats.simon,...v.simon}}; }).catch(()=>{});
  const save=()=>Promise.resolve(store?.set?.('games',stats)).catch(e=>console.warn('[games] save',e));
  const sleep=ms=>new Promise(r=>timers.set(r,ms));
  const alive=g=>G===g&&g.gen===gen;
  const muted=()=>!!env?.muted?.();
  const say=(text,emo='happy')=>{ if(muted()||!env?.say) return Promise.resolve(); let p; try{ p=Promise.resolve(env.say(text,emo)); }catch{ p=Promise.resolve(); } return Promise.race([p.catch(()=>{}),sleep(T.sayCap)]); };
  const speaking=()=>!!(env?.speaking?.()||F.voice?.speaking);
  const waitQuiet=async g=>{ for(let w=0;w<T.quietMax&&speaking()&&alive(g);w+=200) await sleep(200); };   // the AI's own reply to "let's play" may still be talking
  // force:true gets past 'speaking'/'cooldown'/'busy' (the countdown line is often still talking), but must never cut a running
  // non-interruptible top-priority move such as the printer's safety alarm (pri 9): skip the game emote while one plays.
  const lockedTop=()=>{ const id=choreo?.current; if(!id) return false; if(id==='printer_alarm') return true;
    let d=null; try{ d=(F.reg||choreo.reg)?.get?.(id); }catch{} return !!d&&d.interruptible===false&&(d.pri??0)>=9; };
  const react=pair=>{ if(!choreo?.play||lockedTop()) return null; for(const id of pair){ try{ const r=choreo.play(id,{src:'app',force:true,silent:muted()}); if(r?.ok) return id; if(r?.reason!=='unknown') return null; }catch(e){ console.warn('[games] move',id,e); return null; } } return null; };
  const beep=n=>{ try{ sfx?.play?.(n); }catch{} };
  const ov=doc?createOverlay(doc,{onQuit:()=>{ if(G) api.stop('button'); else { pending=null; ov.hide(); } },timers}):null;
  const show=p=>ov?.set(p);

  // ---- RPS ----
  async function runRps(g){
    const m=g.m; show({title:'Rock · Paper · Scissors',score:rpsScore(m),big:'✊ ✋ ✌️',msg:'Show me your hand when I say “Shoot!”',reveal:null,bar:null,actions:[]});
    react(REACT.start); await say(m.need?`Rock paper scissors, best of ${m.rounds}! Show me your hand when I say shoot.`:'Rock paper scissors! Show me your hand when I say shoot.'); if(!alive(g)) return;
    await waitQuiet(g); await sleep(400);
    while(alive(g)){
      const r=await playThrow(g); if(!alive(g)||!r) return;
      const rec=m.record(r);
      if(r.type==='unclear'){
        show({big:'🤔',reveal:null,msg:'I couldn’t see your hand clearly — let’s go again.'}); await say('I couldn\'t see your hand clearly. Let\'s go again.','curious');
        if(rec.over) return end(g,'nohand'); await sleep(T.unclear); continue;
      }
      stats.rps.played++; stats.rps[{win:'won',lose:'lost',tie:'tied'}[r.outcome]]++; stats.rps.bestStreak=Math.max(stats.rps.bestStreak,m.bestStreak); save();
      const yE=EMOJI[r.you], lE=EMOJI[r.looi];
      const line=r.outcome==='win'?`${cap(r.you)} beats ${r.looi}. You win!`:r.outcome==='lose'?`${cap(r.looi)} beats ${r.you}. I win!`:`We both picked ${r.you}. It's a tie!`;
      show({big:'',reveal:{you:yE,looi:lE,outcome:r.outcome},score:rpsScore(m),msg:line+(m.streak>=3&&r.outcome==='win'?` ${m.streak} in a row!`:'')+(rec.newBest&&m.streak>1?' New best streak!':'')});
      react(r.outcome==='win'?REACT.looiLoses:r.outcome==='lose'?REACT.looiWins:REACT.tie);
      await say(line+(m.streak>=3&&r.outcome==='win'?` That's ${m.streak} in a row!`:''),r.outcome==='lose'?'happy':r.outcome==='win'?'surprised':'curious');
      if(!alive(g)) return; await sleep(T.reveal); if(!alive(g)) return;
      if(rec.over) return end(g,'match');
    }
  }
  function playThrow(g){
    const rd=new RpsRound({rng,beat:T.beat,capture:T.capture}).start(now()); g.round=rd;   // LOOI's throw is fixed here, before the countdown
    beep('countdown'); if(!muted()) say('Rock, paper, scissors, shoot!','excited');            // beeps are 500 ms apart = the overlay beats
    show({reveal:null,msg:'',big:''});
    return new Promise(res=>{ g.resolve=res; pump(g); });
  }
  // ---- Simon ----
  async function runSimon(g){
    const s=g.s; show({title:'Simon says',score:simonScore(s),big:'👂',msg:'Copy me only when I say “Simon says”.',reveal:null,bar:null,actions:[]});
    react(REACT.start); await say('Simon says! Copy my hand signs, but only when I say Simon says.'); if(!alive(g)) return;
    await waitQuiet(g); await sleep(400);
    while(alive(g)){
      const rd=s.next(); g.round=rd; const done=new Promise(res=>{ g.resolve=res; });
      show({big:rd.text,msg:'',bar:null,score:simonScore(s)});
      await say(rd.text,'excited'); if(!alive(g)) return;
      if(muted()) await sleep(T.read); if(!alive(g)) return;                   // muted: give a moment to read before the clock runs
      if(rd.phase==='show'){ rd.open(now()); show({bar:{ms:rd.window}}); pump(g); }
      const r=await done; if(!alive(g)||!r) return;
      const rec=s.record(r); show({bar:null});
      if(r.outcome==='replay'){ show({msg:'I can’t see the camera picture right now — let’s try that again.'}); await say('Hmm, I lost the camera for a second. Again!','curious'); if(rec.over) return end(g,'nohand'); await sleep(T.gap); continue; }
      stats.simon.best=Math.max(stats.simon.best,s.best); stats.simon.bestLevel=Math.max(stats.simon.bestLevel,s.bestLevel); save();
      if(r.outcome==='pass'){
        const msg=r.trick?'Nice — I didn’t say Simon says!':'Yes!'; show({score:simonScore(s),msg:rec.levelUp?`Level ${s.level}! Faster now.`:msg});
        if(rec.levelUp){ react(REACT.levelUp); beep('levelup'); await say(`Level ${s.level}! Faster now.`,'excited'); } else { react(REACT.ok); await say(r.trick?'Ha, you didn\'t fall for it!':'Yes!','happy'); }
      }else{
        const why=r.why==='trick'?'Gotcha! I didn’t say Simon says.':'Too slow!'; show({score:simonScore(s),msg:why+(s.lives>0?` ${s.lives} ${s.lives===1?'life':'lives'} left.`:'')});
        if(rec.over) return end(g,'over'); react(REACT.fail); await say(r.why==='trick'?'Gotcha! I didn\'t say Simon says.':'Too slow!','surprised');
      }
      if(!alive(g)) return; await sleep(T.gap);
    }
  }
  // ---- shared plumbing ----
  function pump(g){ const rd=g.round; if(!alive(g)||!rd) return; timers.clear(g.timer); g.timer=null;
    const evs=[].concat(rd.tick(now())||[]); for(const e of evs) onEvent(g,e); if(!alive(g)||rd.result) return;
    const at=rd.due(); if(at!=null) g.timer=timers.set(()=>pump(g),Math.max(0,at-now())); }
  function onEvent(g,e){
    if(e.type==='beat') show({big:e.word});
    else if(e.type==='shoot') show({big:'Shoot!'});
    else{ timers.clear(g.timer); g.round=null; const r=g.resolve; g.resolve=null; r?.(e); }
  }
  function onFrame(tp){ const g=G; if(!g) return; const gs=tp?.gesture, ok=gs&&(gs.score??0)>=MIN_SCORE&&GEST[gs.name];
    show({see:ok?`I see ${GEST[gs.name].icon}`:'I see …'});
    const rd=g.round; if(!rd) return; const e=rd.frame(gs,now()); if(e) onEvent(g,e); }
  async function end(g,reason){
    if(!alive(g)) return; const kind=g.kind; cleanup(g);
    let result, msg;
    if(kind==='rps'){ const m=g.m; result={...m.score,rounds:m.rounds,bestStreak:m.bestStreak,winner:reason==='match'?(m.you>m.looi?'you':'looi'):null,reason};
      msg=reason==='match'?(m.you>m.looi?`You won the match ${m.you} to ${m.looi}!`:`I won the match ${m.looi} to ${m.you}!`):reason==='nohand'?'I can’t see your hand, so let’s stop here.':`Final score: you ${m.you}, me ${m.looi}.`;
      if(reason==='match') react(m.you>m.looi?REACT.youWinMatch:REACT.looiWinsMatch); }
    else{ const s=g.s; result={score:s.score,level:s.level,best:s.best,reason}; stats.simon.played++;
      msg=reason==='over'?`Game over! You scored ${s.score}.${s.score&&s.score>=s.best&&s.score>g.startBest?' New best!':''}`:reason==='nohand'?'I can’t see the camera, so let’s stop here.':`You scored ${s.score}.`;
      if(reason==='over') react(REACT.over); }
    save(); bus?.emit?.('game:end',{game:kind,...result}); try{ F.profile?.note?.('game',{game:kind,result}); }catch{}
    show({big:reason==='quit'?'Game stopped':'🏁',reveal:null,bar:null,msg,see:'',actions:[{label:'Play again',primary:true,fn:()=>api.start(kind,{rounds:g.m?.rounds})},{label:'Close',fn:()=>ov.hide()}]});
    timers.clear(hideT); hideT=timers.set(()=>{ if(!G&&!pending) ov?.hide(); },reason==='quit'?2500:10000);   // review: never hide a camera prompt shown since
    if(reason!=='quit') say(msg.replace(/’/g,"'"),reason==='over'||reason==='nohand'?'sad':'happy');
  }
  function cleanup(g){
    timers.clear(g.timer); g.unsub?.(); g.resolve?.(null); G=null; gen++;
    if(F.vision&&F.vision.interval===150) F.vision.interval=g.prevInterval;   // restore unless someone else changed it meanwhile
    try{ arbiter?.set?.('gameActive',false); }catch{}
    doc?.removeEventListener?.('visibilitychange',g.vis);
  }
  const rpsScore=m=>`You ${m.you} · LOOI ${m.looi}${m.ties?` · ties ${m.ties}`:''}${m.streak>1?` · 🔥${m.streak}`:''}${m.need?` · first to ${m.need}`:''}`;
  const simonScore=s=>`Score ${s.score} · Level ${s.level} · ${'♥'.repeat(Math.max(0,s.lives))}`;

  function begin(kind,rounds){
    timers.clear(hideT); pending=null; const g={kind,gen:++gen,prevInterval:F.vision.interval,timer:null,round:null,resolve:null};
    if(kind==='rps') g.m=new RpsMatch({rounds,bestStreak:stats.rps.bestStreak}); else { g.s=new SimonGame({rng,best:stats.simon.best,bestLevel:stats.simon.bestLevel}); g.startBest=stats.simon.best; }
    G=g; F.vision.interval=150; try{ arbiter?.set?.('gameActive',true); }catch{}
    g.unsub=F.tap.on(onFrame);
    g.vis=()=>{ if(doc.hidden&&alive(g)) api.stop('hidden'); }; doc?.addEventListener?.('visibilitychange',g.vis);   // camera stops in background: end honestly
    bus?.emit?.('game:start',{game:kind,score:0,rounds:rounds||0});
    (kind==='rps'?runRps:runSimon)(g).catch(e=>{ console.warn('[games]',e); if(alive(g)) end(g,'error'); });
  }
  const api={
    get active(){ return !!G; }, get game(){ return G?.kind||null; }, get pending(){ return pending?.kind||null; },
    ready, stats:()=>structuredClone(stats), overlay:ov,
    async start(kind,{rounds=0}={}){
      if(!GAME_NAME[kind]) return {ok:false,error:'Unknown game. I can play rock paper scissors (rps) or Simon says (simon).'};
      if(G) return {ok:false,error:`We're already playing ${GAME_NAME[G.kind]}. Say "stop" to end it first.`};
      if(!F.tap?.on) return {ok:false,error:'Hand-gesture reading is not available on this device, so I can\'t play camera games.'};
      rounds=Number.isInteger(rounds)&&rounds>0&&kind==='rps'?Math.min(rounds,15):0; await ready;
      if(!F.vision?.on){ pending={kind,rounds}; timers.clear(hideT);
        const can=typeof F.startCamera==='function';
        show({title:kind==='rps'?'Rock · Paper · Scissors':'Simon says',score:'',big:'📷',reveal:null,bar:null,see:'',msg:can?'I need the camera to see your hand.':'I need the camera to see your hand. Tap 📷 at the bottom, then start the game again.',
          actions:can?[{label:'Turn camera on',primary:true,fn:()=>api.cameraThenStart()},{label:'Cancel',fn:()=>{ pending=null; ov.hide(); }}]:[{label:'OK',fn:()=>{ pending=null; ov.hide(); }}]});
        return {ok:false,needs:'camera',error:can?'The camera is off, so I can\'t see your hand. I put a "Turn camera on" button on the screen; the game starts once the camera is on.':'The camera is off, so I can\'t see your hand. Turn it on with the camera button, then ask again.'};
      }
      begin(kind,rounds);
      return {ok:true,game:kind,rounds:rounds||null,summary:`Started ${GAME_NAME[kind]}`,note:'The game runs on screen and LOOI announces it. Reply in at most five words.'};
    },
    async cameraThenStart(){ const p=pending; if(!p) return {ok:false,error:'Nothing to start.'};
      show({big:'📷',msg:'Starting the camera…',actions:[]});
      try{ await F.startCamera?.(); }catch(e){ console.warn('[games] camera',e); }
      if(pending!==p) return {ok:false,error:'The game was cancelled.'};   // review: ✕ / "stop" while the camera was starting must not start the game anyway
      if(!F.vision?.on){ pending=null; show({msg:'The camera didn’t start, so I can’t play this one.',actions:[{label:'Close',fn:()=>ov.hide()}]}); return {ok:false,error:'The camera did not start.'}; }
      pending=null; return api.start(p.kind,{rounds:p.rounds}); },
    stop(reason='quit'){
      if(!G){ if(pending){ pending=null; ov?.hide(); return {ok:true,stopped:null}; } return {ok:false,error:'No game is running.'}; }
      const g=G, kind=g.kind, score=kind==='rps'?g.m.score:{score:g.s.score,level:g.s.level};
      if(reason!=='hidden') try{ F.voice?.stopSpeaking?.(); }catch{}
      end(g,reason==='match'||reason==='over'?reason:'quit'); return {ok:true,stopped:kind,score};
    },
    // boot routes recognised speech here first while a game (or the camera prompt) is up: true = consumed, don't send it to the AI.
    onUserText(text){ if(!G&&!pending) return false; const t=String(text||'').trim(); if(!t) return false;
      if(QUIT.test(t)){ api.stop('voice'); return true; } return !!G&&NOISE.test(t); },
    async resetStats(){ stats=STATS0(); await save(); return {ok:true}; },
    destroy(){ if(G) cleanup(G); ov?.el.remove(); },
  };
  const hint=/rock.{0,3}paper|paper.{0,3}scissors|scissors|\brps\b|simon|\bgames?\b|let'?s play|play (something|with me)|(stop|quit|end) (the )?(game|playing)/i;
  const plugin={id:'games',name:'Games',icon:'🎮',description:'camera hand-gesture games: rock paper scissors, Simon says',enabledByDefault:true,hint,permissions:[],
    tools:[
      {name:'game_start',description:'Start a camera hand-gesture game: rock paper scissors (rps) or Simon says (simon).',
        parameters:{type:'object',properties:{game:{type:'string',enum:['rps','simon']},rounds:{type:'integer',description:'rps best-of-N, optional'}},required:['game']},
        activity:a=>'🎮 '+(GAME_NAME[a.game]||'game'),run:a=>api.start(a.game,{rounds:a.rounds})},
      {name:'game_stop',description:'Stop the gesture game that is running.',parameters:{type:'object',properties:{}},activity:()=>'🎮 stop game',run:()=>api.stop('tool')},
    ],api};
  try{ pm?.register?.(plugin); }catch(e){ console.warn('[games] plugin not registered:',e); }
  let tab=null; try{ if(F.ext&&opts.tab!==false) tab=installGamesTab(F,api); }catch(e){ console.warn('[games] tab not installed:',e); }
  api.plugin=plugin; api.tab=tab; return api;
}
const cap=s=>s[0].toUpperCase()+s.slice(1);
