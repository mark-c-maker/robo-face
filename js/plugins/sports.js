// Sports: live scores for the teams the owner follows (default Philadelphia Eagles + Penn State football) and automatic cheering.
// Data: ESPN's public site API (no key, UNOFFICIAL: no SLA, may change or stop; personal low-volume use only). Only endpoints that send CORS *
// are used (scoreboard, summary, teams/<id>/schedule, common/v3 team search); never teams/<id> or the teams lists (blocked in browsers). Every answer comes
// from a response fetched just now or by the watcher; when ESPN doesn't answer, LOOI says live scores are unavailable. Never invents scores.
// Watching happens only while LOOI is open and on screen (js/sports/watcher.js). Cheers go through the arbiter (cat 'sports').
import {http} from './http.js';
import {bus as globalBus} from '../core/bus.js';
import {LEAGUES,SPORTS,SOURCE,MAJOR,urls,ymdET,parseScoreboard,parseSchedule,parseSearch,nextGames,lastResult,searchLeague,isCollege,matchTeams,view,tint,sportOf} from '../sports/espn.js';
import {createWatcher} from '../sports/watcher.js';
import {installSportsTab} from '../ui/sports.js';
export const DEFAULT_TEAMS=[
  {league:'nfl',id:'21',name:'Philadelphia Eagles',abbr:'PHI',short:'Eagles',location:'Philadelphia',color:'06424d',group:null},
  {league:'cfb',id:'213',name:'Penn State Nittany Lions',abbr:'PSU',short:'Penn State',location:'Penn State',color:'061440',group:'5'}];
export const CHEER_DEFAULTS={watch:true,enabled:true,spoken:true,visual:true,intensity:'normal',cooldown:45,majorOnly:false,sports:Object.fromEntries(SPORTS.map(s=>[s,true]))};
const MAX_TEAMS=8, ORDER=['nfl','cfb','nba','mcbb','mlb','nhl','wnba','wcbb','mls','epl','mch'];
const clean=t=>t&&LEAGUES[t.league]&&/^\d{1,8}$/.test(String(t.id))?{league:t.league,id:String(t.id),name:String(t.name||'').slice(0,80),abbr:String(t.abbr||'').slice(0,8),short:String(t.short||t.name||'').slice(0,40),location:String(t.location||'').slice(0,60),color:/^[0-9a-f]{6}$/i.test(t.color||'')?t.color:null,group:/^\d{1,4}$/.test(String(t.group||''))?String(t.group):null}:null;
// "penn state basketball" -> {name:'penn state', sport:'basketball', women:false}
export function splitQuery(q){ let s=String(q||'').toLowerCase().slice(0,80), sport=null; const women=/\bwomen'?s?\b|\blady\b/.test(s);
  for(const [re,sp] of [[/\b(football|nfl)\b/,'football'],[/\b(basketball|hoops|nba|wnba)\b/,'basketball'],[/\b(hockey|nhl)\b/,'hockey'],[/\b(baseball|mlb)\b/,'baseball'],[/\b(soccer|mls)\b/,'soccer']]) if(re.test(s)){ sport=sp; s=s.replace(re,' '); }
  s=s.replace(/\b(women'?s?|men'?s?|college|the|team)\b/g,' ').replace(/\s+/g,' ').trim(); return {name:s,sport,women}; }
