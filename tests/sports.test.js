// Sports: ESPN parsing against REAL responses saved 2026-11-30 (tests/fixtures/espn, trimmed: scoreboards, summaries, teams/<id>/schedule,
// common/v3 team search), plus synthetic live sequences for the watcher. teams/<id> and teams lists are never used (no CORS in browsers).
// Mocked fetch proves our logic, not the live service: ESPN's feed is unofficial and its live-game shape (situation, summary lag) was not observable today.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {memStore} from './helpers.js'; import {rig5} from './rig5.js';
import * as espn from '../js/sports/espn.js';
import {urls,ymdET,parseScoreboard,parseScoringPlays,parseSchedule,parseSearch,nextGames,lastResult,LEAGUES,matchTeams,view,tint,classify,describeScore,num} from '../js/sports/espn.js';
import {createWatcher,CADENCE,backoff,SCHED_TTL} from '../js/sports/watcher.js';
import {createSports,planCheer,CHEER_DEFAULTS,installSports,splitQuery} from '../js/plugins/sports.js';
import {Bus} from '../js/core/bus.js';
const FX=n=>JSON.parse(fs.readFileSync(new URL('./fixtures/espn/'+n,import.meta.url)));
const clone=o=>JSON.parse(JSON.stringify(o));
// Browsers get NO CORS header from teams/<id> and the teams lists (verified in Edge, 2026-11-30): nothing may ever request them.
const FORBIDDEN=/\/teams\/[^/?]+(\?|$)|\/teams(\?|$)/;
const FETCHED=[]; // every URL the mocked fetchers in this file were asked for (checked by the last test)
// ---------- espn.js: pure parsing on real data ----------
test('URLs: league paths, ET dates, college groups (default FBS / D-I, or the conference), ids sanitised',()=>{
  assert.equal(urls.scoreboard('nfl',{date:'20261130'}),'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=20261130');
  assert.match(urls.scoreboard('cfb',{date:'20261128'}),/college-football\/scoreboard\?dates=20261128&groups=80&limit=400$/);
  assert.match(urls.scoreboard('cfb',{date:'20261128',group:'5'}),/groups=5$/);
  assert.match(urls.scoreboard('mcbb'),/mens-college-basketball\/scoreboard\?groups=50/);
  assert.equal(urls.summary('nfl','401873080'),'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873080');
  assert.equal(urls.schedule('cfb','21/../x?y'),'https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/21..xy/schedule'); assert.throws(()=>urls.schedule('xfl','1'));
  assert.equal(urls.search('Penn State',{league:'cfb'}),'https://site.api.espn.com/apis/common/v3/search?query=Penn+State&type=team&limit=25&league=college-football');
  assert.equal(urls.search('<b>Eagles</b>&x=1'),'https://site.api.espn.com/apis/common/v3/search?query=b+Eagles+b+%26x+1&type=team&limit=25','query is cleaned and encoded');
  assert.match(urls.search('caps',{sport:'hockey'}),/&sport=hockey$/); assert.doesNotMatch(urls.search('caps',{sport:'curling'}),/sport=/); assert.match(urls.search('union',{league:'mls'}),/league=usa\.1$/);
  assert.equal(ymdET('2026-12-01T01:15Z'),'20261130','8:15 PM ET Monday game is listed under Monday'); assert.equal(ymdET('2026-11-30T17:00Z'),'20261130');
});
test('scoreboard (real NFL): pre / post states, string scores, winner flags, our-team view',()=>{
  const g=parseScoreboard(FX('nfl_scoreboard.json'),'nfl'), phi=g.find(x=>x.id==='401873080'), car=g.find(x=>x.id==='401873094');
  assert.equal(phi.state,'post'); assert.equal(phi.detail,'Final'); assert.equal(phi.away.abbr,'PHI'); assert.equal(phi.away.score,39); assert.equal(phi.home.score,38);
  const v=view(phi,'21'); assert.deepEqual([v.home,v.us,v.them,v.won,v.opponent],[false,39,38,true,'Dallas Cowboys']); assert.equal(view(phi,'6').won,false);
  assert.equal(car.state,'pre'); assert.equal(car.detail,'11/30 - 8:15 PM EST'); assert.equal(car.start,Date.parse('2026-12-01T01:15Z'));
  assert.equal(g.find(x=>x.id==='401873085').detail,'Final/OT');
  const cfb=parseScoreboard(FX('cfb_scoreboard_20261128.json'),'cfb').find(x=>x.home.id==='213'||x.away.id==='213'); assert.equal(view(cfb,'213').won,true); assert.equal(view(cfb,'213').us,27);
  assert.equal(num({value:27,displayValue:'27'}),27); assert.equal(num('39'),39); assert.equal(num(undefined),null); assert.equal(num(''),null);
});
test('scoring plays (real NFL PHI 39-38 DAL): TD vs FG classification, points from score diffs (PAT folded into the TD), failed 2-pt = 6',()=>{
  const p=parseScoringPlays(FX('nfl_summary_401873080.json'),'football'); assert.equal(p.length,13);
  assert.deepEqual([p[0].kind,p[0].points,p[0].side,p[0].teamId],['touchdown',7,'home','6']);
  const fg=p[2]; assert.deepEqual([fg.kind,fg.points,fg.side,fg.away,fg.home,fg.period,fg.clock],['field_goal',3,'away',3,14,2,'8:09']);
  assert.equal(p[10].kind,'touchdown'); assert.equal(p[10].points,6,'TD + failed two-point try'); assert.match(p[10].text,/Two-Point/);
  assert.deepEqual([p[12].kind,p[12].points,p[12].away,p[12].home],['field_goal',3,39,38]);
  const s=parseScoringPlays(FX('nfl_summary_401873083.json'),'football'); const sf=s.find(x=>x.kind==='safety'); assert.equal(sf.points,2); assert.equal(sf.teamId,'7');
  assert.equal(s[0].kind,'touchdown','fumble recovery TD (type SFOP) is still a touchdown via scoringType');
  const c=parseScoringPlays(FX('cfb_summary_401858539.json'),'football'); assert.deepEqual([c.at(-1).kind,c.at(-1).teamId,c.at(-1).away,c.at(-1).home],['field_goal','213',27,26]);
});
test('scoring plays (real college basketball): only scoring plays, basket / three / free throw; points-delta fallback never guesses 2-pointers in football',()=>{
  const p=parseScoringPlays(FX('mcbb_summary_401929289.json'),'basketball'); assert.ok(p.length>5); assert.ok(p.every(x=>x.points>=1&&x.points<=3));
  for(const k of ['basket','three','free_throw']) assert.ok(p.some(x=>x.kind===k),k);
  assert.equal(classify({},'football',7),'touchdown'); assert.equal(classify({},'football',3),'field_goal'); assert.equal(classify({},'football',1),'extra_point'); assert.equal(classify({},'football',2),'score');
  assert.equal(classify({scoringType:{name:'two-point-conversion'}},'football',2),'two_point'); assert.equal(classify({},'hockey',1),'goal'); assert.equal(classify({},'baseball',2),'run');
  assert.equal(parseScoringPlays({},'football'),null,'not a summary -> null (caller falls back to score diff at once)'); assert.deepEqual(parseScoringPlays({scoringPlays:[]},'football'),[],'summary without plays yet -> []');
});
test('schedules (team block, conference, next/last game) and common/v3 team search (real data)',()=>{
  const NOW=Date.parse('2026-11-30T22:00Z');
  const s=parseSchedule(FX('cfb_schedule_213.json'),'cfb'); assert.equal(s.team.abbr,'PSU'); assert.equal(s.team.group,'5'); assert.equal(s.team.short,'Penn State','college short name is the school');
  assert.equal(s.games.length,12); assert.equal(view(s.games.at(-1),'213').us,27,'score objects {value} are normalised');
  assert.equal(nextGames(s.games,NOW)[0].id,'401858539','season over: the last game'); assert.equal(lastResult(s.games).id,'401858539');
  const n=parseSchedule(FX('nfl_schedule_21.json'),'nfl'); assert.ok(n.games.some(g=>g.state==='pre'&&g.shortName==='PHI @ ARI')); assert.equal(n.team.group,null,'NFL division is not a conference');
  assert.deepEqual([n.team.name,n.team.short,n.team.color],['Philadelphia Eagles','Eagles','06424d']); assert.equal(nextGames(n.games,NOW)[0].shortName,'PHI @ ARI'); assert.equal(lastResult(n.games).id,'401873080');
  const b=parseSchedule(FX('mcbb_schedule_213.json'),'mcbb'); assert.equal(b.team.group,'7'); const nx=nextGames(b.games,NOW)[0]; assert.equal(nx.state,'pre'); assert.match(nx.shortName,/PSU/);
  const t=parseSearch(FX('search_eagles.json')); assert.ok(t.every(x=>LEAGUES[x.league]),'only leagues LOOI knows'); assert.deepEqual([t[0].league,t[0].id,t[0].name,t[0].short,t[0].location],['nfl','21','Philadelphia Eagles','Eagles','Philadelphia']);
  const m=matchTeams(t,'eagles'); assert.equal(m[0].id,'21'); assert.equal(m[0].match,3); assert.equal(matchTeams(t,'PHI')[0].name,'Philadelphia Eagles');
  const ps=parseSearch(FX('search_penn_state.json')); assert.deepEqual(ps.map(x=>x.league+':'+x.id),['cfb:213','mcbb:213','wcbb:213']); assert.ok(ps.every(x=>x.short==='Penn State'));
  const cw=parseSearch(FX('search_cowboys.json')); assert.ok(!cw.some(x=>x.id==='289202'),'unknown league slug dropped'); assert.equal(cw[0].name,'Dallas Cowboys');
  assert.equal(parseSearch({items:[{type:'team',league:'nhl',uid:'s:70~l:90~t:23',displayName:'Washington Capitals'}]})[0].id,'23','id from uid'); assert.deepEqual(parseSearch(null),[]);
  assert.deepEqual(matchTeams(t,'zzz'),[]); assert.deepEqual(splitQuery("Penn State women's basketball"),{name:'penn state',sport:'basketball',women:true});
  assert.deepEqual(tint('06424d'),[30,171,200]); assert.equal(tint('red'),null);
});
test('describeScore: event-level names the play; score-diff fallback says "just scored", never "touchdown"',()=>{
  const a=describeScore({teamName:'Eagles',location:'Philadelphia',mine:true,opponent:'Cowboys',kind:'score',points:7,us:14,them:3,eventLevel:false});
  assert.equal(a,'Philadelphia just scored 7 points! Eagles 14, Cowboys 3.'); assert.doesNotMatch(a,/touchdown/i);
  assert.match(describeScore({teamName:'Eagles',location:'Philadelphia',mine:true,opponent:'Cowboys',kind:'field_goal',points:3,us:3,them:0,eventLevel:true,playText:'Jake Elliott 48 Yd Field Goal'}),/^Philadelphia field goal: Jake Elliott 48 Yd Field Goal\. Eagles 3, Cowboys 0\.$/);
});
// ---------- watcher: synthetic live sequences ----------
const T0=Date.parse('2026-12-06T21:00Z'); // PHI @ ARI, 4:05 PM ET kickoff 21:05Z
const EAGLES={league:'nfl',id:'21',name:'Philadelphia Eagles',abbr:'PHI',short:'Eagles',location:'Philadelphia',color:'06424d'};
const PSU={league:'cfb',id:'213',name:'Penn State Nittany Lions',abbr:'PSU',short:'Penn State',location:'Penn State',color:'061440',group:'5'};
const TEMPLATE=FX('nfl_scoreboard.json').events.find(e=>e.id==='401873080');
function ev({id='9001',state='in',home=['22','ARI','Arizona Cardinals','Cardinals'],away=['21','PHI','Philadelphia Eagles','Eagles'],hs=0,as=0,period=1,clock='15:00',date='2026-12-06T21:05Z',hw,aw}){
  const e=clone(TEMPLATE); e.id=id; e.date=date; const c=e.competitions[0]; c.id=id; c.date=date;
  c.status={clock:0,displayClock:clock,period,type:{state,completed:state==='post',shortDetail:state==='post'?'Final':state==='pre'?'12/6 - 4:05 PM EST':`${clock} - ${period}th`}};
  const mk=([tid,ab,dn,sh],ha,s,w)=>({id:tid,homeAway:ha,score:String(s),...(w!=null?{winner:w}:{}),team:{id:tid,abbreviation:ab,displayName:dn,shortDisplayName:sh,location:dn.split(' ')[0]}});
  c.competitors=[mk(home,'home',hs,hw),mk(away,'away',as,aw)]; return e; }
