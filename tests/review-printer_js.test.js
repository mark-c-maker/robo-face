// Review fixes for js/plugins/printer.js: Moonraker key binding for a Services-saved key, camera that was readable never goes silently
// 'view-only', start() re-checks a stale camera state, status() does not claim 'connected' when nothing answered.
// Runs against fakes (scripted Moonraker, fake camera): proves LOOI's logic, not real hardware behaviour.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<!doctype html><body></body>',{url:'https://me.github.io/robo-face/'}); Object.assign(globalThis,{document:dom.window.document,window:dom.window});
const {rig5}=await import('./rig5.js'), {bus}=await import('../js/core/bus.js');
const {installPrinter,REASON}=await import('../js/plugins/printer.js');
const {frame,rng}=await import('./fixtures/printerframes.js');

const resp=(status,j)=>({ok:status>=200&&status<300,status,json:async()=>j});
function mockMr(){
  const M={state:'printing',calls:[],down:false};
  M.fetch=async(url,init={})=>{ M.calls.push({url,headers:init.headers||{}}); if(M.down) throw new TypeError('Failed to fetch');
    const u=new URL(url);
    if(u.pathname==='/printer/objects/query') return resp(200,{result:{eventtime:1,status:{print_stats:{state:M.state,filename:'a.gcode',print_duration:10,message:''},display_status:{progress:.5},extruder:{temperature:210,target:210},heater_bed:{temperature:60,target:60}}}});
    return resp(404,{}); };
  return M;
}
const fakeTimers=()=>{ const q=new Map(); let id=0; return {q,set:(f,ms)=>{ q.set(++id,{f,ms}); return id; },clear:i=>q.delete(i),
  async fire(){ const e=[...q][0]; if(!e) return null; q.delete(e[0]); await e[1].f(); return e[1].ms; }}; };
const fakeDoc=()=>({hidden:false,addEventListener(){}});
function fakeCam(){ const R=rng(3); const c={calls:0,probes:0,probeOk:true,fail:null,
  async grab(){ c.calls++; return c.fail?{...c.fail}:{ok:true,img:frame({part:10,rand:R}),w:640,h:480}; },async probe(){ c.probes++; return c.probeOk; },
  async thumb(){ return null; },async jpeg(){ return null; },release(){},blobUrl(){ return null; }}; return c; }
async function setup(cfg={camUrl:'http://192.168.1.50/webcam/?action=snapshot',mrUrl:'http://192.168.1.40'}){
  const r=await rig5(); let t=1_800_000_000_000; const clock={now:()=>t,adv:ms=>{ t+=ms; }};
  r.pm.cfg.printer={enabled:true,perms:{},config:{...cfg}};
  const timers=fakeTimers(), cam=fakeCam(), M=mockMr(), toasts=[], got=[];
  const F={pm:r.pm,bus,store:r.store,tools:r.tools,arbiter:{offer:()=>({action:'speak'})},reg:{has:()=>true},choreo:{play:()=>({ok:true})},
    env:{mode:()=>'awake',muted:()=>false},ui:{toast:m=>toasts.push(m),open:()=>{}},now:clock.now};
  const P=installPrinter(F,{camera:cam,fetcher:M.fetch,timers,doc:fakeDoc(),now:clock.now,pageProto:()=>'https:',groqKey:()=>'',tab:false});
  const off=bus.on('printer:alert',p=>got.push(p));
  return {r,P,api:P.api,clock,timers,cam,M,toasts,got,run:(n,a={})=>r.tools.run(n,a),done:()=>{ off(); P.stop(); }};
}
const tickN=async(s,n)=>{ for(let i=0;i<n;i++){ s.clock.adv(20000); await s.timers.fire(); } };

test('defect 1: a Services-saved key (no host bound) is erased when the URL moves to another host before any request',async()=>{
  const s=await setup(), {api}=s; const t0=s.toasts.length;
  s.r.pm.secrets.set('printer.mrKey','services-key-AAA');          // Services tab: secret written directly, no setKey, no plugin:changed
  await s.r.pm.setConfig('printer',{mrUrl:'http://192.168.1.41'}); // then the URL is changed to printer B, with no request in between
  assert.equal(api.hasKey(),false,'A\'s key must not survive a move to B');
  assert.ok(s.toasts.slice(t0).some(m=>/API key was erased/.test(m)),'owner is told');
  await api.pollMr(); const last=s.M.calls.at(-1);
  assert.ok(last.url.startsWith('http://192.168.1.41/')); assert.equal(last.headers['X-Api-Key'],undefined,'A\'s key never reaches B');
  s.done();
});
test('defect 1: a Services-saved key on the same host is kept and sent; one saved while no URL was set binds to the first URL',async()=>{
  const s=await setup(), {api}=s;
  s.r.pm.secrets.set('printer.mrKey','services-key-AAA'); await s.r.pm.setConfig('printer',{mrUrl:'http://192.168.1.40:80/'});
  assert.equal(api.hasKey(),true); await api.pollMr(); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],'services-key-AAA');
  s.done();
  const t=await setup({camUrl:'http://192.168.1.50/snap.jpg'});
  t.r.pm.secrets.set('printer.mrKey','services-key-BBB'); await t.r.pm.setConfig('printer',{mrUrl:'http://192.168.1.42'});
  assert.equal(t.api.hasKey(),true,'no previous host: the key belongs to the first one entered');
  await t.api.pollMr(); assert.equal(t.M.calls.at(-1).headers['X-Api-Key'],'services-key-BBB');
  await t.r.pm.setConfig('printer',{mrUrl:'http://192.168.1.43'}); assert.equal(t.api.hasKey(),false,'and is guarded from then on');
  t.done();
});