export function createSports({fetcher=http,store=null,now=()=>Date.now(),bus=globalBus,timers,visible}={}){
  let ctx=null, W=null; const subs=new Set();
  const get=async u=>{ const r=await fetcher(u); if(!r.ok||!r.json) throw new Error(r.status?`HTTP ${r.status}`:'network'); return r.json; };
  const teams=()=>{ const t=ctx?.cfg.teams; return (Array.isArray(t)?t:DEFAULT_TEAMS).map(clean).filter(Boolean); };
  const settings=()=>{ const c=ctx?.cfg.cheer||{}; return {...CHEER_DEFAULTS,...c,sports:{...CHEER_DEFAULTS.sports,...(c.sports||{})}}; };
  const watched=()=>{ const S=settings(); return S.watch?teams().filter(t=>S.sports[sportOf(t.league)]!==false):[]; };
  const UNAVAIL='Live scores are unavailable right now: ESPN (an unofficial feed) did not answer.';
  // ESPN team search (common/v3, one request) -> candidates in the wanted leagues, each with match (3 exact .. 0 ESPN-only fuzzy hit) and
  // i (ESPN's relevance order). College hockey is not in the search index: the school's id from another college league is reused for it.
  async function searchTeams(name,{league,sport}={}){
    const sl=league?searchLeague(league):null, list=parseSearch(await get(urls.search(name,sl?{league:sl}:{sport:league?null:sport})));
    const cands=league==='mch'?list.filter(t=>isCollege(t.league)).map(t=>({...t,league:'mch'})):list;
    const seen=new Set(), out=[]; for(const t of cands){ const k=t.league+':'+t.id; if(seen.has(k)) continue; seen.add(k); out.push(t); }
    const m=new Map(matchTeams(out,name).map(x=>[x.league+':'+x.id,x.match]));
    return out.map((t,i)=>({...t,match:m.get(t.league+':'+t.id)||0,i})); }
  // League given: only there. Otherwise the usual leagues (sport / women's filter), best match first, then league order, then ESPN's order.
  async function findTeam(q,league){
    const {name,sport,women}=splitQuery(q); if(!name) return {ok:false,error:'Which team?'};
    if(league&&!LEAGUES[league]) return {ok:false,error:`Unknown league. Use one of: ${Object.keys(LEAGUES).join(', ')}.`};
    const ls=league?[league]:ORDER.filter(l=>(!sport||LEAGUES[l].sport===sport)&&(women?/^w/.test(l):!sport||!/^w/.test(l)));
    let found; try{ found=await searchTeams(name,{league,sport}); }catch{ return {ok:false,error:UNAVAIL}; }
    const cands=found.filter(t=>ls.includes(t.league)&&t.match>=2).sort((a,b)=>b.match-a.match||ls.indexOf(a.league)-ls.indexOf(b.league)||a.i-b.i);
    let best=cands[0];
    if(league==='mch'){ best=null; for(const t of cands.slice(0,4)){ // borrowed ids: the first school that really has a college hockey schedule
      try{ if(parseSchedule(await get(urls.schedule('mch',t.id)),'mch').team?.id===t.id){ best=t; break; } }catch{ return {ok:false,error:UNAVAIL}; } } }
    return best?{ok:true,team:best}:{ok:false,error:`ESPN has no team matching "${q}"${league?' in '+LEAGUES[league].label:''}.`};
  }
  async function resolve(q){ const T=teams(); if(!q) return T.length?{ok:true,teams:T}:{ok:false,error:'No teams are followed yet. Say "follow the Eagles", or add one in the Sports tab.'};
    const {name,sport,women}=splitQuery(q);
    if(!name&&sport){ const of=T.filter(t=>sportOf(t.league)===sport&&(!women||/^w/.test(t.league))); // "football scores" = the followed football teams
      return of.length?{ok:true,teams:of}:{ok:false,error:`LOOI isn't following any ${sport} team. Say "follow" and a team name first.`}; }
    const m=matchTeams(T,name).filter(t=>!sport||sportOf(t.league)===sport); if(m.length) return {ok:true,teams:m.filter(x=>x.match===m[0].match)};
    const f=await findTeam(q); return f.ok?{ok:true,teams:[clean(f.team)]}:f; }
  const iso=t=>t?new Date(t).toISOString():null;
  function fmt(g,tm){ const v=view(g,tm.id), o={team:tm.name,league:LEAGUES[g.league].label,opponent:v.opponent,home_away:v.home?'home':'away',status:{pre:'scheduled',in:'live',post:'final'}[g.state],detail:g.detail,start:iso(g.start)};
    if(g.state!=='pre'){ o.us=v.us; o.them=v.them; o.score=`${tm.short||tm.name} ${v.us}, ${v.op.short||v.opponent} ${v.them}`; }
    if(g.state==='in'){ o.period=g.period; o.clock=g.clock; if(v.possession) o.possession=v.possession==='us'?tm.short:v.op.short; if(g.situation?.downDistance) o.situation=g.situation.downDistance; }
    if(g.state==='post'&&g.completed) o.result=v.won===true?'won':v.won===false?'lost':'tie';
    if(g.state==='post'&&!g.completed){ o.status='not played'; delete o.us; delete o.them; delete o.score; } // postponed / canceled: ESPN says 'post' without a result
    return o; }
  const A={
    teams,settings,leagues:LEAGUES,source:SOURCE,
    async setSettings(p){ const c=settings(); await ctx.setCfg({cheer:{...c,...p,sports:{...c.sports,...(p.sports||{})}}}); W?.refresh(); notify(); },
    async scores({team}={}){
      const r=await resolve(team); if(!r.ok) return r; const out=[], miss=[], boards=new Map();
      for(const tm of r.teams.slice(0,4)){ try{
        const k=tm.league+'|'+(tm.group||''); if(!boards.has(k)) boards.set(k,parseScoreboard(await get(urls.scoreboard(tm.league,{date:ymdET(now()),group:tm.group})),tm.league));
        let g=boards.get(k).find(x=>x.home.id===tm.id||x.away.id===tm.id), next=null;
        if(!g){ // not on today's scoreboard: the team's schedule. A game in progress; else a result from the last 6 days (+ the next game); else the next game; else the last result.
          const games=parseSchedule(await get(urls.schedule(tm.league,tm.id)),tm.league).games, t=now(), last=lastResult(games), up=nextGames(games,t)[0];
          next=up&&up.state!=='post'?up:null; g=next?.state==='in'?next:last&&t-(last.start||0)<6*864e5?last:next||last; if(g===next) next=null; }
        const o=g?fmt(g,tm):{team:tm.name,status:'none',note:'ESPN lists no current, recent or upcoming game.'};
        if(next){ const v=view(next,tm.id); o.next={opponent:v.opponent,home_away:v.home?'home':'away',start:iso(next.start),when:next.detail}; }
        out.push(o);
      }catch{ miss.push(tm.name); } }
      if(!out.length) return {ok:false,error:UNAVAIL};
      const s=out.map(o=>o.score?`${o.score} (${o.status==='live'?o.detail||'live':o.status})`:`${o.team}: ${o.detail||o.status}`).join('; ');
      return {ok:true,source:SOURCE,as_of:iso(now()),games:out,...(miss.length?{unavailable:miss}:{}),note:'Unofficial feed; can lag TV by up to a minute.',summary:s.slice(0,160)};
    },
    async schedule({team,next=3}={}){
      const r=await resolve(team); if(!r.ok) return r; const n=Math.max(1,Math.min(5,Number(next)||3)), out=[], miss=[];
      for(const tm of r.teams.slice(0,3)){ try{ const s=parseSchedule(await get(urls.schedule(tm.league,tm.id)),tm.league);
        const up=s.games.filter(g=>g.state!=='post'&&(g.start||0)>now()-4*3600e3).sort((a,b)=>a.start-b.start).slice(0,n);
        out.push({team:tm.name,league:LEAGUES[tm.league].label,games:up.map(g=>{ const v=view(g,tm.id); return {opponent:v.opponent,home_away:v.home?'home':'away',start:iso(g.start),when:g.detail,status:g.state==='in'?'live':'scheduled'}; }),
          ...(up.length?{}:{note:'ESPN lists no upcoming games right now (season over or next game not scheduled yet).'})});
      }catch{ miss.push(tm.name); } }
      if(!out.length) return {ok:false,error:UNAVAIL.replace('Live scores are','The schedule is')};
      return {ok:true,source:SOURCE,schedules:out,...(miss.length?{unavailable:miss}:{}),summary:out.map(x=>`${x.team}: ${x.games[0]?'next vs '+x.games[0].opponent:'none listed'}`).join('; ')};
    },
    async search(q,league='nfl'){ if(!LEAGUES[league]) return {ok:false,error:'Unknown league.'}; const name=splitQuery(q).name||String(q||'').trim(); if(!name) return {ok:true,teams:[]};
      try{ const r=(await searchTeams(name,{league})).filter(t=>t.league===league).sort((a,b)=>b.match-a.match||a.i-b.i); // ESPN's fuzzy hits stay, exact ones first
        return {ok:true,teams:r.slice(0,8).map(t=>({...clean(t),match:t.match})).filter(t=>t.id)}; }catch{ return {ok:false,error:'Team search is unavailable right now (ESPN did not answer).'}; } },
    async follow(t){ const T=teams(), rec=clean(t); if(!rec) return {ok:false,error:'That team record is not valid.'};
      if(T.some(x=>x.league===rec.league&&x.id===rec.id)) return {ok:true,already:true,following:rec.name};
      if(T.length>=MAX_TEAMS) return {ok:false,error:`LOOI follows at most ${MAX_TEAMS} teams. Remove one first.`};
      // college: the schedule's team block gives the conference id (keeps college scoreboards small) and, for college hockey (id borrowed
      // from another college league), proves ESPN really has this team there. Optional otherwise: a failed read still follows.
      let sc=null; if(isCollege(rec.league)){ try{ sc=parseSchedule(await get(urls.schedule(rec.league,rec.id)),rec.league).team; }catch{ if(rec.league==='mch') return {ok:false,error:'Team search is unavailable right now (ESPN did not answer).'}; } }
      if(rec.league==='mch'&&sc?.id!==rec.id) return {ok:false,error:`ESPN lists no ${rec.name||'such team'} in ${LEAGUES.mch.label}.`};
      if(sc?.group&&LEAGUES[rec.league].college) rec.group=sc.group;
      await ctx.setCfg({teams:[...T,rec]}); W?.refresh(); notify(); return {ok:true,following:rec.name,league:LEAGUES[rec.league].label,teams:names()}; },
    async unfollow(league,id){ const T=teams(), t=T.find(x=>x.league===league&&x.id===String(id)); if(!t) return {ok:false,error:'Not followed.'};
      await ctx.setCfg({teams:T.filter(x=>x!==t)}); W?.refresh(); notify(); return {ok:true,removed:t.name,teams:names()}; },
    snapshot:()=>W?W.snapshot():{games:[],upcoming:[],recent:[],status:{state:'off'},teams:teams()},
    onUpdate(fn){ subs.add(fn); return ()=>subs.delete(fn); },
    start:()=>W?.start(), stop:()=>W?.stop(), refresh:()=>W?.refresh(),
    get watcher(){ return W; },
  };
  const names=()=>teams().map(x=>`${x.name} (${LEAGUES[x.league].label})`);
  function notify(){ const s=A.snapshot(); for(const f of [...subs]){ try{ f(s); }catch(e){ console.warn('[sports ui]',e); } } }
  const T=(name,description,parameters,run,extra={})=>({name,description,parameters:{type:'object',properties:parameters,...(extra.required?{required:extra.required}:{})},run,activity:extra.activity,perm:extra.perm});
  const team={type:'string',description:'team name; omit for followed teams'};
  const words=/\b(score|scores|scoring|game|games|match|playing|play next|kick ?off|tip ?off|touchdown|who won|did .{1,30} (win|lose)|schedule|standings|sports?|football|basketball|hockey|baseball|soccer|nfl|nba|wnba|nhl|mlb|mls|ncaa|eagles|birds|penn state|nittany|psu|follow(ing)?|team)\b/i;
  // a real RegExp (router calls .test) that also matches the names of teams followed later
  class Hint extends RegExp{ test(s){ if(super.test(s)) return true; const t=String(s||'').toLowerCase(); return teams().some(x=>[x.short,x.location].some(n=>n&&n.length>2&&t.includes(n.toLowerCase()))); } }
  return {id:'sports',name:'Sports',icon:'🏈',enabledByDefault:true,description:'live scores, schedules and cheering for followed teams (ESPN public feed, unofficial)',
    hint:new Hint(words.source,'i'),
    permissions:[{id:'teams.edit',label:'Change which teams LOOI follows',risk:'write',default:true}], // local preference only; nothing outside the phone changes
    fields:[],
    tools:[
      T('sports_scores','Live or latest score for a team (default: followed teams). Status, period, clock.',{team},a=>A.scores(a),{activity:a=>`🏈 score ${a.team||''}`.trim()}),
      T('sports_schedule','Upcoming games for a team (default: followed teams).',{team,next:{type:'integer',description:'how many, 1-5'}},a=>A.schedule(a),{activity:a=>`🗓️ games ${a.team||''}`.trim()}),
      T('sports_follow','Follow or unfollow a team for live scores and cheering.',{team:{type:'string'},league:{type:'string',enum:Object.keys(LEAGUES)},remove:{type:'boolean'}},async a=>{
        if(a.remove){ const m=matchTeams(teams(),splitQuery(a.team).name).filter(x=>!a.league||x.league===a.league); if(!m.length) return {ok:false,error:`LOOI isn't following "${a.team}".`}; return A.unfollow(m[0].league,m[0].id); }
        const f=await findTeam(a.team,a.league); if(!f.ok) return f; return A.follow(f.team); },{perm:'teams.edit',required:['team'],activity:a=>`${a.remove?'unfollow':'follow'} ${a.team}`}),
    ],
    init(c){ ctx=c; if(!W) W=createWatcher({fetcher,store,now,teams:watched,emit:(t,d)=>bus.emit(t,d),onUpdate:()=>notify(),...(timers?{timers}:{}),...(visible?{visible}:{})}); },
    api:A};
}
// ---------- cheering ----------
const IMP={touchdown:.8,field_goal:.6,extra_point:.3,two_point:.5,safety:.7,goal:.8,run:.55,three:.45,basket:.35,free_throw:.2,score:.6};
const CHANT={'nfl:21':['FLY EAGLES FLY!','GO BIRDS!','E-A-G-L-E-S, EAGLES!'],'213':['WE ARE… PENN STATE!',"Let's go Nittany Lions!"]};
const LINES={
  touchdown:["TOUCHDOWN! THAT'S SIX!",'TOUCHDOWN {S}!','Into the end zone! TOUCHDOWN!'],
  field_goal:['Field goal is GOOD! Three points!',"It's good! {s} field goal!",'Field goal! Right down the middle!'],
  extra_point:['Extra point is good.','And the extra point. Nice.'],
  two_point:['Two-point conversion! YES!','They went for two and GOT IT!'],
  safety:['SAFETY! Two points for the defense!','Safety! The defense scores!'],
  basket:['Bucket!','Nice basket, {s}!'], three:['THREE! From downtown!','Splash! Three for {s}!'], free_throw:["Free throw's good."],
  goal:['GOAL! GOAL! GOAL!','{S} SCORE! GOAL!'], run:['Run scores! Go {s}!','{s} put a run on the board!'],
  score:['{L} just scored!','{L} just scored! LET\'S GO!'], // no event-level data: never name the play
  win:['{S} WIN! {a} to {b}!',"That's a WIN! {s} take it, {a} to {b}!"], loss:['Tough loss. {s} fall {a} to {b}.','Ugh. {s} lost, {a} to {b}. Next time.'], tie:['It ends in a tie, {a} all.'],
  close:["This one's close… I can't watch!",'Nail-biter! Come on, {s}!'], opp:['Aw, no. {o} scored.','Oh no. Come on, defense!'],
};
const START={football:'Kickoff!',basketball:'Tip-off!',hockey:'Puck drop!',baseball:'First pitch!',soccer:'Kickoff!'};
const pick=(arr,rng,recent)=>{ const f=arr.filter(x=>!recent.includes(x)); const p=f.length?f:arr; return p[Math.floor(rng()*p.length)%p.length]; };
const fill=(s,e)=>s.replace(/\{S\}/g,String(e.short||e.team||'').toUpperCase()).replace(/\{s\}/g,e.short||e.team||'').replace(/\{L\}/g,e.location||e.team||'').replace(/\{o\}/g,e.opponent||'They')
  .replace(/\{a\}/g,String(Math.max(e.us??0,e.them??0))).replace(/\{b\}/g,String(Math.min(e.us??0,e.them??0)));
