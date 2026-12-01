// Review regression: game reactions (force:true) must not cut a running non-interruptible top-priority move (printer_alarm).
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {memStore} from './helpers.js';
import {Bus} from '../js/core/bus.js';
import {installGames} from '../js/v5/games.js';

const flush=async()=>{ for(let i=0;i<30;i++) await Promise.resolve(); };
function clock(){ let t=1e6, q=[], id=0; return {now:()=>t,
  set(fn,ms){ q.push({id:++id,at:t+Math.max(0,ms|0),fn}); return id; }, clear(i){ q=q.filter(x=>x.id!==i); },
  async advance(ms){ const end=t+ms; for(;;){ await flush(); q.sort((a,b)=>a.at-b.at||a.id-b.id); const n=q[0]; if(!n||n.at>end) break; q.shift(); t=n.at; n.fn(); } t=end; await flush(); }}; }
function fakeTap(){ const subs=new Set(); return {gesture:null,on(fn){ subs.add(fn); return ()=>subs.delete(fn); },frame(g){ this.gesture=g; for(const f of [...subs]) f(this); }}; }
async function hold(ck,tap,g,n,ms=150){ for(let i=0;i<n;i++){ tap.frame(g); await ck.advance(ms); } }

const DEFS={printer_alarm:{id:'printer_alarm',pri:9,interruptible:false},dance:{id:'dance',pri:5,interruptible:true},
  stubborn:{id:'stubborn',pri:9,interruptible:false},rps_lose:{id:'rps_lose',pri:5},game_start:{id:'game_start',pri:5}};
function rig({withReg=true,regOnChoreo=false}={}){
  const doc=new JSDOM('<!doctype html><body></body>').window.document, ck=clock(), tap=fakeTap();
  const plays=[], reg={get:id=>DEFS[id]};
  const choreo={current:null,play(id,o){ plays.push({id,over:this.current,force:o?.force}); if(!DEFS[id]) return {ok:false,reason:'unknown'}; this.current=id; return {ok:true}; }};
  if(regOnChoreo) choreo.reg=reg;
  const F={bus:new Bus(),store:memStore(),tap,now:ck.now,vision:{on:true,interval:280},choreo,
    env:{muted:()=>false,say:()=>Promise.resolve(),speaking:()=>false},sfx:{play(){}},voice:{}};
  if(withReg) F.reg=reg;
  const api=installGames(F,{doc,timers:ck,rng:()=>0,tab:false});      // rng 0: LOOI throws rock
  return {api,ck,tap,choreo,plays,doc};
}
// start, then `running` begins (e.g. a critical printer alert), then the player throws scissors vs LOOI's rock (LOOI wins -> react()).
async function play(r,running){ await r.api.start('rps'); r.choreo.current=running; await r.ck.advance(400+1500); await hold(r.ck,r.tap,{name:'Victory',score:.9},3); }
const score=r=>r.doc.querySelector('.gm-score')?.textContent||'';

for(const [name,opts,cur] of [['F.reg',{},'stubborn'],['choreo.reg',{withReg:false,regOnChoreo:true},'stubborn'],['no registry, printer_alarm by id',{withReg:false},'printer_alarm']]){
  test(`games: a running non-interruptible pri-9 move is not cut by a game reaction (${name})`,async()=>{
    const r=rig(opts); await play(r,cur);
    assert.match(score(r),/LOOI 1/,'the throw was judged (react() was reached)');
    assert.equal(r.choreo.current,cur,'alarm still running');
    assert.deepEqual(r.plays.filter(p=>p.over===cur),[],'no game move was played over it');
    r.api.destroy();
  });
}
test('games: an ordinary running move is still replaced by the forced game reaction',async()=>{
  const r=rig(); await play(r,'dance');
  assert.match(score(r),/LOOI 1/);
  const hit=r.plays.find(p=>p.id==='rps_win'||p.id==='smug'); assert.ok(hit,'LOOI-wins reaction attempted'); assert.equal(hit.over,'dance'); assert.equal(hit.force,true,'still forced');
  r.api.destroy();
});