test('defect 2: a camera that was readable and then fails once is "disconnected", not "view-only"; checks continue, camera_lost fires, it recovers',async()=>{
  const s=await setup({camUrl:'http://192.168.1.50/webcam/?action=snapshot'}), {api}=s;
  assert.equal((await api.start()).ok,true); assert.equal(api.state.camera,'ok'); await s.timers.fire();
  s.cam.fail={ok:false,reason:'fetch'}; s.cam.probeOk=true;      // Wi-Fi blip; the non-CORS <img> probe still loads
  await tickN(s,1); assert.equal(api.state.camera,'disconnected'); assert.equal(api.state.detail,REASON.blocked);
  const c=s.cam.calls; await tickN(s,1); assert.equal(s.cam.calls,c+1,'still grabbing frames');
  assert.equal(s.got.some(a=>a.kind==='camera_lost'),false); await tickN(s,1);
  assert.ok(s.got.some(a=>a.kind==='camera_lost'),'the owner is told after 3 failures');
  assert.equal((await api.check()).ok,false); assert.notEqual(api.state.camera,'view-only','a manual check does not flip it to view-only either');
  s.cam.fail=null; await tickN(s,1); assert.equal(api.state.camera,'ok','recovers on the next good frame');
  // a new camera address starts fresh: a genuine CORS-less camera is still detected as view-only
  await api.setCfg({camUrl:'http://192.168.1.51/snap.jpg'}); s.cam.fail={ok:false,reason:'fetch'};
  await api.test(); assert.equal(api.state.camera,'view-only');
  s.done();
});

test('defect 3: start() re-checks a camera that was "ok" before monitoring was stopped',async()=>{
  const s=await setup({camUrl:'http://192.168.1.50/webcam/?action=snapshot'}), {api}=s;
  assert.equal((await api.test()).ok,true); assert.equal(api.state.camera,'ok');
  await api.start(); await api.stop();
  s.cam.fail={ok:false,reason:'fetch'}; s.cam.probeOk=false;      // camera unplugged while stopped
  const r=await api.start(); assert.equal(r.ok,false,'no false "Watching the printer (camera)"'); assert.equal(api.state.monitoring,'stopped');
  assert.equal(api.state.camera,'disconnected'); s.done();
  // with Moonraker it watches Moonraker only and says the camera isn't working
  const t=await setup(); await t.api.test(); assert.equal(t.api.state.camera,'ok'); await t.api.start(); await t.api.stop();
  t.cam.fail={ok:false,reason:'timeout'};
  const r2=await t.api.start(); assert.equal(r2.ok,true); assert.equal(r2.watching,'Moonraker'); assert.equal(r2.camera_note,REASON.timeout);
  t.done();
});

test('defect 4: status() is not "connected" when every configured source was tried and failed',async()=>{
  const s=await setup({camUrl:'http://192.168.1.50/snap.jpg'}), {api,r}=s;
  assert.equal(r.pm.status('printer').state,'connected','untested sources still allow the tools to run');
  s.cam.fail={ok:false,reason:'fetch'}; s.cam.probeOk=false;
  const c=await r.pm.connect('printer'); assert.equal(c.ok,false);
  const st=r.pm.status('printer'); assert.equal(st.state,'disconnected'); assert.match(st.detail,/not reachable/);
  assert.notEqual(r.pm.dot().state,'on'); assert.doesNotMatch(r.pm.dot().title,/Connected: Printer/);
  s.cam.fail=null; assert.equal((await r.pm.connect('printer')).ok,true); assert.equal(r.pm.status('printer').state,'connected');
  s.done();
  // camera down but Moonraker answers -> connected; both down -> disconnected
  const t=await setup(); t.cam.fail={ok:false,reason:'fetch'}; t.cam.probeOk=false; await t.api.test();
  assert.equal(t.r.pm.status('printer').state,'connected');
  t.M.down=true; await t.api.test(); assert.equal(t.r.pm.status('printer').state,'disconnected');
  t.done();
  // while monitoring runs, it stays usable so "stop watching" still works by voice even if everything went down
  const u=await setup(); assert.equal((await u.api.start()).ok,true); u.cam.fail={ok:false,reason:'fetch'}; u.cam.probeOk=false; u.M.down=true;
  await tickN(u,2); assert.equal(u.r.pm.status('printer').state,'connected');
  const stop=await u.run('printer_monitor',{action:'stop'}); assert.equal(stop.ok,true); assert.equal(u.api.state.monitoring,'stopped');
  assert.equal(u.r.pm.status('printer').state,'disconnected');
  u.done();
});