const play=(id,team,as,hs,abbr='TD',name='touchdown',text='')=>({id,team:{id:team},awayScore:as,homeScore:hs,type:{abbreviation:abbr,text},scoringType:{name},period:{number:1},clock:{displayValue:'5:00'},text});
function sim({teams=[EAGLES],store=memStore(),visible=()=>true}={}){
  const S={t:T0,board:[ev({state:'pre'})],summary:{scoringPlays:[]},summaryStatus:200,boardStatus:200,calls:[],timers:[],events:[]};
  const fetcher=async u=>{ S.calls.push(u); FETCHED.push(u); if(/\/scoreboard/.test(u)) return S.boardStatus===200?{ok:true,status:200,json:{events:S.board}}:{ok:false,status:S.boardStatus,json:null};
    if(/\/summary/.test(u)) return S.summaryStatus===200?{ok:true,status:200,json:S.summary}:{ok:false,status:S.summaryStatus,json:null};
    if(/\/teams\/\d+\/schedule$/.test(u)) return {ok:true,status:200,json:{team:{id:'21'},events:[]}}; return {ok:false,status:404,json:null}; };
  const w=createWatcher({fetcher,store,now:()=>S.t,teams:()=>teams,emit:(type,d)=>S.events.push({type,...d}),visible,timers:{set:(f,ms)=>{ S.timers.push(ms); return S.timers.length; },clear(){}}});
  S.w=w; S.poll=async(dt=20000,b)=>{ S.t+=dt; if(b) S.board=b; await w.tick(true); }; S.of=t=>S.events.filter(e=>e.type===t); S.store=store; return S; }
