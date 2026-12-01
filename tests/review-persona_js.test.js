// Review fix: js/ui/persona.js default timers (production path, boot.js passes no opts.timers).
// Browsers throw 'Illegal invocation' when setInterval/clearInterval run with `this` set to a plain object;
// Node doesn't, so the globals are swapped for strict stubs that enforce the browser rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {installPersonaUI} from '../js/ui/persona.js';

function sheetKit(doc){
  const h=(tag,props={},...kids)=>{ const e=doc.createElement(tag);
    for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); }
    for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:doc.createTextNode(String(c))); return e; };
  const row=(main,meta,...btns)=>h('div',{class:'row'},h('div',{class:'main'},main,meta),h('div',{class:'btns'},...btns));
  const btn=(label,fn,title)=>h('button',{class:'sm',onclick:fn,title,'aria-label':title||label},label);
  const input=(ph,props={})=>h('input',{placeholder:ph,...props});
  return {h,row,btn,input};
}

test('Me tab focus clock works with the default timers (no Illegal invocation)', async ()=>{
  const realSet=globalThis.setInterval, realClear=globalThis.clearInterval, ticks=new Map(), cleared=[]; let id=0;
  const strict=self=>{ if(self!==undefined&&self!==globalThis) throw new TypeError('Illegal invocation'); };
  globalThis.setInterval=function(fn,ms){ strict(this); ticks.set(++id,{fn,ms}); return id; };
  globalThis.clearInterval=function(i){ strict(this); cleared.push(i); ticks.delete(i); };
  try{
    const dom=new JSDOM('<!doctype html><body></body>'), doc=dom.window.document, kit=sheetKit(doc);
    const R={me:async()=>[]};
    const Fo={state:{phase:'focus',paused:false,remaining_ms:25*60000,minutes:25,break_minutes:5},pause(){},resume(){},async stop(){},async start(){ return {ok:true,summary:''}; }};
    installPersonaUI({ext:{R,render(){},toast(){},...kit}},{focus:Fo});   // no opts.timers, like boot.js
    const box=doc.createElement('div'); doc.body.append(box); box.append(...(await R.me()));
    assert.doesNotMatch(box.textContent,/could not load/,'focus section renders during a live session');
    const clk=box.querySelector('.ps-clock'); assert.match(clk.textContent,/Focus 25:00/);
    assert.ok([...box.querySelectorAll('button')].some(b=>b.textContent==='Pause'),'Pause button is shown');
    assert.ok([...box.querySelectorAll('button')].some(b=>b.textContent==='Stop'),'Stop button is shown');
    assert.equal(ticks.size,1); const [[iv,t]]=[...ticks]; assert.equal(t.ms,1000);
    Fo.state.remaining_ms=24*60000; t.fn(); assert.match(clk.textContent,/Focus 24:00/,'live clock ticks');
    box.replaceChildren(); t.fn(); assert.deepEqual(cleared,[iv],'clearInterval runs (unbound) once the tab is closed');
  }finally{ globalThis.setInterval=realSet; globalThis.clearInterval=realClear; }
});