// ---------------- js/ui/printer.js (Printer tab) ----------------
// sheet.close() only hides the <dialog>; the tab's nodes stay connected. The live view and bus listeners must stop anyway.
const h=(tag,props={},...kids)=>{ const e=document.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); } for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c))); return e; };
const flush=()=>new Promise(r=>setTimeout(r,20));
async function tabSetup(cfg){
  const s=await setup(cfg), {installPrinterTab}=await import('../js/ui/printer.js'), R={}, uiT=fakeTimers();
  let alertReads=0; const api=Object.assign(Object.create(s.api),{alerts:async()=>{ alertReads++; return s.api.alerts(); }});   // keeps the live `state` getter
  const tab=installPrinterTab({ext:{R,TABS:[],h,render:()=>{},toast:()=>{}},bus,tools:s.r.tools,now:s.clock.now},api,{timers:uiT});
  Object.defineProperty(document,'hidden',{value:false,configurable:true});   // jsdom reports hidden=true by default; the face sits visible
  const dlg=h('dialog',{open:true}), body=h('div',{id:'sheet-body'}); dlg.append(body); document.body.replaceChildren(dlg);
  const show=async()=>{ dlg.setAttribute('open',''); body.replaceChildren(...(await R.printer()).flat()); };   // sheet open() -> render()
  await show();
  return {s,R,uiT,tab,dlg,body,show,img:()=>body.querySelector('.pr-img'),reads:()=>alertReads};
}
test('sheet closed (✕ / Esc): MJPEG live view is cut, the timer stops and bus listeners are dropped; reopening restarts them',async()=>{
  const t=await tabSetup({camUrl:'http://192.168.1.50/webcam/?action=stream'}), {uiT,tab,dlg}=t;
  assert.equal(t.img().getAttribute('src'),'http://192.168.1.50/webcam/?action=stream'); assert.equal(tab.subs,3);
  t.s.clock.adv(20000); await uiT.fire(); assert.equal(uiT.q.size,1,'still re-armed while the sheet is open'); assert.ok(t.img().hasAttribute('src'));
  dlg.removeAttribute('open');                                       // sheet.close(): nodes stay in #sheet-body
  assert.ok(t.img().isConnected);
  t.s.clock.adv(20000); await uiT.fire();
  assert.equal(t.img().hasAttribute('src'),false,'MJPEG stream detached'); assert.equal(uiT.q.size,0,'no more refreshes'); assert.equal(tab.live,null);
  const r0=t.reads(); bus.emit('printer:state',{}); await flush();
  assert.equal(tab.subs,0,'listeners removed'); assert.equal(t.reads(),r0,'no alerts read for a hidden tab');
  await t.show(); assert.equal(t.img().getAttribute('src'),'http://192.168.1.50/webcam/?action=stream'); assert.equal(tab.subs,3); assert.equal(uiT.q.size,1,'reopen restarts the live view');
  t.tab.stopLive(); t.tab.unsub(); t.s.done();
});
test('sheet closed: a snapshot camera is not re-fetched every interval while nobody can see it',async()=>{
  const t=await tabSetup({camUrl:'http://192.168.1.50/webcam/?action=snapshot'}), {uiT,tab,dlg}=t;
  const src0=t.img().getAttribute('src'); assert.match(src0,/_t=\d+$/);
  t.s.clock.adv(20000); await uiT.fire(); const src1=t.img().getAttribute('src'); assert.notEqual(src1,src0,'refreshes while open');
  dlg.removeAttribute('open'); t.s.clock.adv(20000); await uiT.fire();
  assert.equal(t.img().getAttribute('src'),src1,'no new snapshot URL once closed'); assert.equal(uiT.q.size,0); assert.equal(tab.live,null);
  const r0=t.reads(); bus.emit('printer:alert',{}); await flush(); assert.equal(tab.subs,0); assert.equal(t.reads(),r0);
  t.s.done();
});
test('a tab rendered into a closed sheet and never shown drops its listeners after 5 s instead of keeping them forever',async()=>{
  const t=await tabSetup({camUrl:'http://192.168.1.50/webcam/?action=snapshot'}), {tab,dlg,body,R}=t;
  tab.stopLive(); dlg.removeAttribute('open'); body.replaceChildren(...(await R.printer()).flat()); assert.equal(tab.subs,3);
  bus.emit('printer:state',{}); await flush(); assert.equal(tab.subs,3,'early event: retried, not dropped');
  t.s.clock.adv(6000); bus.emit('printer:state',{}); await flush(); assert.equal(tab.subs,0);
  tab.stopLive(); t.s.done();
});