test('watcher: kickoff, our field goal (event-level), opponent touchdown, then final win; cadence follows game state',async()=>{
  const s=sim(); await s.w.start(); assert.equal(s.timers.at(-1),5*60000,'pre game today, 5 min before kickoff: next poll exactly at kickoff'); assert.equal(s.of('sports:kickoff').length,0);
  await s.poll(5*60000,[ev({})]); assert.equal(s.of('sports:kickoff').length,1); assert.equal(s.timers.at(-1),CADENCE.live);
  s.summary={scoringPlays:[play('p1','21',3,0,'FG','field-goal','Jake Elliott 40 Yd Field Goal')]}; await s.poll(20000,[ev({as:3})]);
  let sc=s.of('sports:score'); assert.equal(sc.length,1); assert.deepEqual([sc[0].kind,sc[0].mine,sc[0].points,sc[0].us,sc[0].them,sc[0].eventLevel,sc[0].team,sc[0].opponent],['field_goal',true,3,3,0,true,'Philadelphia Eagles','Arizona Cardinals']);
  assert.match(sc[0].text,/field goal/); assert.equal(s.calls.filter(u=>/summary/.test(u)).length,1,'summary only fetched when a score changed');
  await s.poll(20000); assert.equal(s.calls.filter(u=>/summary/.test(u)).length,1,'no change, no summary');
  s.summary.scoringPlays.push(play('p2','22',3,7)); await s.poll(20000,[ev({as:3,hs:7})]); sc=s.of('sports:score'); assert.deepEqual([sc[1].kind,sc[1].mine,sc[1].points],['touchdown',false,7]);
  await s.poll(20000,[ev({state:'post',as:24,hs:7,aw:true,hw:false,period:4})]); const f=s.of('sports:final'); assert.equal(f.length,1); assert.equal(f[0].won,true); assert.equal(f[0].us,24);
  await s.poll(20000); assert.equal(s.of('sports:final').length,1,'final announced once'); assert.equal(s.timers.at(-1),CADENCE.idle,'no live or upcoming game today: hourly');
});
test('watcher: dedupe across reload (kv sports.seen) — an old score is never re-cheered; scores from while LOOI was closed are not announced',async()=>{
  const store=memStore(); let s=sim({store}); s.board=[ev({as:3})]; s.summary={scoringPlays:[play('p1','21',3,0,'FG','field-goal')]};
  await s.w.start(); assert.equal(s.of('sports:score').length,0,'first sighting of a live game = baseline only');
  s.summary.scoringPlays.push(play('p2','21',10,0)); await s.poll(20000,[ev({as:10})]); assert.equal(s.of('sports:score').length,1); assert.deepEqual((await store.get('sports.seen')).ids.sort(),['p1','p2']);
  // reload: new watcher, same store; the game has moved on while LOOI was closed (17-0), then a new field goal (20-0)
  s=sim({store}); s.board=[ev({as:17})]; s.summary={scoringPlays:[play('p1','21',3,0,'FG','field-goal'),play('p2','21',10,0),play('p3','21',17,0)]}; await s.w.start(); assert.equal(s.of('sports:score').length,0);
  s.summary.scoringPlays.push(play('p4','21',20,0,'FG','field-goal')); await s.poll(20000,[ev({as:20})]); const sc=s.of('sports:score'); assert.equal(sc.length,1); assert.equal(sc[0].kind,'field_goal'); assert.equal(sc[0].playId,'p4');
  assert.equal(s.of('sports:kickoff').length,0,'joined mid-game: no kickoff');
});
test('watcher: summary unavailable -> immediate score-diff event (eventLevel:false, "just scored", never "touchdown"); summary lagging -> one poll grace',async()=>{
  let s=sim(); s.board=[ev({})]; await s.w.start(); s.summaryStatus=500; await s.poll(20000,[ev({as:7})]);
  let sc=s.of('sports:score'); assert.equal(sc.length,1); assert.deepEqual([sc[0].kind,sc[0].points,sc[0].eventLevel,sc[0].mine],['score',7,false,true]); assert.match(sc[0].text,/^Philadelphia just scored 7 points!/); assert.doesNotMatch(sc[0].text,/touchdown/i);
  s=sim(); s.board=[ev({})]; await s.w.start(); s.summary={scoringPlays:[]}; await s.poll(20000,[ev({as:3})]); assert.equal(s.of('sports:score').length,0,'summary has not caught up: wait one poll');
  s.summary={scoringPlays:[play('x1','21',3,0,'FG','field-goal')]}; await s.poll(20000); sc=s.of('sports:score'); assert.equal(sc.length,1); assert.equal(sc[0].kind,'field_goal'); assert.equal(sc[0].eventLevel,true);
  s.summary={scoringPlays:[play('x1','21',3,0,'FG','field-goal')]}; await s.poll(20000,[ev({hs:2,as:3})]); await s.poll(20000); sc=s.of('sports:score'); assert.equal(sc.length,2); assert.deepEqual([sc[1].mine,sc[1].kind,sc[1].points,sc[1].eventLevel],[false,'score',2,false],'still missing after the grace poll: fallback');
  s.summary.scoringPlays.push(play('x2','22',3,2,'SF','safety')); await s.poll(20000); assert.equal(s.of('sports:score').length,2,'late summary play is not double-announced');
  await s.poll(20000,[ev({hs:0,as:3})]); await s.poll(20000,[ev({hs:2,as:3})]); await s.poll(20000); assert.equal(s.of('sports:score').length,2,'a score correction down and back up is not a new score');
});
test('watcher: final loss, nail-biter once in the 4th, two followed teams in the same league share one scoreboard request',async()=>{
  const s=sim({teams:[EAGLES,{...EAGLES,id:'22',name:'Arizona Cardinals',short:'Cardinals',location:'Arizona'}]}); s.board=[ev({period:4,as:17,hs:20,clock:'5:00'})]; await s.w.start();
  assert.equal(s.of('sports:close').length,1); assert.equal(s.calls.filter(u=>/scoreboard/.test(u)).length,1,'one scoreboard per league per poll');
  await s.poll(20000); assert.equal(s.of('sports:close').length,1);
  await s.poll(20000,[ev({state:'post',period:4,as:17,hs:20,aw:false,hw:true})]); const f=s.of('sports:final'); assert.equal(f.length,1,'the same game is processed once'); assert.equal(f[0].won,false);
});
test('watcher: hidden page = no requests and no timer; becoming visible polls what is due; errors back off 30 s, 60 s, 120 s … capped',async()=>{
  let vis=false; const s=sim({visible:()=>vis}); s.board=[ev({})]; await s.w.start(); assert.equal(s.calls.length,0); assert.equal(s.timers.length,0); assert.equal(s.w.status.state,'paused');
  vis=true; await s.w.onVisibility(); assert.ok(s.calls.length>0); assert.equal(s.w.status.state,'ok');
  vis=false; const n=s.calls.length, nt=s.timers.length; await s.w.onVisibility(); await s.w.tick(); assert.equal(s.calls.length,n); assert.equal(s.timers.length,nt);
  vis=true; s.boardStatus=503; await s.poll(20000); assert.equal(s.w.status.state,'error'); assert.match(s.w.status.error,/503/); assert.equal(s.timers.at(-1),30000);
  await s.poll(30000); assert.equal(s.timers.at(-1),60000); await s.poll(60000); assert.equal(s.timers.at(-1),120000); assert.equal(backoff(20),30*60000);
  s.boardStatus=200; await s.poll(120000); assert.equal(s.w.status.state,'ok'); assert.equal(s.timers.at(-1),CADENCE.live);
});
test('watcher: no game today -> hourly; game later today -> 10 min',async()=>{
  const s=sim(); s.board=[]; await s.w.start(); assert.equal(s.timers.at(-1),CADENCE.idle);
  await s.poll(1000,[ev({state:'pre',date:'2026-12-07T01:15Z'})]); assert.equal(s.timers.at(-1),CADENCE.today);
});
test('review fixes: postponed game (post, not completed) is no final; payload carries location; stale cached schedule does not keep 20 s polling after the final',async()=>{
  const s=sim(); s.board=[ev({})]; await s.w.start(); s.summaryStatus=500; await s.poll(20000,[ev({as:7})]); assert.equal(s.of('sports:score')[0].location,'Philadelphia');
  const pp=ev({id:'9002',state:'post'}); pp.competitions[0].status.type={state:'post',completed:false,shortDetail:'Postponed'};
  const s2=sim(); s2.board=[ev({id:'9002',state:'pre'})]; await s2.w.start(); await s2.poll(60000,[pp]); assert.equal(s2.of('sports:final').length,0,'postponed is not a final');
  const s3=sim(); const live={...parseScoreboard({events:[ev({})]},'nfl')[0]}; s3.board=[ev({})];
  const s3calls=[]; s3.w=createWatcher({fetcher:async u=>{ s3calls.push(u); FETCHED.push(u); return /\/teams\/21\/schedule$/.test(u)?{ok:true,status:200,json:{team:{id:'21'},events:[ev({})]}}:{ok:true,status:200,json:{events:s3.board}}; },now:()=>s3.t,teams:()=>[EAGLES],emit(){},timers:{set:(f,ms)=>{ s3.timers.push(ms); return 1; },clear(){}}});
  await s3.w.start(); assert.equal(s3.timers.at(-1),CADENCE.live); assert.equal(live.state,'in'); assert.equal(s3calls.filter(u=>/schedule/.test(u)).length,1);
  s3.t+=20000; await s3.w.tick(true); assert.equal(s3calls.filter(u=>/schedule/.test(u)).length,1,'schedule is cached between live polls');
  s3.t+=20000; s3.board=[ev({state:'post',as:24,hs:7,aw:true,hw:false,period:4})]; await s3.w.tick(true); assert.equal(s3.timers.at(-1),CADENCE.idle,'cached "in" schedule game is overridden by the fresh final');
  s3.t+=CADENCE.idle; await s3.w.tick(true); assert.equal(s3calls.filter(u=>/schedule/.test(u)).length,2,'our game ended: schedule re-read (it still listed the game as upcoming)');
  s3.t+=CADENCE.idle; await s3.w.tick(true); assert.equal(s3calls.filter(u=>/schedule/.test(u)).length,2); s3.t+=SCHED_TTL; await s3.w.tick(true); assert.equal(s3calls.filter(u=>/schedule/.test(u)).length,3,'then every SCHED_TTL');
});
test('watcher: team next/last game comes from the schedule (never teams/<id>); snapshot shows it as coming up',async()=>{
  const calls=[], sched=FX('nfl_schedule_21.json'); const w=createWatcher({now:()=>Date.parse('2026-11-30T22:00Z'),teams:()=>[EAGLES],timers:{set:()=>1,clear(){}},
    fetcher:async u=>{ calls.push(u); FETCHED.push(u); return /schedule$/.test(u)?{ok:true,status:200,json:sched}:{ok:true,status:200,json:{events:[]}}; }});
  await w.start(); assert.deepEqual(calls.map(u=>u.replace(/^.*\/sports\//,'')),['football/nfl/teams/21/schedule','football/nfl/scoreboard?dates=20261130']);
  const up=w.snapshot().upcoming; assert.equal(up.length,1); assert.equal(up[0].shortName,'PHI @ ARI'); assert.equal(up[0].v.opponent,'Arizona Cardinals');
});
test('installSports: an opponent score does not use up the cooldown for our next cheer',async()=>{
  const r=await rig5(), bus=new Bus(), offers=[]; let t=1e6;
  const F={pm:r.pm,bus,store:r.store,now:()=>t,arbiter:{offer:o=>{ offers.push(o); return {action:'emote'}; }},choreo:{play:()=>({ok:true})},reg:{has:()=>true},env:{mode:()=>'awake'},proactive:{inQuietHours:()=>false}};
  const api=installSports(F,{autostart:false,rng:()=>0,fetcher:async()=>({ok:false,status:0,json:null})});
  const b={gameId:'g1',league:'nfl',teamId:'21',team:'Philadelphia Eagles',short:'Eagles',location:'Philadelphia',color:'06424d',opponent:'Arizona Cardinals'};
  bus.emit('sports:score',{...b,mine:false,kind:'touchdown',points:7,us:0,them:7,playId:'o1'}); await new Promise(r=>setTimeout(r,5));
  t+=20000; bus.emit('sports:score',{...b,mine:true,kind:'touchdown',points:7,us:7,them:7,playId:'m1'}); await new Promise(r=>setTimeout(r,5));
  assert.equal(offers.length,2); assert.equal(offers[1].move,'flyeaglesfly');
  t+=20000; bus.emit('sports:score',{...b,mine:true,kind:'field_goal',points:3,us:10,them:7,playId:'m2'}); await new Promise(r=>setTimeout(r,5)); assert.equal(offers.length,2,'our own cooldown still applies');
  api.stop();
});
// ---------- cheering ----------
const S0={...CHEER_DEFAULTS}, base={gameId:'g1',league:'nfl',teamId:'21',team:'Philadelphia Eagles',short:'Eagles',location:'Philadelphia',color:'06424d',opponent:'Arizona Cardinals',us:7,them:0};
const rng0=()=>0;
test('planCheer: Eagles TD -> flyeaglesfly in team colour, importance .8; FG line says field goal; score-diff wording; opponent; finals',()=>{
  const td=planCheer('score',{...base,mine:true,kind:'touchdown',points:7,eventLevel:true,playId:'p1'},S0,{now:1e6,rng:rng0});
  assert.equal(td.cat,'sports'); assert.equal(td.move,'flyeaglesfly'); assert.deepEqual(td.moveOpts.color,[30,171,200]); assert.equal(td.importance,.8); assert.equal(td.text.split(' ')[0],'TOUCHDOWN!'); assert.match(td.key,/p1$/);
  const psu=planCheer('score',{...base,league:'cfb',teamId:'213',short:'Penn State',mine:true,kind:'touchdown',points:7},S0,{rng:rng0}); assert.equal(psu.move,'wearepennstate');
  const fg=planCheer('score',{...base,mine:true,kind:'field_goal',points:3},S0,{rng:rng0}); assert.match(fg.text,/field goal/i); assert.equal(fg.move,'fieldgoal_cheer'); assert.equal(fg.importance,.6);
  for(const r of [0,.5,.99]){ const sc=planCheer('score',{...base,mine:true,kind:'score',points:7,eventLevel:false},S0,{rng:()=>r}); assert.match(sc.text,/^Philadelphia just scored!/); assert.doesNotMatch(sc.text,/touchdown|six|field goal/i); }
  const xp=planCheer('score',{...base,mine:true,kind:'extra_point',points:1},S0,{rng:rng0}); assert.equal(xp.importance,.3);
  const opp=planCheer('score',{...base,mine:false,kind:'touchdown',points:7},S0,{rng:rng0}); assert.equal(opp.move,'opp_scores'); assert.equal(opp.text,null,'normal intensity: opponent scores are only a sad face');
  const win=planCheer('final',{...base,us:24,them:17,won:true},S0,{rng:rng0}); assert.equal(win.move,'bigwin'); assert.equal(win.importance,.8); assert.match(win.text,/EAGLES WIN! 24 to 17!/);
  const loss=planCheer('final',{...base,us:17,them:24,won:false},S0,{rng:rng0}); assert.equal(loss.move,'tough_loss'); assert.match(loss.text,/24 to 17/); assert.equal(loss.emotion,'sad');
  assert.equal(planCheer('kickoff',base,S0,{rng:rng0}).move,'kickoff_hype'); assert.equal(planCheer('close',base,S0,{rng:rng0}).move,'nailbiter');
  const fb=planCheer('score',{...base,mine:true,kind:'touchdown',points:7},S0,{rng:rng0,has:id=>!['flyeaglesfly','touchdown'].includes(id)}); assert.equal(fb.move,'celebrate','missing move ids degrade to an existing move');
});
test('planCheer: cooldown, major-only, spoken off, visual off, quiet hours, intensity, sports filter, master switch',()=>{
  const e={...base,mine:true,kind:'extra_point',points:1}, td={...base,mine:true,kind:'touchdown',points:7};
  assert.equal(planCheer('score',td,S0,{now:100000,lastAt:100000-44000}),null,'inside the 45 s cooldown'); assert.ok(planCheer('score',td,S0,{now:100000,lastAt:100000-46000}));
  assert.ok(planCheer('final',{...base,won:true},S0,{now:100000,lastAt:99999}),'finals ignore the cooldown');
  const M={...S0,majorOnly:true}; assert.equal(planCheer('score',e,M),null); assert.ok(planCheer('score',td,M)); assert.equal(planCheer('kickoff',base,M),null); assert.equal(planCheer('score',{...td,mine:false},M),null);
  assert.ok(planCheer('score',{...base,mine:true,kind:'score',points:7,eventLevel:false},M),'unknown-type 7 points in football counts as major'); assert.equal(planCheer('score',{...base,mine:true,kind:'score',points:2},M),null);
  const quiet=planCheer('score',td,{...S0,spoken:false}); assert.equal(quiet.text,null); assert.ok(quiet.move);
  assert.equal(planCheer('score',td,{...S0,spoken:false,visual:false}),null); assert.equal(planCheer('score',td,{...S0,visual:false}).move,null);
  const q=planCheer('score',td,S0,{quiet:true}); assert.equal(q.text,null,'quiet hours: never talks'); assert.equal(q.moveOpts.silent,true);
  const low=planCheer('score',{...base,mine:true,kind:'field_goal',points:3},{...S0,intensity:'low'}); assert.equal(low.text,null); assert.equal(low.move,'score_cheer'); assert.equal(low.importance,.5);
  const hype=planCheer('score',td,{...S0,intensity:'hype'},{rng:rng0}); assert.equal(hype.text,hype.text.toUpperCase()); assert.match(hype.text,/FLY EAGLES FLY|GO BIRDS|E-A-G-L-E-S/); assert.equal(hype.importance,.9);
  assert.equal(planCheer('score',td,{...S0,sports:{...S0.sports,football:false}}),null); assert.equal(planCheer('score',td,{...S0,enabled:false}),null);
});
test('installSports: bus events become arbiter offers (cat sports); without an arbiter it only emotes, never speaks; cooldown counts real reactions',async()=>{
  const r=await rig5(), bus=new Bus(), offers=[], plays=[], said=[]; let t=1e6;
  const F={pm:r.pm,bus,store:r.store,now:()=>t,arbiter:{offer:o=>{ offers.push(o); return {action:'speak'}; }},choreo:{play:(id,o)=>{ plays.push([id,o]); return {ok:true}; }},reg:{has:id=>id!=='flyeaglesfly'},env:{mode:()=>'awake',muted:()=>false,say:x=>said.push(x)},proactive:{inQuietHours:()=>false}};
  const api=installSports(F,{autostart:false,rng:rng0,fetcher:async()=>({ok:false,status:0,json:null})});
  bus.emit('sports:score',{...base,mine:true,kind:'touchdown',points:7,eventLevel:true,playId:'a'}); await new Promise(r=>setTimeout(r,5));
  assert.equal(offers.length,1); assert.equal(offers[0].cat,'sports'); assert.equal(offers[0].move,'touchdown'); assert.equal(said.length,0,'speech is the arbiter\'s job');
  t+=10000; bus.emit('sports:score',{...base,mine:true,kind:'field_goal',points:3,playId:'b'}); await new Promise(r=>setTimeout(r,5)); assert.equal(offers.length,1,'cooldown');
  t+=60000; bus.emit('sports:final',{...base,won:true,us:24,them:17}); await new Promise(r=>setTimeout(r,5)); assert.equal(offers.length,2);
  api.stop();
  const r2=await rig5(), b2=new Bus(); installSports({...F,pm:r2.pm,bus:b2,arbiter:null},{autostart:false,rng:rng0,fetcher:async()=>({ok:false,status:0,json:null})});
  b2.emit('sports:score',{...base,mine:true,kind:'touchdown',points:7,playId:'z'}); await new Promise(r=>setTimeout(r,5)); assert.equal(plays.at(-1)[0],'touchdown'); assert.deepEqual(plays.at(-1)[1].color,[30,171,200]); assert.equal(said.length,0);
});
// ---------- tools ----------
function espnFetch(map){ return async u=>{ FETCHED.push(u); for(const [re,v] of map) if(re.test(u)) return typeof v==='function'?v(u):v; return {ok:false,status:404,json:null}; }; }
// common/v3 search mock: real saved answers by query, filtered by &league= / &sport= the way ESPN does it server-side
const SEARCHES={eagles:'search_eagles.json','penn state':'search_penn_state.json',cowboys:'search_cowboys.json'};
const searchMock=u=>{ const p=new URL(u).searchParams, f=SEARCHES[p.get('query').toLowerCase()], j=f?FX(f):{count:0,items:[]};
  j.items=j.items.filter(x=>(!p.get('league')||x.league===p.get('league'))&&(!p.get('sport')||x.sport===p.get('sport'))); return {ok:true,status:200,json:j}; };
test('tools: answers only from fetched data; ESPN down -> "unavailable"; schedule lists upcoming; follow/unfollow via team search (perm-gated)',async()=>{
  const r=await rig5(); let down=false; const now=()=>Date.parse('2026-11-30T22:00Z');
  const sb=FX('nfl_scoreboard.json'); sb.events=sb.events.filter(e=>e.id==='401873094'); // today: only CAR @ TB
  { const pp=createSports({now,fetcher:async u=>/scoreboard/.test(u)?{ok:true,status:200,json:{events:[(()=>{ const e=clone(sb.events[0]); e.competitions[0].status.type={state:'post',completed:false,shortDetail:'Postponed'}; return e; })()]}}:{ok:false,status:404,json:null}}); pp.init({cfg:{teams:[{league:'nfl',id:'29',name:'Carolina Panthers',short:'Panthers'}]}});
    const y=await pp.api.scores({}); assert.equal(y.games[0].status,'not played'); assert.equal(y.games[0].result,undefined); assert.equal(y.games[0].us,undefined,'no 0-0 "final" for a postponed game'); pp.api.stop(); }
  const ok=j=>({ok:true,status:200,json:j}), live=espnFetch([[/nfl\/scoreboard/,ok(sb)],[/nfl\/teams\/21\/schedule/,ok(FX('nfl_schedule_21.json'))],[/common\/v3\/search/,searchMock],
    [/college-football\/scoreboard/,ok(FX('cfb_scoreboard_20261128.json'))],[/college-football\/teams\/213\/schedule/,ok(FX('cfb_schedule_213.json'))]]);
  const fetcher=async u=>down?{ok:false,status:0,json:null}:live(u);
  r.pm.register(createSports({fetcher,now}));
  let x=await r.tools.run('sports_scores',{team:'Eagles'}); assert.equal(x.ok,true); const g=x.games[0];
  assert.deepEqual([g.team,g.status,g.us,g.them,g.result,g.opponent],['Philadelphia Eagles','final',39,38,'won','Dallas Cowboys'],'no game today: last result from the schedule, real numbers only'); assert.match(x.source,/unofficial/);
  assert.deepEqual([g.next.opponent,g.next.home_away,g.next.start],['Arizona Cardinals','away','2026-12-06T21:05:00.000Z'],'plus the next game');
  x=await r.tools.run('sports_scores',{}); assert.equal(x.games.length,2); assert.equal(x.games[1].team,'Penn State Nittany Lions'); assert.equal(x.games[1].status,'final'); assert.equal(x.games[1].us,27);
  x=await r.tools.run('sports_schedule',{team:'eagles',next:2}); assert.equal(x.ok,true); assert.equal(x.schedules[0].games.length,2); assert.equal(x.schedules[0].games[0].opponent,'Arizona Cardinals'); assert.equal(x.schedules[0].games[0].home_away,'away');
  down=true; x=await r.tools.run('sports_scores',{team:'Eagles'}); assert.equal(x.ok,false); assert.match(x.error,/unavailable/); assert.equal(x.games,undefined);
  x=await r.tools.run('sports_schedule',{}); assert.equal(x.ok,false); assert.match(x.error,/unavailable/);
  down=false; x=await r.tools.run('sports_follow',{team:'Cowboys'}); assert.equal(x.ok,true); assert.equal(x.following,'Dallas Cowboys'); assert.equal(r.pm.conf('sports').config.teams.length,3);
  x=await r.tools.run('sports_follow',{team:'Cowboys',remove:true}); assert.equal(x.ok,true); assert.equal(r.pm.conf('sports').config.teams.length,2);
  x=await r.tools.run('sports_follow',{team:'Nonexistent Llamas',league:'nfl'}); assert.equal(x.ok,false); assert.match(x.error,/no team matching/);
  await r.pm.setPerm('sports','teams.edit',false); x=await r.tools.run('sports_follow',{team:'Cowboys'}); assert.equal(x.ok,false); assert.equal(x.needs,'permission');
  const hint=r.pm.get('sports').hint; assert.ok(hint instanceof RegExp); for(const s of ['did the eagles win','what time do the birds play','penn state score']) assert.ok(hint.test(s),s); assert.ok(!hint.test('turn on the lights'));
  r.pm.conf('sports').config.teams.push({league:'nhl',id:'15',name:'Washington Capitals',short:'Capitals',location:'Washington'}); assert.ok(hint.test('how are the capitals doing'),'followed team names match too');
});
// ---------- tab ----------
test('Sports tab: renders untrusted team names / status as text, shows live card, "only while LOOI is open", follow & settings work',async()=>{
  const dom=new JSDOM('<!doctype html><body></body>'), document=dom.window.document;
  const h=(tag,props={},...kids)=>{ const e=document.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); } for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c))); return e; };
  const {installSportsTab}=await import('../js/ui/sports.js'); const EVIL='<img src=x onerror=alert(1)>';
  const team={league:'nfl',id:'21',name:EVIL,short:EVIL,color:'06424d;background:url(x)'}; let settings={...CHEER_DEFAULTS}; const followed=[];
  const g={id:'1',league:'nfl',state:'in',period:4,clock:'2:00',detail:'2:00 - 4th '+EVIL,team,home:{id:'22',short:'<b>Cards</b>',score:20},away:{id:'21',short:EVIL,score:17},situation:{possession:'21',downDistance:'3rd & 4 at ARI 30'},start:Date.now()};
  g.v=view(g,'21');
  const api={teams:()=>[team],settings:()=>settings,setSettings:async p=>{ settings={...settings,...p}; },snapshot:()=>({games:[g],upcoming:[],status:{state:'ok',lastOk:Date.now(),cadence:20000,live:true},teams:[team]}),onUpdate:()=>()=>{},refresh:async()=>{},
    unfollow:async()=>({ok:true,removed:EVIL}),search:async()=>({ok:true,teams:[{league:'nfl',id:'6',name:'Dallas Cowboys',abbr:'DAL',color:'002a5c'}]}),follow:async t=>{ followed.push(t); return {ok:true,following:t.name}; }};
  const R={}, TABS=[]; let renders=0; installSportsTab({ext:{R,TABS,h,render:()=>{ renders++; },toast(){}}},api); assert.deepEqual(TABS,[['sports','Sports']]);
  const box=document.createElement('div'); document.body.append(box); box.append(...await R.sports());
  assert.equal(box.querySelectorAll('img,b b').length,0,'no markup from data'); assert.ok(box.textContent.includes(EVIL)); assert.ok(box.textContent.includes('<b>Cards</b>'));
  assert.match(box.textContent,/only while LOOI is open/); assert.match(box.textContent,/unofficial/); assert.match(box.textContent,/LIVE/); assert.match(box.textContent,/3rd & 4 at ARI 30/); assert.match(box.textContent,/every 20 s/);
  assert.ok(![...box.querySelectorAll('.sp-dot')].some(d=>/url/.test(d.getAttribute('style')||'')),'invalid colours are never put in style');
  const q=box.querySelector('.sp-search input'); q.value='cowboys'; [...box.querySelectorAll('button')].find(b=>b.textContent==='Search').click(); await new Promise(r=>setTimeout(r,5));
  [...box.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Follow Dallas Cowboys').click(); await new Promise(r=>setTimeout(r,5)); assert.equal(followed[0].id,'6');
  const major=[...box.querySelectorAll('.sp-chk')].find(l=>/Big moments only/.test(l.textContent)).querySelector('input'); major.checked=true; major.dispatchEvent(new dom.window.Event('change')); await new Promise(r=>setTimeout(r,5)); assert.equal(settings.majorOnly,true);
  for(const b of box.querySelectorAll('button')) assert.ok(b.getAttribute('aria-label'),'every button is labelled');
});
// ---------- optional worker (backend/sports-alerts): mocked, never deployed by these tests ----------
test('sports-alerts worker: baseline first, then ntfy push naming the play; idle runs skip except every 15 min; needs a long topic',async()=>{
  const {run,teamsFrom}=await import('../backend/sports-alerts/worker.js'); const kv=new Map(), posts=[]; let board=[ev({})], summary={scoringPlays:[]};
  const env={NTFY_TOPIC:'abcdefghijklmnopqrstuvwx',STATE:{get:async k=>kv.get(k)??null,put:async(k,v)=>{ kv.set(k,v); }}};
  const fetcher=async(u,init)=>{ if(/ntfy\.sh/.test(u)){ posts.push({u,init}); return {ok:true}; } const j=/scoreboard/.test(u)?{events:board}:/summary/.test(u)?summary:null; return {ok:!!j,json:async()=>j}; };
  const t=Date.parse('2026-12-06T21:10Z'); assert.equal((await run({...env,NTFY_TOPIC:'eagles'},{fetcher,now:t})).ok,false);
  assert.equal((await run(env,{fetcher,now:t+60000})).skipped,true,'nothing known yet and minute 11: skip'); assert.equal((await run(env,{fetcher,now:t+5*60000})).ok,true); assert.equal(posts.length,0,'first sighting = baseline');
  board=[ev({as:7})]; summary={scoringPlays:[play('w1','21',7,0,'TD','touchdown','DeVonta Smith 50 Yd pass')]}; await run(env,{fetcher,now:t+6*60000});
  assert.equal(posts.length,1); assert.match(posts[0].u,/^https:\/\/ntfy\.sh\/abcdefghijklmnopqrstuvwx$/); assert.equal(posts[0].init.headers.Title,'Eagles touchdown!'); assert.match(posts[0].init.body,/DeVonta Smith/);
  await run(env,{fetcher,now:t+7*60000}); assert.equal(posts.length,1,'no change, no push'); board=[ev({as:7,hs:3})]; summary={}; await run(env,{fetcher,now:t+8*60000});
  assert.match(posts[1].init.body,/^Arizona Cardinals just scored!|^Cardinals just scored!/); assert.doesNotMatch(posts[1].init.body,/field goal/i);
  assert.deepEqual(teamsFrom('not json').map(x=>x.id),['21','213']); assert.deepEqual(teamsFrom('[{"league":"xfl","id":"1"},{"league":"nhl","id":"15","name":"Caps"}]').map(x=>x.id),['15']);
});
test('tools: off-season (no game today, no next event) -> last real result from the schedule; nothing listed -> says so, no made-up game',async()=>{
  const r=await rig5(), ok=j=>({ok:true,status:200,json:j}); let sched=FX('cfb_schedule_213.json');
  r.pm.register(createSports({now:()=>Date.parse('2026-11-30T22:00Z'),fetcher:espnFetch([[/scoreboard/,ok({events:[]})],[/teams\/\d+\/schedule/,()=>ok(sched)]])}));
  let x=await r.tools.run('sports_scores',{team:'Penn State'}); assert.deepEqual([x.games[0].status,x.games[0].us,x.games[0].them,x.games[0].result,x.games[0].opponent],['final',27,26,'won','Maryland Terrapins']);
  sched={team:sched.team,events:[]}; x=await r.tools.run('sports_scores',{team:'Penn State'}); assert.equal(x.ok,true); assert.equal(x.games[0].status,'none'); assert.equal(x.games[0].us,undefined);
  x=await r.tools.run('sports_schedule',{team:'Penn State'}); assert.equal(x.schedules[0].games.length,0); assert.match(x.schedules[0].note,/no upcoming games/);
});
test('tools: team search/follow via common/v3 search (league / sport filters, conference from the schedule, college hockey id checked); "football" = followed football teams',async()=>{
  const r=await rig5(), ok=j=>({ok:true,status:200,json:j}), now=()=>Date.parse('2026-11-30T22:00Z'), sb=FX('nfl_scoreboard.json');
  const mch=u=>{ const id=(u.match(/\/(213|103)\/schedule$/)||[])[1]; return ok(id?{team:{id,location:id==='213'?'Penn State':'Boston College',groups:{id:'62',isConference:true}},events:[]}:{events:[]}); };
  const fetcher=espnFetch([[/common\/v3\/search/,searchMock],[/nfl\/scoreboard/,ok(sb)],[/college-football\/scoreboard/,ok(FX('cfb_scoreboard_20261128.json'))],[/nfl\/teams\/21\/schedule/,ok(FX('nfl_schedule_21.json'))],
    [/mens-college-basketball\/teams\/213\/schedule/,ok(FX('mcbb_schedule_213.json'))],[/mens-college-hockey\/teams\/\d+\/schedule/,mch]]);
  const pl=createSports({fetcher,now}); r.pm.register(pl);
  let x=await r.tools.run('sports_scores',{team:'football'}); assert.equal(x.ok,true); assert.deepEqual(x.games.map(g=>g.team),['Philadelphia Eagles','Penn State Nittany Lions']);
  x=await r.tools.run('sports_scores',{team:'hockey'}); assert.equal(x.ok,false); assert.match(x.error,/isn't following any hockey team/);
  x=await r.tools.run('sports_follow',{team:'penn state basketball'}); assert.equal(x.ok,true); assert.equal(x.league,"Men's college basketball");
  let T=r.pm.conf('sports').config.teams, t=T.at(-1); assert.deepEqual([t.league,t.id,t.group,t.short],['mcbb','213','7','Penn State'],'conference id from the schedule team block');
  assert.ok(FETCHED.some(u=>/search\?query=penn\+state&type=team&limit=25&sport=basketball$/.test(u)),'sport filter sent to ESPN');
  x=await r.tools.run('sports_follow',{team:'Penn State',league:'mch'}); assert.equal(x.ok,true); t=r.pm.conf('sports').config.teams.at(-1); assert.deepEqual([t.league,t.id,t.group],['mch','213',null]);
  x=await r.tools.run('sports_follow',{team:'Eagles',league:'mch'}); assert.equal(x.ok,true,'Southern Indiana (first hit) has no college hockey schedule: the next school that does is followed'); assert.equal(x.following,'Boston College Eagles');
  assert.equal(r.pm.conf('sports').config.teams.at(-1).league,'mch'); assert.ok(FETCHED.some(u=>/mens-college-hockey\/teams\/88\/schedule$/.test(u)));
  x=await r.tools.run('sports_follow',{team:'Cowboys',league:'mch'}); assert.equal(x.ok,false); assert.match(x.error,/no team matching "Cowboys" in Men's college hockey/);
  assert.equal((await pl.api.follow({league:'mch',id:'2751',name:'Wyoming Cowboys'})).ok,false,'a borrowed id the college hockey schedule does not confirm is refused');
  const ui=await pl.api.search('cowboys','cfb'); assert.equal(ui.ok,true); assert.deepEqual(ui.teams.map(t=>t.name),['Oklahoma State Cowboys','Wyoming Cowboys','McNeese Cowboys']); assert.ok(ui.teams.every(t=>t.league==='cfb'&&/^\d+$/.test(t.id)));
  assert.deepEqual((await pl.api.search('Eagles','nfl')).teams.map(t=>[t.id,t.name,t.color]),[['21','Philadelphia Eagles','06424d']]);
  assert.deepEqual((await pl.api.search('zzzz','nfl')).teams,[]); assert.equal((await pl.api.search('x','xfl')).ok,false);
  const down=createSports({fetcher:async()=>({ok:false,status:0,json:null}),now}); assert.match((await down.api.search('eagles','nfl')).error,/unavailable/);
  down.init({cfg:{}}); const f=await down.tools.find(t=>t.name==='sports_follow').run({team:'eagles'}); assert.equal(f.ok,false); assert.match(f.error,/unavailable/);
});
test('installSports: two of our scores in one poll -> only one cheer (cooldown claimed before awaiting the arbiter); a dropped offer gives the cooldown back',async()=>{
  const r=await rig5(), bus=new Bus(), offers=[]; let t=1e6, answer='emote';
  const F={pm:r.pm,bus,store:r.store,now:()=>t,arbiter:{offer:o=>{ offers.push(o); return new Promise(res=>setTimeout(()=>res({action:answer}),2)); }},choreo:{play:()=>({ok:true})},reg:{has:()=>true},env:{mode:()=>'awake'},proactive:{inQuietHours:()=>false}};
  const api=installSports(F,{autostart:false,rng:()=>0,fetcher:async()=>({ok:false,status:0,json:null})});
  const b={gameId:'g1',league:'nfl',teamId:'21',team:'Philadelphia Eagles',short:'Eagles',location:'Philadelphia',color:'06424d',opponent:'Arizona Cardinals',mine:true};
  bus.emit('sports:score',{...b,kind:'touchdown',points:7,us:7,them:0,playId:'a1'}); bus.emit('sports:score',{...b,kind:'extra_point',points:1,us:8,them:0,playId:'a2'});
  await new Promise(r=>setTimeout(r,10)); assert.equal(offers.length,1,'same poll: one cheer');
  t+=60000; answer='drop'; bus.emit('sports:score',{...b,kind:'field_goal',points:3,us:11,them:0,playId:'a3'}); await new Promise(r=>setTimeout(r,10)); assert.equal(offers.length,2);
  t+=1000; answer='emote'; bus.emit('sports:score',{...b,kind:'field_goal',points:3,us:14,them:0,playId:'a4'}); await new Promise(r=>setTimeout(r,10)); assert.equal(offers.length,3,'the dropped one did not use up the cooldown');
  api.stop();
});
test('no browser-path URL builder ever produces teams/<id> or a teams list (no CORS there), and nothing in these tests requested one',()=>{
  assert.equal(espn.urls.team,undefined); assert.equal(espn.urls.teams,undefined);
  for(const l of Object.keys(LEAGUES)){ const built=[urls.scoreboard(l),urls.scoreboard(l,{date:'20261130',group:'5'}),urls.summary(l,'401873080'),urls.schedule(l,'213'),urls.schedule(l,'21/../x'),urls.search('eagles',{league:l}),urls.search('eagles')];
    for(const u of built) assert.doesNotMatch(u,FORBIDDEN,u); }
  for(const [k,fn] of Object.entries(urls)) assert.doesNotMatch(String(fn(Object.keys(LEAGUES)[0],'1')),FORBIDDEN,k);
  for(const f of ['../js/sports/espn.js','../js/sports/watcher.js','../js/plugins/sports.js','../js/ui/sports.js','../backend/sports-alerts/worker.js']){
    const src=fs.readFileSync(new URL(f,import.meta.url),'utf8'); assert.doesNotMatch(src,/urls\.teams?\(|\/teams['`]|\/teams\/\$\{[^}]*\}['`]/,f+' builds no teams/<id> URL'); }
  assert.ok(FETCHED.length>30,'the mocked fetchers above were exercised'); const bad=FETCHED.filter(u=>FORBIDDEN.test(u)); assert.deepEqual(bad,[]);
  assert.ok(FETCHED.some(u=>/\/teams\/\d+\/schedule$/.test(u))&&FETCHED.some(u=>/common\/v3\/search/.test(u)));
});
