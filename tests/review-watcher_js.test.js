// Review fix: the sports watcher must not cheer "Kickoff!" for a game it first sees (or sees again) long after the start.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import {memStore} from './helpers.js';
import {createWatcher} from '../js/sports/watcher.js';
const clone=o=>JSON.parse(JSON.stringify(o));
const TEMPLATE=JSON.parse(fs.readFileSync(new URL('./fixtures/espn/nfl_scoreboard.json',import.meta.url))).events.find(e=>e.id==='401873080');
const START=Date.parse('2026-12-06T21:05Z'), MIN=60000;
const EAGLES={league:'nfl',id:'21',name:'Philadelphia Eagles',abbr:'PHI',short:'Eagles',location:'Philadelphia',color:'06424d'};
function ev({state='in',hs=0,as=0,period=1,clock='15:00'}={}){
  const e=clone(TEMPLATE), date='2026-12-06T21:05Z'; e.id='9001'; e.date=date; const c=e.competitions[0]; c.id='9001'; c.date=date;
  c.status={clock:0,displayClock:clock,period,type:{state,completed:state==='post',shortDetail:state==='pre'?'12/6 - 4:05 PM EST':`${clock} - ${period}th`}};
  const mk=([tid,ab,dn,sh],ha,s)=>({id:tid,homeAway:ha,score:String(s),team:{id:tid,abbreviation:ab,displayName:dn,shortDisplayName:sh,location:dn.split(' ')[0]}});
  c.competitors=[mk(['22','ARI','Arizona Cardinals','Cardinals'],'home',hs),mk(['21','PHI','Philadelphia Eagles','Eagles'],'away',as)]; return e; }
function sim(t,board){
  const S={t,board,events:[],vis:true};
  const fetcher=async u=>{ if(/\/scoreboard/.test(u)) return {ok:true,status:200,json:{events:S.board}};
    if(/\/summary/.test(u)) return {ok:true,status:200,json:{scoringPlays:[]}};
    if(/\/schedule$/.test(u)) return {ok:true,status:200,json:{team:{id:'21'},events:[]}}; return {ok:false,status:404,json:null}; };
  S.w=createWatcher({fetcher,store:memStore(),now:()=>S.t,teams:()=>[EAGLES],emit:(type,d)=>S.events.push({type,...d}),visible:()=>S.vis,timers:{set:()=>1,clear(){}}});
  S.kicks=()=>S.events.filter(e=>e.type==='sports:kickoff').length; return S; }

test('watcher: a 0-0 game first seen 40 min after the start gets no kickoff cheer',async()=>{
  const s=sim(START+40*MIN,[ev({clock:'5:00'})]); await s.w.start(); assert.equal(s.kicks(),0);
  s.t+=20000; await s.w.tick(true); assert.equal(s.kicks(),0,'later polls stay quiet too');
});
test('watcher: a 0-0 game first seen a few minutes after the start still gets its kickoff',async()=>{
  const s=sim(START+4*MIN,[ev({clock:'12:00'})]); await s.w.start(); assert.equal(s.kicks(),1);
});
test('watcher: page hidden through kickoff -> pre to in seen an hour later is not cheered',async()=>{
  const s=sim(START-5*MIN,[ev({state:'pre'})]); await s.w.start(); assert.equal(s.kicks(),0);
  s.t=START+60*MIN; s.board=[ev({period:2,clock:'7:00'})]; await s.w.tick(true); assert.equal(s.kicks(),0);
});
test('watcher: delayed start while LOOI keeps polling (pre until start+25 min) still cheers the kickoff',async()=>{
  const s=sim(START-5*MIN,[ev({state:'pre'})]); await s.w.start();
  for(s.t=START;s.t<START+25*MIN;s.t+=5*MIN) await s.w.tick(true); assert.equal(s.kicks(),0);
  s.board=[ev({})]; await s.w.tick(true); assert.equal(s.kicks(),1);
});