const chantKey=e=>e.league==='nfl'&&e.teamId==='21'?'nfl:21':e.teamId==='213'&&/^(cfb|mcbb|wcbb|mch)$/.test(e.league)?'213':null;
export const isMajor=e=>MAJOR.has(e.kind)||(e.kind==='score'&&(['hockey','soccer'].includes(sportOf(e.league))||sportOf(e.league)==='football'&&e.points>=3));
// Pure: one bus event -> an arbiter offer (or null). type: score | final | kickoff | close.
export function planCheer(type,e,S,{now=0,lastAt=-1e15,has=()=>true,quiet=false,rng=Math.random,recent=[]}={}){
  if(!S.enabled||!e||S.sports?.[sportOf(e.league)]===false) return null;
  const ck=chantKey(e), team=ck?CHANT[ck]:[`LET'S GO ${String(e.short||e.team||'').toUpperCase()}!`];
  let imp, lines, moves, emotion='happy', ttl=15000;
  if(type==='score'){
    if(now-lastAt<S.cooldown*1000) return null;
    if(!e.mine){ if(S.majorOnly) return null; imp=.3; moves=['opp_scores','worried']; emotion='sad'; lines=S.intensity==='hype'?LINES.opp:null; }
    else{ if(S.majorOnly&&!isMajor(e)) return null; imp=IMP[e.kind]??.5; lines=LINES[e.kind]||LINES.score;
      moves=e.kind==='touchdown'?[...(ck==='nfl:21'?['flyeaglesfly']:ck==='213'?['wearepennstate']:[]),'touchdown','celebrate']:e.kind==='field_goal'?['fieldgoal_cheer','excited']:e.kind==='safety'?['safety_cheer','celebrate']:['score_cheer','excited']; }
  }else if(type==='final'){ ttl=60000;
    if(e.won===true){ imp=.8; lines=LINES.win; moves=['bigwin','triumph']; } else if(e.won===false){ imp=.5; lines=LINES.loss; moves=['tough_loss','disappointed']; emotion='sad'; } else { imp=.4; lines=LINES.tie; moves=['shrug']; emotion='curious'; }
  }else if(type==='kickoff'){ if(S.majorOnly) return null; imp=.5; lines=[`${START[sportOf(e.league)]||"It's game time!"} LET'S GO {S}!`,`${START[sportOf(e.league)]||'Game on!'} Here we go, {s}!`]; moves=['kickoff_hype','determined'];
  }else if(type==='close'){ if(S.majorOnly) return null; imp=.55; lines=LINES.close; moves=['nailbiter','nervous']; emotion='surprise';
  }else return null;
  if(S.intensity==='low'){ imp-=.1; if(imp<.7) lines=null; if(type==='score'&&e.mine) moves=['score_cheer',...moves.slice(-1)]; } // low: smaller moves, only the biggest moments speak
  if(S.intensity==='hype') imp=Math.min(1,imp+.1);
  let text=null;
  if(lines&&S.spoken&&!quiet){ text=fill(pick(lines,rng,recent),e);
    const big=e.mine&&(type==='score'&&isMajor(e))||type==='final'&&e.won===true;
    if(big&&(S.intensity==='hype'||rng()<.5)) text+=' '+pick(team,rng,recent);
    if(S.intensity==='hype') text=text.toUpperCase(); }
  const move=S.visual?moves.find(m=>has(m))||null:null;
  if(!text&&!move) return null;
  return {cat:'sports',key:`sports:${type}:${e.gameId}:${e.playId||`${e.kind||''}${e.us??''}-${e.them??''}`}`,importance:Math.max(0,Math.min(1,+imp.toFixed(2))),text,emotion,move,
    moveOpts:move?{color:tint(e.color)||undefined,silent:quiet||undefined}:undefined,cd:S.cooldown*1000,ttl};
}
// F: pm, bus, store, arbiter, choreo, reg, proactive, env, ext, now. opts: fetcher, rng, timers, visible, doc, tab:false
export function installSports(F,opts={}){
  const {pm,arbiter,choreo,reg,proactive,env}=F, bus=F.bus||globalBus, now=F.now||(()=>Date.now()), rng=opts.rng||Math.random, doc=opts.doc??(typeof document!=='undefined'?document:null);
  const pl=createSports({fetcher:opts.fetcher,store:F.store,now,bus,timers:opts.timers,visible:opts.visible}); pm.register(pl); const api=pl.api;
  const lastAt={mine:-1e15,opp:-1e15}; const recent=[], offs=[], log=[]; // separate cooldowns: an opponent's sad face must not swallow our next cheer
  const react=type=>async e=>{ try{
    const side=e?.mine===false?'opp':'mine';
    const plan=planCheer(type,e,api.settings(),{now:now(),lastAt:lastAt[side],has:id=>!reg?.has||reg.has(id),quiet:!!proactive?.inQuietHours?.(),rng,recent}); if(!plan) return;
    // claim the cooldown BEFORE awaiting the arbiter: a second score of ours in the same poll arrives during that await and must see it
    const prevAt=lastAt[side], at=now(); if(type==='score') lastAt[side]=at;
    let r={action:'drop'};
    if(arbiter?.offer) r=await arbiter.offer(plan)||r;
    else if(plan.move&&choreo?.play&&env?.mode?.()!=='off'){ const p=choreo.play(plan.move,{src:'app',...plan.moveOpts,silent:plan.moveOpts?.silent||env?.muted?.()||undefined}); r={action:p?.ok?'emote':'drop',reason:p?.reason}; } // no arbiter: emote only, never speak
    if(type==='score'&&r.action==='drop'&&lastAt[side]===at) lastAt[side]=prevAt; // nothing shown or said: the cooldown is not used up
    if(plan.text&&r.action==='speak'){ recent.push(plan.text); if(recent.length>8) recent.shift(); }
    log.push({type,plan,r}); if(log.length>20) log.shift();
  }catch(err){ console.warn('[sports] cheer',err); } };
  for(const t of ['score','final','kickoff','close']) offs.push(bus.on('sports:'+t,react(t)));
  const enabled=()=>pm.conf('sports')?.enabled!==false;
  offs.push(bus.on('plugin:changed',({id}={})=>{ if(id!=='sports') return; enabled()?api.start():api.stop(); }));
  if(doc?.addEventListener){ const f=()=>api.watcher?.onVisibility(); doc.addEventListener('visibilitychange',f); offs.push(()=>doc.removeEventListener('visibilitychange',f)); }
  if(enabled()&&opts.autostart!==false) api.start()?.catch?.(e=>console.warn('[sports] watcher',e));
  let tab=null; try{ if(F.ext&&opts.tab!==false) tab=installSportsTab(F,api); }catch(e){ console.warn('[sports] tab not installed:',e); }
  return {...api,plugin:pl,tab,cheers:log,stop(){ api.stop(); offs.forEach(f=>f()); }};
}
