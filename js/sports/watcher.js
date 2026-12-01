// Sports watcher: polls the ESPN scoreboards of the followed teams ONLY while LOOI is open and visible, and turns score changes into
// bus events (sports:kickoff / sports:score / sports:final, plus sports:close for a nail-biter late in the game).
// Cadence per league (+conference group): 20 s while one of our games is live, 10 min on game day before the start (or exactly at the
// start time if sooner), 60 min otherwise. Errors back off exponentially. A hidden page clears the timer: nothing runs in the background.
// Score detection: the scoreboard says "our score went up"; only then is /summary fetched (it is ~50 KB gzipped) to name the play
// (touchdown vs field goal...). Play ids already cheered are persisted in kv 'sports.seen' so a reload never re-cheers an old score,
// and the first sighting of a game sets a baseline (scores that happened while LOOI was closed are not announced).
// Next/last game per team comes from teams/<id>/schedule (CORS *; ~40 KB gzipped, so cached for SCHED_TTL and dropped when our game ends).
// Never teams/<id>: browsers get no CORS header there.
import {http} from '../plugins/http.js';
import {LEAGUES,urls,ymdET,parseScoreboard,parseSchedule,nextGames,parseScoringPlays,view,describeScore} from './espn.js';
export const CADENCE={live:20000,today:10*60000,idle:60*60000};
const H=3600000, CAP={ids:400,games:60}, KICK_WIN=15*60000; // KICK_WIN: leeway after the scheduled start for a late kickoff
export const SCHED_TTL=3*H;
export const backoff=n=>Math.min(30000*2**Math.max(0,n-1),30*60000);
const defVisible=()=>typeof document==='undefined'||!document.hidden;
export function createWatcher({fetcher=http,store=null,now=()=>Date.now(),teams=()=>[],emit=()=>{},onUpdate=()=>{},visible=defVisible,
  timers={set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t)}}={}){
  const W={games:new Map(),info:new Map(),due:new Map(),fails:new Map(),status:{state:'off',lastOk:0,error:null,nextAt:0,cadence:null},running:false};
  let timer=null, busy=null, again=false, seen=null, dirty=false;
  const set=(k,v)=>{ seen[k].add(v); dirty=true; };
  async function loadSeen(){ if(seen) return; const s=(store&&await store.get('sports.seen',null).catch(()=>null))||{}; seen={ids:new Set(s.ids||[]),finals:new Set(s.finals||[]),kicks:new Set(s.kicks||[]),close:new Set(s.close||[])}; }
  async function saveSeen(){ if(!dirty||!store) return; dirty=false; const last=(k,n)=>[...seen[k]].slice(-n);
    try{ await store.set('sports.seen',{ids:last('ids',CAP.ids),finals:last('finals',CAP.games),kicks:last('kicks',CAP.games),close:last('close',CAP.games)}); }catch(e){ console.warn('[sports] seen not saved',e); } }
  const keyOf=t=>`${t.league}|${t.group||''}`;
  function groups(){ const m=new Map(); for(const t of teams()){ if(!LEAGUES[t.league]||!t.id) continue; const k=keyOf(t); if(!m.has(k)) m.set(k,{key:k,league:t.league,group:t.group||null,teams:[]}); m.get(k).teams.push(t); } return m; }
  const get=async u=>{ const r=await fetcher(u); if(!r.ok||!r.json) throw new Error(r.status?`ESPN answered HTTP ${r.status}`:'ESPN could not be reached'); return r.json; };
  function fire(type,d){ try{ emit(type,d); }catch(e){ console.warn('[sports] emit',e); } }
  const base=(rec,t)=>({gameId:rec.id,league:rec.league,teamId:t.id,team:t.name,short:t.short||t.name,location:t.location||null,color:t.color||null,opponent:rec.v.opponent}); // location: cheer fallback says "Philadelphia just scored!"
  // ---- one group (league + conference) ----
  async function pollGroup(g){
    const t=now(), info=[];
    for(const tm of g.teams){ const k=g.league+':'+tm.id, c=W.info.get(k); // schedule: next/last game
      if(!c||t-c.at>(c.err?CADENCE.today:SCHED_TTL)){ try{ const x=parseSchedule(await get(urls.schedule(g.league,tm.id)),g.league); W.info.set(k,{at:t,next:nextGames(x.games,t)}); }
        catch(e){ W.info.set(k,{at:t,next:c?.next||[],err:true}); } } // keep what we had; retry in 10 min (the scoreboard still finds today's game)
      info.push(...(W.info.get(k)?.next||[])); }
    const dates=new Set([ymdET(t)]);
    for(const x of [...info,...W.games.values()]) if(x.league===g.league&&x.state!=='post'&&x.start&&x.start-t<12*H&&t-x.start<10*H) dates.add(ymdET(x.start));
    const games=[]; for(const d of dates) games.push(...parseScoreboard(await get(urls.scoreboard(g.league,{date:d,group:g.group})),g.league));
    let delay=CADENCE.idle; const done=new Set();
    for(const tm of g.teams) for(const gm of games){ if(done.has(gm.id)||(gm.home.id!==tm.id&&gm.away.id!==tm.id)) continue; done.add(gm.id);
      await observe(gm,tm,g.key);
      if(gm.state==='in') delay=CADENCE.live; else if(gm.state==='pre') delay=Math.min(delay,CADENCE.today,gm.start?Math.max(CADENCE.live,gm.start-now()):CADENCE.today); }
    // schedules are cached: a game the fresh scoreboard just showed wins over a stale cached state (else 20 s polls go on after the final)
    for(const x of info) if(done.has(x.id)) continue; else if(x.state==='in') delay=CADENCE.live; else if(x.state==='pre'&&x.start&&x.start-t<H) delay=Math.min(delay,Math.max(CADENCE.live,x.start-t));
    return delay;
  }
  async function observe(gm,tm,key){
    const v=view(gm,tm.id), prev=W.games.get(gm.id), rec={...gm,key,team:tm,v,seenAt:now()};
    // "just started" needs the scheduled start time (a 0-0 score in period 1 can be 40 min in; clocks differ per sport, baseball has none)
    const fresh=!!gm.start&&now()-gm.start<KICK_WIN;
    if(!prev){ rec.ack={us:gm.state==='pre'?0:v.us,them:gm.state==='pre'?0:v.them}; rec.live=gm.state==='in'; W.games.set(gm.id,rec); trim();
      // kickoff only if we can tell it just started; final only for a game that ended within the last few hours
      if(gm.state==='in'&&v.us+v.them===0&&(gm.period||0)<=1&&fresh) kickoff(rec);
      if(gm.state==='in') nailbiter(rec);
      if(gm.state==='post'&&gm.completed&&gm.start&&now()-gm.start<5*H) final(rec); // postponed/canceled are 'post' but not completed: no final
      return; }
    Object.assign(rec,{ack:prev.ack,pending:prev.pending,absorb:prev.absorb,live:prev.live||gm.state==='in'}); W.games.set(gm.id,rec);
    // pre -> in: cheer only if the start is recent or we were watching just before it (a page hidden through kickoff stays quiet)
    if(prev.state==='pre'&&gm.state==='in'&&(fresh||now()-prev.seenAt<=2*CADENCE.today)) kickoff(rec);
    // a real correction (score went DOWN since the last poll): lower the bar silently, never "un-cheer"
    if(v.us<prev.v.us) rec.ack.us=Math.min(rec.ack.us,v.us); if(v.them<prev.v.them) rec.ack.them=Math.min(rec.ack.them,v.them);
    if(gm.state!=='pre'&&(v.us>rec.ack.us||v.them>rec.ack.them||rec.absorb>0)) await scoring(rec,tm);
    if(gm.state==='in') nailbiter(rec,tm);
    if(gm.state==='post'&&gm.completed&&prev.state!=='post') final(rec);
  }
  function kickoff(rec){ if(seen.kicks.has(rec.id)) return; set('kicks',rec.id); fire('sports:kickoff',{...base(rec,rec.team)}); }
  function final(rec){ W.info.delete(rec.league+':'+rec.team.id); // the cached schedule still calls this game upcoming: re-read it next poll
    if(seen.finals.has(rec.id)) return; set('finals',rec.id); const v=rec.v; fire('sports:final',{...base(rec,rec.team),us:v.us,them:v.them,won:v.won}); }
  function nailbiter(rec){ const L=LEAGUES[rec.league], v=rec.v; if(seen.close.has(rec.id)||(rec.period||0)<L.final||Math.abs(v.us-v.them)>L.close) return;
    set('close',rec.id); fire('sports:close',{...base(rec,rec.team),us:v.us,them:v.them,period:rec.period,clock:rec.clock}); }
  async function scoring(rec,tm){
    const v=rec.v, mySide=v.home?'home':'away'; let plays=null;
    try{ plays=parseScoringPlays(await get(urls.summary(rec.league,rec.id)),rec.sport); }catch(e){ plays=null; }
    for(const p of plays||[]){ if(seen.ids.has(p.id)) continue; set('ids',p.id);
      const mine=p.side===mySide, after=mine?(mySide==='home'?p.home:p.away):(mySide==='home'?p.away:p.home), k=mine?'us':'them';
      if(after<=rec.ack[k]) continue; // happened before our baseline (or already covered by a score-only cheer)
      rec.ack[k]=after; const us=mySide==='home'?p.home:p.away, them=mySide==='home'?p.away:p.home;
      score(rec,tm,{mine,kind:p.kind,points:p.points,us,them,period:p.period,clock:p.clock,eventLevel:true,playText:p.text,playId:p.id}); }
    if(rec.absorb>0) rec.absorb--;
    if(v.us<=rec.ack.us&&v.them<=rec.ack.them){ rec.pending=null; return; }
    // the summary already explains the current score with plays we know (e.g. a score flickered down and back up): nothing new
    const lp=plays?.at(-1); if(lp&&(mySide==='home'?lp.home===v.us&&lp.away===v.them:lp.away===v.us&&lp.home===v.them)&&seen.ids.has(lp.id)){ rec.ack={us:v.us,them:v.them}; rec.pending=null; return; }
    // the summary often lags the scoreboard by a few seconds: give it one more poll before falling back to "X just scored"
    if(plays&&!rec.pending){ rec.pending=now(); return; }
    rec.pending=null; rec.absorb=3; // re-read the summary for a few polls so the play behind this fallback is marked seen, never cheered twice
    for(const [k,mine] of [['us',true],['them',false]]){ const d=v[k]-rec.ack[k]; if(d<=0) continue; rec.ack[k]=v[k];
      score(rec,tm,{mine,kind:'score',points:d,us:v.us,them:v.them,period:rec.period,clock:rec.clock,eventLevel:false}); }
  }
  function score(rec,tm,e){ const d={...base(rec,tm),mine:e.mine,kind:e.kind,points:e.points,us:e.us,them:e.them,period:e.period??null,clock:e.clock??null,eventLevel:e.eventLevel,playId:e.playId||null};
    d.text=describeScore({teamName:tm.short||tm.name,location:tm.location||tm.name,mine:e.mine,opponent:rec.v.op.short||rec.v.opponent,kind:e.kind,points:e.points,us:e.us,them:e.them,eventLevel:e.eventLevel,playText:e.playText});
    fire('sports:score',d); }
  function trim(){ if(W.games.size<=CAP.games) return; const old=[...W.games.values()].sort((a,b)=>a.seenAt-b.seenAt).slice(0,W.games.size-CAP.games); old.forEach(g=>W.games.delete(g.id)); }
  // ---- scheduling ----
  function schedule(){ timers.clear(timer); timer=null; if(!W.running) return; if(!visible()){ W.status.state='paused'; W.status.nextAt=0; return; }
    const ds=[...W.due.values()]; if(!ds.length){ W.status.nextAt=0; return; } const at=Math.min(...ds); W.status.nextAt=at; timer=timers.set(()=>{ W.tick(); },Math.max(1000,at-now())); }
  W.tick=async(force=false)=>{
    if(busy){ again=again||force; return busy; }
    busy=run(force); try{ await busy; }finally{ busy=null; }
    if(again){ again=false; return W.tick(true); }
  };
  async function run(force){ try{
      if(!W.running) return; if(!visible()){ W.status.state='paused'; schedule(); return; }
      await loadSeen(); const gs=groups(), t=now(); let any=false, live=false, err=null;
      for(const k of [...W.due.keys()]) if(!gs.has(k)) W.due.delete(k);
      for(const [k,g] of gs){ if(!force&&(W.due.get(k)||0)>t) continue; any=true; let d;
        try{ d=await pollGroup(g); W.fails.delete(k); W.status.lastOk=now(); }catch(e){ const n=(W.fails.get(k)||0)+1; W.fails.set(k,n); err=String(e?.message||e); d=Math.max(CADENCE.live,backoff(n)); }
        W.due.set(k,now()+d); }
      for(const g of W.games.values()) if(g.state==='in'&&gs.has(g.key)) live=true;
      if(any) W.status.error=err; W.status.state=!gs.size?'idle':W.status.error?'error':'ok';
      const ds=[...W.due.values()]; W.status.cadence=ds.length?Math.min(...ds)-now():null; W.status.live=live;
      await saveSeen(); schedule();
    }finally{ try{ onUpdate(W.snapshot()); }catch(e){ console.warn('[sports] update',e); } }
  }
  W.start=()=>{ if(W.running) return busy; W.running=true; W.status.state='ok'; return W.tick(true); };
  W.stop=()=>{ W.running=false; timers.clear(timer); timer=null; W.status.state='off'; W.status.nextAt=0; };
  // visibilitychange: hidden -> stop the timer; visible -> poll whatever is due (overdue groups run at once)
  W.onVisibility=()=>{ if(!W.running) return; if(!visible()){ timers.clear(timer); timer=null; W.status.state='paused'; W.status.nextAt=0; try{ onUpdate(W.snapshot()); }catch{} return; } return W.tick(false); };
  W.refresh=()=>{ W.due.clear(); return W.tick(true); }; // teams changed or "Check now"
  W.snapshot=()=>{ const followed=teams(), ids=new Set(followed.map(t=>t.league+':'+t.id)), t=now();
    const games=[...W.games.values()].filter(g=>ids.has(g.league+':'+g.team.id)&&(g.state!=='post'||t-(g.start||0)<36*H)).sort((a,b)=>({in:0,pre:1,post:2}[a.state]-{in:0,pre:1,post:2}[b.state])||(a.start||0)-(b.start||0));
    const have=new Set(games.map(g=>g.id)), upcoming=[], recent=[]; // next game from the schedule, or the last one when none is left
    for(const tm of followed) for(const x of W.info.get(tm.league+':'+tm.id)?.next||[]) if(!have.has(x.id)){ have.add(x.id); (x.state==='post'?recent:upcoming).push({...x,team:tm,v:view(x,tm.id)}); }
    return {games,upcoming:upcoming.sort((a,b)=>(a.start||0)-(b.start||0)),recent,status:{...W.status},teams:followed};
  };
  W._seen=()=>seen;
  return W;
}
