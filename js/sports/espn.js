// ESPN "site" API adapter: URL building + pure parsing. No fetching, no DOM, no state, so the browser watcher, the tools and the optional
// Cloudflare Worker (backend/sports-alerts) all share it. The API is UNOFFICIAL and undocumented (no key, no SLA, may change or
// disappear without notice), so every field is treated as optional and a schema change should only ever break this one file.
// CORS (checked in a real browser, Edge/Android-Chrome UA, 2026-11-30): scoreboard, summary, teams/<id>/schedule and the common/v3 team
// search answer with Access-Control-Allow-Origin *. teams/<id> and the teams lists DO NOT (curl shows the header, browsers don't get it),
// so this module deliberately has no URL builder for them: a team's next/last game comes from its schedule, team search from common/v3.
export const BASE='https://site.api.espn.com/apis/site/v2/sports';
export const SEARCH='https://site.api.espn.com/apis/common/v3/search';
export const SOURCE='ESPN (unofficial public feed)';
// final = last regulation period (for "close game late" detection), close = margin that counts as a nail-biter there.
// college: default scoreboard groups. Without them the college scoreboards only list featured games (verified 2026-11-30: FBS=80, D-I hoops=50).
export const LEAGUES={
  nfl:{path:'football/nfl',label:'NFL',sport:'football',final:4,close:8},
  cfb:{path:'football/college-football',label:'College football',sport:'football',final:4,close:8,college:'80'},
  nba:{path:'basketball/nba',label:'NBA',sport:'basketball',final:4,close:5},
  wnba:{path:'basketball/wnba',label:'WNBA',sport:'basketball',final:4,close:5},
  mcbb:{path:'basketball/mens-college-basketball',label:"Men's college basketball",sport:'basketball',final:2,close:5,college:'50'},
  wcbb:{path:'basketball/womens-college-basketball',label:"Women's college basketball",sport:'basketball',final:4,close:5,college:'50'},
  mlb:{path:'baseball/mlb',label:'MLB',sport:'baseball',final:9,close:1},
  nhl:{path:'hockey/nhl',label:'NHL',sport:'hockey',final:3,close:1},
  mch:{path:'hockey/mens-college-hockey',label:"Men's college hockey",sport:'hockey',final:3,close:1},
  mls:{path:'soccer/usa.1',label:'MLS',sport:'soccer',final:2,close:1},
  epl:{path:'soccer/eng.1',label:'Premier League',sport:'soccer',final:2,close:1},
};
export const SPORTS=['football','basketball','baseball','hockey','soccer'];
export const sportOf=l=>LEAGUES[l]?.sport||null;
const L=l=>{ const x=LEAGUES[l]; if(!x) throw new Error('unknown league '+l); return x; };
const id=v=>encodeURIComponent(String(v??'').replace(/[^\w.-]/g,''));
export const urls={
  scoreboard:(l,{date,group}={})=>{ const x=L(l), q=new URLSearchParams(); if(date) q.set('dates',String(date).replace(/\D/g,'').slice(0,8));
    const g=group||x.college; if(g){ q.set('groups',String(g).replace(/\D/g,'')); if(!group) q.set('limit','400'); } const s=q.toString(); return `${BASE}/${x.path}/scoreboard${s?'?'+s:''}`; },
  summary:(l,ev)=>`${BASE}/${L(l).path}/summary?event=${id(ev)}`,
  schedule:(l,t)=>`${BASE}/${L(l).path}/teams/${id(t)}/schedule`,
  // team search. league: ESPN filters server-side by its league slug (college hockey is not indexed: see searchLeague); sport: one of SPORTS.
  search:(q,{league,sport}={})=>{ const p=new URLSearchParams({query:String(q??'').replace(/[^\p{L}\p{N} &.'-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,60),type:'team',limit:'25'});
    if(league) p.set('league',slugOf(league)); else if(SPORTS.includes(sport)) p.set('sport',sport); return `${SEARCH}?${p}`; },
};
// ESPN league slug ('nfl', 'college-football', 'usa.1') <-> our league key. College teams share one ESPN id across sports (Penn State = 213).
export const slugOf=l=>L(l).path.split('/')[1];
export const leagueOfSlug=s=>Object.keys(LEAGUES).find(k=>LEAGUES[k].path.split('/')[1]===s)||null;
export const isCollege=l=>/college/.test(LEAGUES[l]?.path||'');
// The search index has no men's college hockey: search the school in the other college leagues and reuse its id (the schedule confirms it).
export const searchLeague=l=>l==='mch'?null:l;
// ESPN groups games by US Eastern calendar day (an 8:15 PM ET kickoff is 01:15Z the next day but listed under the ET date).
const ETF=(()=>{ try{ return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}); }catch{ return null; } })();
export const ymdET=t=>{ const d=new Date(t); if(ETF){ const p=Object.fromEntries(ETF.formatToParts(d).map(x=>[x.type,x.value])); return p.year+p.month+p.day; } return new Date(d-5*3600e3).toISOString().slice(0,10).replace(/-/g,''); };
// Scores come as '39' (scoreboard), {value:27,displayValue:'27'} (schedule), or numbers (summary).
export const num=s=>{ const v=s&&typeof s==='object'?(s.value??s.displayValue):s; const n=Number(v); return v===''||v==null||!Number.isFinite(n)?null:n; };
const str=v=>v==null?'':String(v).slice(0,120);
const hex=c=>/^[0-9a-f]{6}$/i.test(String(c||''))?String(c).toLowerCase():null;
export function parseTeam(t={}){ return {id:str(t.id),abbr:str(t.abbreviation),name:str(t.displayName||[t.location,t.name].filter(Boolean).join(' ')),short:str(t.shortDisplayName||t.name||t.nickname||t.abbreviation),location:str(t.location||t.nickname),color:hex(t.color),alt:hex(t.alternateColor)}; }
const side=c=>c?{...parseTeam(c.team),score:num(c.score),winner:typeof c.winner==='boolean'?c.winner:null}:null;
// One event (scoreboard or schedule event) -> a flat game record. Missing pieces stay null.
export function parseEvent(ev,league){
  const c=ev?.competitions?.[0]||{}, s=c.status||ev?.status||{}, ty=s.type||{}, cs=c.competitors||[];
  const home=side(cs.find(x=>x.homeAway==='home')||cs[0]), away=side(cs.find(x=>x.homeAway==='away')||cs[1]);
  const st=['pre','in','post'].includes(ty.state)?ty.state:(ty.completed?'post':'pre'), si=c.situation||null;
  return {id:str(ev?.id||c.id),league,sport:sportOf(league),name:str(ev?.name),shortName:str(ev?.shortName),start:Date.parse(c.date||ev?.date)||null,state:st,
    detail:str(ty.shortDetail||ty.detail||ty.description),period:Number.isFinite(s.period)?s.period:null,clock:s.displayClock?str(s.displayClock):null,completed:!!ty.completed,home,away,
    situation:si?{possession:si.possession?str(si.possession):null,downDistance:si.downDistanceText?str(si.downDistanceText):null,redZone:!!si.isRedZone,lastPlay:si.lastPlay?.text?str(si.lastPlay.text):null}:null};
}
export const parseScoreboard=(j,league)=>(j?.events||[]).map(e=>parseEvent(e,league)).filter(g=>g.id&&g.home&&g.away);
// teams/<id>/schedule: the team block (name, abbreviation, colour, conference) + this season's games. team.group = conference id (college).
export function parseSchedule(j,league){ const t=j?.team, g=t?.groups;
  return {team:t?.id?{...teamIn(t,league),group:g?.isConference&&g.id?str(g.id):null}:null,games:(j?.events||[]).map(e=>parseEvent(e,league)).filter(x=>x.home&&x.away)}; }
// college short name = the school ("Penn State"), not the nickname ("Nittany Lions"); pros keep the nickname ("Eagles")
const teamIn=(t,league)=>{ const x={...parseTeam(t),league}; if(isCollege(league)&&t.location) x.short=str(t.location); return x; };
// What ESPN's team page called "nextEvent": the game in progress or the next one; once the season's games are all played, the last one.
export function nextGames(games,now=Date.now()){
  const up=games.filter(g=>g.state==='in'||g.state==='pre'&&(g.start||0)>now-12*3600e3).sort((a,b)=>(a.start||0)-(b.start||0));
  if(up.length) return [up[0]];
  const last=lastResult(games); return last?[last]:[];
}
export const lastResult=games=>games.filter(g=>g.state==='post'&&g.completed).sort((a,b)=>(b.start||0)-(a.start||0))[0]||null;
// common/v3 team search -> [{...team, league}] in ESPN's relevance order, only for leagues LOOI knows (cricket, Argentine soccer... are dropped).
export function parseSearch(j){ const out=[], seen=new Set();
  for(const x of j?.items||[]){ if(x?.type&&x.type!=='team') continue; const league=leagueOfSlug(x.league); if(!league) continue;
    const tid=/^\d{1,8}$/.test(String(x.id))?String(x.id):(String(x.uid||'').match(/~t:(\d{1,8})$/)||[])[1]; if(!tid||seen.has(league+':'+tid)) continue; seen.add(league+':'+tid);
    out.push(teamIn({...x,id:tid},league)); }
  return out; }
// The game from one team's point of view.
export function view(g,teamId){
  const home=g.home?.id===String(teamId), me=home?g.home:g.away, op=home?g.away:g.home, pos=g.situation?.possession;
  const won=g.state!=='post'?null:me.winner===true?true:op.winner===true?false:(me.score!=null&&op.score!=null?(me.score>op.score?true:me.score<op.score?false:null):null);
  return {home,us:me.score??0,them:op.score??0,me,op,opponent:op.name||op.short||op.abbr,possession:pos?(pos===me.id?'us':pos===op.id?'them':null):null,won};
}
// ---- scoring plays ----
// Football: ESPN folds the PAT/2-pt try into the touchdown play (scores after the play are 7 or 6 higher), so points come from score diffs.
const FB={touchdown:'touchdown','field-goal':'field_goal',fieldgoal:'field_goal',safety:'safety','extra-point':'extra_point','two-point-conversion':'two_point','defensive-two-point-conversion':'two_point'};
export function classify(p,sport,points){
  const n=String(p?.scoringType?.name||'').toLowerCase(), a=String(p?.type?.abbreviation||'').toUpperCase(), t=(String(p?.type?.text||'')+' '+String(p?.text||'')).toLowerCase();
  if(sport==='football'){
    if(FB[n]) return FB[n];
    if(a==='TD'||/touchdown/.test(t)) return 'touchdown'; if(a==='FG'||/field goal/.test(t)) return 'field_goal'; if(a==='SF'||/\bsafety\b/.test(t)) return 'safety';
    if(a==='2PT'||/two.?point/.test(t)) return 'two_point'; if(a==='PAT'||a==='XP'||/extra point/.test(t)) return 'extra_point';
    return points>=6?'touchdown':points===3?'field_goal':points===1?'extra_point':'score'; // 2 is ambiguous (safety or 2-pt): say "score", never guess
  }
  if(sport==='basketball'){ const v=num(p?.scoreValue)??points; return /free throw/.test(t)||v===1?'free_throw':/three point|3-pt/.test(t)||v===3?'three':v===2?'basket':'score'; }
  if(sport==='hockey'||sport==='soccer') return 'goal';
  if(sport==='baseball') return 'run';
  return 'score';
}
// summary JSON -> [{id,teamId,side:'home'|'away',kind,points,home,away,text,period,clock}] in game order.
// [] = a real summary without (new) scoring plays yet (it often lags the scoreboard); null = not a summary at all.
export function parseScoringPlays(j,sport){
  let raw=Array.isArray(j?.scoringPlays)&&j.scoringPlays.length?j.scoringPlays:null;
  if(!raw&&Array.isArray(j?.plays)) raw=j.plays.filter(p=>p?.scoringPlay);
  if(!raw&&Array.isArray(j?.keyEvents)) raw=j.keyEvents.filter(p=>p?.scoringPlay);
  if(!raw) return Array.isArray(j?.scoringPlays)||j?.header?[]:null;
  const out=[]; let h=0,a=0;
  for(const p of raw){ const hs=num(p.homeScore), as=num(p.awayScore); if(hs==null||as==null||!p.id) continue;
    const dh=hs-h, da=as-a; if(dh<=0&&da<=0){ h=Math.max(h,hs); a=Math.max(a,as); continue; } // corrections / duplicates: no new points
    const sd=dh>=da?'home':'away', points=Math.max(dh,da); h=hs; a=as;
    out.push({id:str(p.id),teamId:str(p.team?.id),side:sd,kind:classify(p,sport,points),points,home:hs,away:as,text:str(p.text),period:p.period?.number??null,clock:p.clock?.displayValue?str(p.clock.displayValue):null}); }
  return out;
}
export const MAJOR=new Set(['touchdown','field_goal','goal']);
export const KIND_LABEL={touchdown:'touchdown',field_goal:'field goal',extra_point:'extra point',two_point:'two-point conversion',safety:'safety',basket:'basket',three:'three-pointer',free_throw:'free throw',goal:'goal',run:'run',score:'score'};
// Plain factual sentence for a score event (used by the bus payload, ntfy pushes and the log). Non-event-level data never names the play type.
export function describeScore({teamName,location,mine,opponent,kind,points,us,them,eventLevel,playText}){
  const who=mine?(location||teamName):opponent, sc=`${teamName} ${us}, ${opponent} ${them}.`;
  if(!eventLevel||kind==='score') return `${who} just scored${points?` ${points} point${points===1?'':'s'}`:''}! ${sc}`;
  return `${who} ${KIND_LABEL[kind]||'score'}${playText?': '+playText:''}. ${sc}`;
}
// fuzzy team match (search results, followed teams). 3 = exact name/abbr/location/nickname, 2 = word prefix, 1 = substring.
export function matchTeams(list,q){
  const w=String(q||'').toLowerCase().replace(/[^a-z0-9 &.'-]/g,' ').replace(/\s+/g,' ').trim(); if(!w) return [];
  const sc=t=>{ const f=[t.name,t.abbr,t.short,t.location].map(x=>String(x||'').toLowerCase()); if(f.includes(w)) return 3;
    if(f.some(x=>x.split(' ').some((_,i,arr)=>arr.slice(i).join(' ').startsWith(w)))) return 2; return f[0].includes(w)?1:0; };
  return list.map(t=>({t,s:sc(t)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s||a.t.name.localeCompare(b.t.name)).map(x=>({...x.t,match:x.s}));
}
// Team colours are often very dark (Eagles 06424d, Penn State 061440): lift them so tinted eyes stay visible on the black face.
export function tint(c){ const h=hex(c); if(!h) return null; const rgb=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)), m=Math.max(...rgb,1), k=m<200?200/m:1; return rgb.map(v=>Math.max(30,Math.min(255,Math.round(v*k)))); }
