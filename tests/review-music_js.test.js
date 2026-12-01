// Review fix: the Music tab's liveness check must treat nodes inside a closed <dialog> (sheet.close() keeps them connected) as gone,
// so the Spotify poller drops back from the 5 s "tab open" rate and the bus listeners unsubscribe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<!doctype html><body></body>',{url:'https://me.github.io/robo-face/'}); Object.assign(globalThis,{document:dom.window.document,window:dom.window});
const {installMusicTab}=await import('../js/ui/music.js');
const h=(tag,props={},...kids)=>{ const e=document.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); } for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c))); return e; };
const mkBus=()=>{ const m=new Map(); return {m,size:t=>m.get(t)?.size||0,on(t,f){ if(!m.has(t)) m.set(t,new Set()); m.get(t).add(f); return ()=>m.get(t).delete(f); },emit(t,p){ for(const f of [...(m.get(t)||[])]) f(p); }}; };
const rig=()=>{
  let t=1000; const bus=mkBus(), watchers=[], R={}, TABS=[];
  const api={last:{ts:t,playing:true,track:'Song',artist:'A',album:'B',progressMs:1000,durationMs:2000},redirectUri:()=>'https://me.github.io/robo-face/',
    watch:f=>watchers.push(f),player:async()=>({ok:true}),devices:async()=>({ok:true,devices:[]}),revokeHelp:'help'};
  const pm={status:()=>({state:'connected'}),get:()=>({}),conf:()=>({enabled:true,config:{}}),setConfig:async()=>{},connect:async()=>({ok:true}),disconnect:async()=>{}};
  const F={pm,bus,now:()=>t,ext:{R,TABS,h,render(){},toast(){},confirm:async()=>true},tools:{run:async()=>({ok:true})}};
  installMusicTab(F,api);
  return {bus,watchers,R,api,adv:ms=>{ t+=ms; }};
};
const mountInDialog=async x=>{
  const dlg=document.createElement('dialog'), body=document.createElement('div'); dlg.append(body); document.body.replaceChildren(dlg);
  dlg.setAttribute('open',''); body.append(...(await x.R.music()).flat(Infinity).filter(Boolean)); return {dlg,body};
};

test('Music tab: closing the sheet (nodes stay connected in a closed dialog) drops the poller watch and bus listeners',async()=>{
  const x=rig(); const {dlg,body}=await mountInDialog(x);
  assert.equal(x.watchers.length,1); const w=x.watchers[0];
  assert.equal(w(),true,'open sheet → watched');
  assert.ok(x.bus.size('music:state')>0&&x.bus.size('beat:state')>0);
  x.api.last={...x.api.last,track:'Other'}; x.bus.emit('music:state',x.api.last); assert.match(body.querySelector('.music-title').textContent,/Other/,'live update while open');
  dlg.removeAttribute('open'); assert.equal(dlg.open,false); assert.ok(body.isConnected,'sheet.close() keeps the nodes connected');
  assert.equal(w(),false,'closed sheet → watch reports dead so the poller leaves the 5 s rate');
  x.api.last={...x.api.last,track:'Hidden'}; x.bus.emit('music:state',x.api.last); x.bus.emit('beat:state',{active:false});
  assert.equal(x.bus.size('music:state'),0,'music:state listener removed'); assert.equal(x.bus.size('beat:state'),0,'beat:state listener removed');
  assert.match(body.querySelector('.music-title').textContent,/Other/,'hidden card is not rebuilt');
});
test('Music tab: grace period before mount still keeps the watch alive; outside a dialog behaves as before',async()=>{
  const x=rig(); const nodes=await x.R.music(); const w=x.watchers[0];
  assert.equal(w(),true,'not mounted yet, within 3 s → alive'); x.adv(4000); assert.equal(w(),false,'never mounted → dead after grace');
  const y=rig(); const b=document.createElement('div'); document.body.replaceChildren(b); b.append(...(await y.R.music()).flat(Infinity).filter(Boolean));
  y.adv(10000); assert.equal(y.watchers[0](),true,'mounted outside a dialog → alive'); b.remove(); assert.equal(y.watchers[0](),false,'detached → dead');
  void nodes;
});
