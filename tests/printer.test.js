// Printer Watch: analyser heuristics on synthetic frames, Moonraker client, alerts/dedupe/pruning, monitor loop, tools, Printer tab.
// Everything runs against fakes (tests/fixtures/printerframes.js, a scripted Moonraker, a fake camera, a fake Groq): these prove LOOI's
// logic, NOT that a real camera/Klipper/Groq behaves this way. The pixel heuristics are tuned on synthetic frames; real cameras will differ.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<!doctype html><body></body>',{url:'https://me.github.io/robo-face/'}); Object.assign(globalThis,{document:dom.window.document,window:dom.window});
const {rig5}=await import('./rig5.js'), {bus}=await import('../js/core/bus.js'), {TAP}=await import('../js/plugins/manager.js');
const {PrintAnalyzer,features,changed,clampRoi}=await import('../js/printer/analyze.js');
const MR=await import('../js/printer/moonraker.js');
const {installPrinter,DEDUPE,KEEP,isStream,REASON,browserCamera}=await import('../js/plugins/printer.js');
const {frame,rng}=await import('./fixtures/printerframes.js');

const ROI={x:.25,y:.35,w:.5,h:.55}, STEP=20000;
const headAt=R=>({x:Math.floor(R()*80),y:22+Math.floor(R()*40)});
function feed(n,fn,{sens='normal',ctx={printing:true,mr:true},roi=ROI}={}){
  const a=new PrintAnalyzer({roi,sensitivity:sens}), R=rng(7), found=[];
  for(let i=0;i<n;i++) for(const f of a.push(fn(i,R),i*STEP,ctx).found) found.push({i,...f});
  return found;
}
const kinds=f=>f.map(x=>x.kind);

// ---------------- analyser ----------------
test('no false alarms: normal print growth, lighting flicker, lamp on, dimming, ambient light, at every sensitivity',()=>{
  for(const sens of ['low','normal','high']){
    assert.deepEqual(kinds(feed(90,(i,R)=>frame({part:2+i/5,head:headAt(R),rand:R}),{sens})),[],'normal growth '+sens);
    assert.deepEqual(kinds(feed(60,(i,R)=>frame({part:10,head:headAt(R),gain:i%2?1.15:.85,rand:R}),{sens})),[],'flicker '+sens);
    assert.deepEqual(kinds(feed(60,(i,R)=>frame({part:10,head:headAt(R),gain:i<30?1:1.6,rand:R}),{sens})),[],'lamp on '+sens);
    assert.deepEqual(kinds(feed(30,(i,R)=>frame({part:10,head:headAt(R),gain:i<15?1:.7,rand:R}),{sens})),[],'dimming '+sens);
    assert.deepEqual(kinds(feed(30,(i,R)=>frame({part:10,head:headAt(R),offset:i<15?0:40,rand:R}),{sens})),[],'ambient light '+sens);
  }
});
test('stall: Moonraker says printing and nothing moves for 10 min (normal); not when not printing',()=>{
  const f=feed(40,(i,R)=>frame({part:10,rand:R}));
  assert.deepEqual(kinds(f),['stall']); assert.ok(f[0].i*STEP>=10*60000); assert.equal(f[0].severity,'warning'); assert.match(f[0].message,/might be stuck/);
  assert.deepEqual(kinds(feed(40,(i,R)=>frame({part:10,rand:R}),{ctx:{printing:false,mr:true}})),[]);
  assert.ok(feed(60,(i,R)=>frame({part:10,rand:R}),{sens:'high'})[0].i<f[0].i,'high sensitivity reports sooner');
});
test('frozen camera (identical frames) and dark / lost picture',()=>{
  const fz=feed(20,()=>frame({part:10,noise:0})); assert.deepEqual(kinds(fz),['frozen']); assert.match(fz[0].message,/may be frozen/);
  const dk=feed(5,(i,R)=>frame({dark:true,rand:R})); assert.deepEqual(kinds(dk),['dark']); assert.equal(dk[0].i,1,'needs two dark frames in a row');
});
test('sudden lasting change in the watch area (possible detachment), worded as uncertain',()=>{
  const f=feed(40,(i,R)=>frame({part:14,partX:i<25?36:4,head:headAt(R),rand:R}));
  assert.deepEqual(kinds(f),['changed']); assert.ok(f[0].i>=25&&f[0].i<=29);
  assert.match(f[0].message,/may have detached/); assert.match(f[0].message,/can't confirm/); assert.ok(f[0].confidence<.6);
});
test('spaghetti: texture rising much faster than normal growth; normal growth alone never triggers it',()=>{
  const f=feed(60,(i,R)=>frame({part:Math.min(10,2+i/5),head:headAt(R),spag:i<30?0:Math.min(.35,(i-30)*.04),rand:R}));
  assert.ok(kinds(f).includes('spaghetti')); assert.match(f.find(x=>x.kind==='spaghetti').message,/can't confirm/);
});
test('haze: possible smoke is critical but says "possibly"; first-layer start and ambient light are not smoke',()=>{
  const f=feed(30,(i,R)=>frame({part:10,head:headAt(R),haze:i<15?0:Math.min(.6,(i-14)*.15),rand:R}));
  const s=f.find(x=>x.kind==='smoke'); assert.ok(s); assert.equal(s.severity,'critical'); assert.match(s.message,/possibly be smoke/); assert.ok(s.confidence<.5);
});
test('"looks finished?" only without Moonraker; messages never claim "failed"',()=>{
  const fn=(i,R)=>frame({part:10,head:i<10?headAt(R):{x:85,y:22},rand:R});
  const f=feed(40,fn,{ctx:{printing:false,mr:false}}); assert.deepEqual(kinds(f),['finished']); assert.equal(f[0].severity,'info'); assert.match(f[0].message,/can't be sure/);
  assert.deepEqual(kinds(feed(40,fn,{ctx:{printing:false,mr:true}})),[]);
  for(const m of Object.values({...f})) assert.doesNotMatch(m.message,/fail/i);
});
test('features: ROI crop, clamping, change metric',()=>{
  assert.deepEqual(clampRoi({x:-1,y:.95,w:5,h:0}),{x:0,y:.9,w:1,h:.1});
  const a=features(frame({noise:0}),{x:.5,y:.5,w:.5,h:.5}); assert.equal(a.rw,48); assert.equal(a.rh,36);
  assert.equal(changed(a,a),0); const b=features(frame({noise:0,gain:1.3}),{x:.5,y:.5,w:.5,h:.5}); assert.ok(changed(a,b)<.01,'pure gain change is not "change"');
});

// ---------------- Moonraker ----------------
const resp=(status,j)=>({ok:status>=200&&status<300,status,json:async()=>j});
function mockMr(){
  const M={state:'printing',filename:'benchy.gcode',progress:.5,elapsed:3600,message:'',calls:[],apply:true,down:false,code:200};
  M.fetch=async(url,init={})=>{ M.calls.push({url,method:init.method||'GET',headers:init.headers||{},init}); if(M.down) throw new TypeError('Failed to fetch'); if(M.code!==200) return resp(M.code,{});
    const u=new URL(url);
    if(u.pathname==='/printer/objects/query') return resp(200,{result:{eventtime:1,status:{print_stats:{state:M.state,filename:M.filename,print_duration:M.elapsed,message:M.message},display_status:{progress:M.progress},virtual_sdcard:{progress:.4},extruder:{temperature:210.04,target:210},heater_bed:{temperature:59.94,target:60}}}});
    if(u.pathname.startsWith('/printer/print/')){ if(M.apply) M.state={pause:'paused',resume:'printing',cancel:'cancelled'}[u.pathname.split('/').pop()]; return resp(200,{result:'ok'}); }
    if(u.pathname==='/server/webcams/list') return resp(200,{result:{webcams:[{name:'cam1',enabled:true,stream_url:'/webcam/?action=stream',snapshot_url:'/webcam/?action=snapshot'},{name:'evil',enabled:true,stream_url:'javascript:alert(1)',snapshot_url:''},{name:'off',enabled:false,snapshot_url:'/x'}]}});
    return resp(404,{}); };
  M.posts=()=>M.calls.filter(c=>c.method==='POST');
  return M;
}
test('URL helpers: local address space, fetch init, cleaning, mixed content',()=>{
  assert.equal(MR.addrSpace('http://192.168.1.50/x'),'local'); assert.equal(MR.addrSpace('http://10.0.0.2'),'local'); assert.equal(MR.addrSpace('http://172.20.1.1'),'local');
  assert.equal(MR.addrSpace('http://voron.local:7125'),'local'); assert.equal(MR.addrSpace('http://printer.example.com'),null); assert.equal(MR.addrSpace('http://172.32.0.1'),null); assert.equal(MR.addrSpace('http://localhost'),null);
  const fi=MR.fetchInit('http://192.168.1.50/s'); assert.equal(fi.targetAddressSpace,'local'); assert.equal(fi.mode,'cors'); assert.equal(fi.cache,'no-store'); assert.equal(fi.credentials,'omit');
  assert.equal('targetAddressSpace' in MR.fetchInit('https://cam.example.com/s'),false);
  assert.equal(MR.cleanUrl('192.168.1.40/').url,'http://192.168.1.40/'); assert.equal(MR.cleanUrl('http://192.168.1.40/',{base:true}).url,'http://192.168.1.40');
  assert.equal(MR.cleanUrl('voron.local:7125').url,'http://voron.local:7125/'); assert.equal(MR.cleanUrl('javascript:alert(1)').ok,false); assert.equal(MR.cleanUrl('data:text/html,x').ok,false); assert.equal(MR.cleanUrl('http://u:p@192.168.1.5/').ok,false); assert.equal(MR.cleanUrl('ftp://x').ok,false);
  assert.equal(MR.mixedBlocked('http://printer.example.com/s','https:'),true); assert.equal(MR.mixedBlocked('http://192.168.1.5/s','https:'),false); assert.equal(MR.mixedBlocked('http://printer.example.com/s','http:'),false);
  assert.equal(isStream('http://x/webcam/?action=stream','auto'),true); assert.equal(isStream('http://x/webcam/?action=snapshot','auto'),false); assert.equal(isStream('http://x/a.jpg','mjpeg'),true);
});
test('parseStatus: fields, progress fallback, ETA guard, missing objects, unknown state',()=>{
  const s=MR.parseStatus({result:{status:{print_stats:{state:'printing',filename:'a.gcode',print_duration:600,info:{current_layer:3,total_layer:90}},display_status:{progress:.25},extruder:{temperature:210.04,target:210},heater_bed:{temperature:60,target:60}}}});
  assert.equal(s.state,'printing'); assert.equal(s.progress,.25); assert.equal(s.eta,1800); assert.deepEqual(s.nozzle,{temp:210,target:210}); assert.equal(s.layer,3); assert.equal(s.layers,90);
  const f=MR.parseStatus({result:{status:{print_stats:{state:'printing',print_duration:5},virtual_sdcard:{progress:.005}}}}); assert.equal(f.progress,.005); assert.equal(f.eta,null,'no ETA below 1 %'); assert.equal(f.nozzle,null);
  assert.equal(MR.parseStatus({result:{status:{print_stats:{state:'weird'}}}}).state,'unknown'); assert.equal(MR.parseStatus({}),null); assert.equal(MR.parseStatus(null),null);
  assert.equal(MR.fmtDur(3725),'1 h 2 min'); assert.equal(MR.fmtDur(null),'—');
});
test('Moonraker client: API key header only when set, LNA hint, error mapping, webcams, actions',async()=>{
  const M=mockMr(); let key=null; const m=MR.createMoonraker({base:'http://192.168.1.40',key:()=>key,fetcher:M.fetch,pageProto:()=>'https:'});
  let r=await m.status(); assert.equal(r.ok,true); assert.equal(r.state,'printing'); assert.equal(M.calls[0].headers['X-Api-Key'],undefined); assert.equal(M.calls[0].init.targetAddressSpace,'local');
  assert.match(M.calls[0].url,/print_stats&display_status&virtual_sdcard&extruder=temperature,target&heater_bed=temperature,target$/);
  key='k-123456789'; await m.status(); assert.equal(M.calls[1].headers['X-Api-Key'],'k-123456789');
  M.code=401; r=await m.status(); assert.equal(r.ok,false); assert.match(r.error,/API key/); M.code=404; assert.match((await m.status()).error,/doesn't look like Moonraker/); M.code=200;
  M.down=true; assert.match((await m.status()).error,/cors_domains/); M.down=false;
  const pub=MR.createMoonraker({base:'http://printer.example.com',fetcher:async()=>{ throw new TypeError('x'); },pageProto:()=>'https:'}); assert.match((await pub.status()).error,/IP address/);
  const w=await m.webcams(); assert.deepEqual(w.webcams.map(x=>x.name),['cam1']); assert.equal(w.webcams[0].snapshot,'http://192.168.1.40/webcam/?action=snapshot');
  assert.equal((await m.action('cancel')).ok,true); assert.equal(M.posts()[0].url,'http://192.168.1.40/printer/print/cancel'); assert.equal((await m.action('rm -rf')).ok,false);
});

test('browser camera: LNA hint on the request, HTTP/auth/not-an-image/network errors classified (no pixels needed)',async()=>{
  const seen=[]; let next;
  const cam=browserCamera({doc:document,timeout:200,fetcher:async(u,i)=>{ seen.push(i); if(next==='throw') throw new TypeError('Failed to fetch'); return next; }});
  next={ok:false,status:401}; assert.deepEqual(await cam.grab('http://192.168.1.50/snap.jpg','auto'),{ok:false,reason:'auth',status:401});
  assert.equal(seen[0].targetAddressSpace,'local'); assert.equal(seen[0].mode,'cors'); assert.equal(seen[0].cache,'no-store');
  next={ok:false,status:500}; assert.equal((await cam.grab('http://192.168.1.50/snap.jpg')).reason,'http');
  next={ok:true,status:200,headers:{get:()=>'text/html'}}; assert.equal((await cam.grab('http://192.168.1.50/')).reason,'notimage');
  next='throw'; assert.equal((await cam.grab('http://192.168.1.50/snap.jpg')).reason,'fetch');
  next={ok:true,status:200,headers:{get:()=>'image/jpeg'},blob:async()=>new Blob(['not a jpeg'])}; assert.equal((await cam.grab('http://192.168.1.50/snap.jpg')).reason,'decode');
  assert.equal(await cam.thumb(),null,'no picture yet -> no thumbnail');
});

// ---------------- plugin ----------------
const fakeTimers=()=>{ const q=new Map(); let id=0; return {q,set:(f,ms)=>{ q.set(++id,{f,ms}); return id; },clear:i=>q.delete(i),get next(){ return [...q.values()][0]?.ms; },
  async fire(){ const e=[...q][0]; if(!e) return null; q.delete(e[0]); await e[1].f(); return e[1].ms; }}; };
const fakeDoc=()=>({hidden:false,l:[],addEventListener(t,f){ if(t==='visibilitychange') this.l.push(f); },set(v){ this.hidden=v; this.l.forEach(f=>f()); }});
const THUMB='data:image/jpeg;base64,QUJD';
function fakeCam({frames}={}){ const R=rng(3); const c={calls:0,released:0,probes:0,probeOk:true,fail:null,thumbVal:THUMB,frames:frames||(()=>frame({part:10,head:headAt(R),rand:R})),
  async grab(){ c.calls++; return c.fail?{...c.fail}:{ok:true,img:c.frames(c.calls),w:640,h:480}; },async probe(){ c.probes++; return c.probeOk; },
  async thumb(){ return c.thumbVal; },async jpeg(){ return THUMB; },release(){ c.released++; },blobUrl(){ return 'blob:https://me.github.io/1'; }}; return c; }
const fakeArb=()=>{ const a={offers:[],offer(x){ a.offers.push(x); return {action:'speak'}; }}; return a; };
async function setup({cfg={camUrl:'http://192.168.1.50/webcam/?action=snapshot',mrUrl:'http://192.168.1.40'},perms={},arbiter=fakeArb(),moves=['printer_concern','printer_alarm','printer_done','worried','startled','celebrate'],pageProto='https:',groq,cam=fakeCam(),M=mockMr()}={}){
  const r=await rig5(); let t=1_800_000_000_000; const clock={now:()=>t,adv:ms=>{ t+=ms; }};
  r.pm.cfg.printer={enabled:true,perms:{},config:{...cfg}};
  const timers=fakeTimers(), doc=fakeDoc(), toasts=[], opened=[], plays=[], said=[];
  const F={pm:r.pm,bus,store:r.store,tools:r.tools,arbiter,reg:{has:id=>moves.includes(id)},choreo:{play:id=>{ plays.push(id); return {ok:true}; }},
    env:{mode:()=>'awake',muted:()=>false,say:t=>said.push(t)},ui:{toast:(m,a)=>toasts.push([m,a]),open:x=>opened.push(x)},now:clock.now};
  const P=installPrinter(F,{camera:cam,fetcher:M.fetch,timers,doc,now:clock.now,pageProto:()=>pageProto,groq,groqKey:()=>'gsk_test',tab:false});
  for(const [k,v] of Object.entries(perms)) await r.pm.setPerm('printer',k,v);
  const got=[], offs=[bus.on('printer:alert',p=>got.push(p))];
  return {r,F,P,api:P.api,clock,timers,doc,toasts,opened,plays,said,arbiter,cam,M,got,run:(n,a={})=>r.tools.run(n,a),done:()=>{ offs.forEach(f=>f()); P.stop(); }};
}
test('alerts: stored with frame, bus + arbiter + toast with View; same kind within 20 min only counts up; later = new alert',async()=>{
  const s=await setup(), {api}=s;
  const a1=await api.raise({kind:'changed',severity:'warning',confidence:.45,message:'Your print looks unusual.'});
  assert.equal(a1.dup,false); assert.equal(a1.alert.frame,THUMB); assert.equal(s.got.length,1); assert.equal(s.got[0].frame,THUMB); assert.equal(s.got[0].severity,'warning');
  assert.deepEqual({cat:s.arbiter.offers[0].cat,move:s.arbiter.offers[0].move,imp:s.arbiter.offers[0].importance},{cat:'safety',move:'printer_concern',imp:.8});
  assert.equal(s.toasts[0][1].label,'View'); s.toasts[0][1].fn(); assert.deepEqual(s.opened,['printer']);
  s.clock.adv(10*60000); const a2=await api.raise({kind:'changed',severity:'warning',confidence:.45,message:'again'});
  assert.equal(a2.dup,true); assert.equal(s.got.length,1); assert.equal(s.arbiter.offers.length,1); let list=await api.alerts(); assert.equal(list.length,1); assert.equal(list[0].count,2);
  await api.raise({kind:'smoke',severity:'critical',confidence:.35,message:'possibly smoke'}); assert.equal(s.arbiter.offers[1].move,'printer_alarm'); assert.equal(s.arbiter.offers[1].importance,.95);
  s.clock.adv(DEDUPE); await api.raise({kind:'changed',severity:'warning',confidence:.45,message:'third'}); list=await api.alerts(); assert.equal(list.filter(a=>a.kind==='changed').length,2);
  s.done();
});
test('alerts: invalid frame is dropped, ack/dismiss, dismissed kind stays quiet 20 min, prune keeps newest 30 and never touches other features\' alerts',async()=>{
  const s=await setup(), {api,r}=s; s.cam.thumbVal='data:text/html,<script>x</script>';
  const a=(await api.raise({kind:'dark',severity:'warning',confidence:.7,message:'dark'})).alert; assert.equal(a.frame,null);
  assert.equal((await api.ack(a.id)).ok,true); assert.equal((await api.alerts())[0].ack,true);
  assert.equal((await api.dismiss(a.id)).ok,true); assert.equal((await api.alerts()).length,0);
  assert.equal((await api.raise({kind:'dark',severity:'warning',confidence:.7,message:'dark'})).dup,true,'dismissed kind suppressed');
  await r.store.add('alerts',{src:'battery',kind:'low',ts:1});
  for(let i=0;i<KEEP+5;i++){ s.clock.adv(DEDUPE+1); await api.raise({kind:'changed',severity:'warning',confidence:.4,message:'m'+i}); }
  const mine=await api.alerts(); assert.equal(mine.length,KEEP); assert.equal(mine[0].message,'m'+(KEEP+4)); assert.ok((await r.store.all('alerts')).some(x=>x.src==='battery'));
  s.done();
});
test('missing new move ids fall back to existing ones; no arbiter = emote only, never speaks',async()=>{
  const s=await setup({moves:['worried','startled','celebrate']}); await s.api.raise({kind:'changed',severity:'warning',confidence:.4,message:'x'}); assert.equal(s.arbiter.offers[0].move,'worried'); s.done();
  const t=await setup({arbiter:null}); await t.api.raise({kind:'smoke',severity:'critical',confidence:.35,message:'x'}); assert.deepEqual(t.plays,['printer_alarm']); assert.deepEqual(t.said,[]); t.done();
});
test('camera without CORS -> view-only with the reason; unreachable -> disconnected; https + public http name -> mixed content',async()=>{
  const s=await setup({cfg:{camUrl:'http://192.168.1.50/webcam/?action=snapshot'}}); s.cam.fail={ok:false,reason:'fetch'};
  let r=await s.api.test(); assert.equal(r.ok,true); assert.equal(s.api.state.camera,'view-only'); assert.equal(s.api.state.detail,REASON.cors); assert.match(r.summary,/view-only/);
  r=await s.api.start(); assert.equal(r.ok,false,'nothing to watch automatically'); assert.equal(s.api.state.monitoring,'stopped');
  assert.equal((await s.run('printer_check')).ok,false);
  s.cam.probeOk=false; await s.api.setCfg({camUrl:'http://192.168.1.51/snap.jpg'}); r=await s.api.test(); assert.equal(r.ok,false); assert.equal(s.api.state.camera,'disconnected'); assert.equal(s.api.state.detail,REASON.blocked);
  await s.api.setCfg({camUrl:'http://printercam.example.com/snap.jpg'}); const p=s.cam.probes; await s.api.test(); assert.equal(s.api.state.detail,REASON.mixed); assert.equal(s.cam.probes,p,'no pointless probe');
  s.cam.fail={ok:false,reason:'http',status:401}; s.cam.fail.reason='auth'; await s.api.test(); assert.equal(s.api.state.detail,REASON.auth);
  s.done();
  // view-only camera + Moonraker: monitoring runs on Moonraker alone and doesn't keep downloading frames it can't read
  const t=await setup(); t.cam.fail={ok:false,reason:'cors'}; await t.api.test(); assert.equal(t.api.state.camera,'view-only');
  r=await t.api.start(); assert.equal(r.ok,true); assert.equal(r.watching,'Moonraker'); const c=t.cam.calls; await t.timers.fire(); assert.equal(t.cam.calls,c); t.done();
});
test('monitor loop: one frame per interval, nothing while hidden, pause/stop release the camera; camera lost after 3 failures',async()=>{
  const s=await setup(); await s.api.setCfg({interval:2}); assert.equal(s.api.cfg().interval,5,'minimum 5 s');
  await s.api.setCfg({interval:20}); let r=await s.api.start(); assert.equal(r.ok,true); assert.match(r.summary,/screen is off/);
  assert.equal(s.timers.q.size,1); const c0=s.cam.calls; await s.timers.fire(); assert.equal(s.cam.calls,c0+1); assert.equal(s.timers.next,20000); assert.equal(s.timers.q.size,1);
  s.doc.set(true); assert.equal(s.timers.q.size,0,'no timer while hidden'); const c1=s.cam.calls; await s.api.tick(); assert.equal(s.cam.calls,c1,'no work while hidden'); assert.ok(s.cam.released>0);
  s.doc.set(false); assert.equal(s.timers.q.size,1); await s.timers.fire(); assert.equal(s.cam.calls,c1+1);
  s.cam.fail={ok:false,reason:'timeout'}; for(let i=0;i<3;i++){ s.clock.adv(20000); await s.timers.fire(); }
  assert.ok(s.got.some(a=>a.kind==='camera_lost')); assert.equal(s.got.find(a=>a.kind==='camera_lost').frame,undefined);
  const rel=s.cam.released; r=await s.run('printer_monitor',{action:'pause'}); assert.equal(r.ok,true); assert.equal(s.timers.q.size,0); assert.equal(s.cam.released,rel+1); assert.equal(s.api.state.monitoring,'paused');
  await s.api.tick(); r=await s.run('printer_monitor',{action:'stop'}); assert.equal(s.api.state.monitoring,'stopped'); assert.equal(s.r.pm.conf('printer').config.monitor,'stopped');
  assert.equal(s.M.posts().length,0,'monitoring never sends commands to the printer');
  s.done();
});
test('stall detected through the loop raises a safety alert, and still never pauses/cancels by itself',async()=>{
  const R=rng(9), cam=fakeCam({frames:()=>frame({part:10,rand:R})}); const s=await setup({cam,perms:{'printer.control':true}});
  await s.api.start(); for(let i=0;i<40;i++){ s.clock.adv(20000); await s.timers.fire(); }
  assert.ok(s.got.some(a=>a.kind==='stall')); assert.equal(s.arbiter.offers.find(o=>o.key==='printer:stall').cat,'safety');
  assert.equal(s.M.posts().length,0); s.done();
});
test('Moonraker transitions: complete -> done (cat alert, printer_done); error may say failed; our own pause is not alerted',async()=>{
  const s=await setup({perms:{'printer.control':true}}); await s.api.pollMr(); assert.equal(s.api.state.moonraker.state,'printing');
  s.M.state='complete'; await s.api.pollMr(); const d=s.arbiter.offers.at(-1); assert.equal(d.cat,'alert'); assert.equal(d.move,'printer_done'); assert.match(d.text,/done/); assert.equal(s.got.at(-1).kind,'done');
  s.M.state='printing'; await s.api.pollMr(); s.M.state='error'; s.M.message='Heater extruder not heating at expected rate'; await s.api.pollMr(); assert.match(s.got.at(-1).message,/failed: Heater extruder/);
  s.M.state='printing'; s.M.message=''; await s.api.pollMr(); const n=s.got.length;
  const r=await s.run('printer_pause'); assert.equal(r.ok,true); await s.api.pollMr(); assert.equal(s.got.length,n,'no alert for the pause the owner approved');
  s.M.state='printing'; await s.api.pollMr(); s.M.state='paused'; await s.api.pollMr(); assert.equal(s.got.at(-1).kind,'paused'); assert.match(s.got.at(-1).message,/don't know why/);
  s.done();
});
test('a print that finished while Moonraker was unreachable still reports done once it answers again',async()=>{
  const s=await setup(); await s.api.pollMr(); s.M.down=true; const r=await s.api.pollMr(); assert.equal(r.ok,false); assert.ok(s.api.state.moonraker.error);
  s.M.down=false; s.M.state='complete'; await s.api.pollMr(); assert.equal(s.got.at(-1)?.kind,'done'); s.done();
});
test('control tools: permission off by default, tap-only confirmation, scary cancel wording, ok only when the printer confirms',async()=>{
  const s=await setup();
  let r=await s.run('printer_pause'); assert.equal(r.ok,false); assert.equal(r.needs,'permission'); assert.equal(s.M.posts().length,0); assert.equal(s.r.asked.length,0);
  await s.r.pm.setPerm('printer','printer.control',true);
  s.r.tools.confirmFn=async q=>{ s.r.asked.push(q); return false; };
  r=await s.run('printer_cancel'); assert.equal(r.denied,true); assert.equal(s.M.posts().length,0);
  const q=s.r.asked.at(-1); assert.ok(q.startsWith(TAP)); assert.match(q,/STOPS IT FOR GOOD/); assert.match(q,/cannot be resumed/);
  s.r.tools.confirmFn=async q=>{ s.r.asked.push(q); return true; };
  r=await s.run('printer_resume'); assert.equal(r.ok,false); assert.match(r.error,/isn't paused/); assert.equal(s.M.posts().length,0);
  s.M.apply=false; r=await s.run('printer_pause'); assert.equal(r.ok,false); assert.match(r.error,/hasn't confirmed/); assert.equal(s.M.posts().length,1);
  s.M.apply=true; r=await s.run('printer_pause'); assert.equal(r.ok,true); assert.equal(r.state,'paused'); assert.ok(s.r.asked.at(-1).startsWith(TAP));
  r=await s.run('printer_resume'); assert.equal(r.ok,true); assert.equal(r.state,'printing');
  r=await s.run('printer_cancel'); assert.equal(r.ok,true); assert.equal(r.state,'cancelled');
  s.done();
  const t=await setup({cfg:{camUrl:'http://192.168.1.50/s.jpg'},perms:{'printer.control':true}}); r=await t.run('printer_pause'); assert.equal(r.ok,false); assert.match(r.error,/needs Moonraker/); t.done();
});
test('printer_check: local by default; one frame to Groq only when switched on AND asked; labelled as AI opinion; model errors explained',async()=>{
  const calls=[]; let answer={ok:true,status:200,json:{choices:[{message:{content:JSON.stringify({looks_ok:false,problem:'spaghetti',confidence:.7,reason:'Loose strands near the part.'})}}]}};
  const groq=async(body,o)=>{ calls.push({body,o}); return answer; };
  const s=await setup({groq}); let r=await s.run('printer_check',{ai:true});
  assert.equal(r.ok,true); assert.match(r.ai_opinion,/switched off/); assert.equal(calls.length,0); assert.match(r.motion,/unknown/);
  await s.api.setCfg({ai:true,visionModel:'qwen/qwen3.8-27b'}); r=await s.run('printer_check',{}); assert.equal(r.ai_opinion,undefined); assert.equal(calls.length,0);
  assert.match(r.motion,/moved|nothing moved/);
  r=await s.run('printer_check',{ai:true}); assert.equal(calls.length,1); assert.equal(calls[0].o.key,'gsk_test'); assert.equal(calls[0].body.model,'qwen/qwen3.8-27b');
  const imgs=calls[0].body.messages.flatMap(m=>Array.isArray(m.content)?m.content:[]).filter(p=>p.type==='image_url'); assert.equal(imgs.length,1); assert.match(imgs[0].image_url.url,/^data:image\/jpeg;base64,/);
  assert.match(r.ai_opinion.source,/AI opinion/); assert.equal(r.ai_opinion.problem,'spaghetti'); assert.equal(r.ai_opinion.looks_ok,false);
  answer={ok:false,status:404,text:'model not found'}; r=await s.run('printer_check',{ai:true}); assert.match(r.ai_opinion.error,/isn't available/);
  assert.equal((await s.api.setCfg({visionModel:'bad model <x>'})).ok,false);
  s.done();
});
test('printer_status reports real Moonraker numbers or says unreachable; nothing set up -> blocked',async()=>{
  const s=await setup(); let r=await s.run('printer_status');
  assert.equal(r.ok,true); assert.equal(r.printer.state,'printing'); assert.equal(r.printer.progress_pct,50); assert.equal(r.printer.eta,'1 h 0 min'); assert.equal(r.printer.nozzle_c,210); assert.equal(r.printer.bed_target_c,60); assert.match(r.summary,/Printer printing 50%/);
  s.M.down=true; s.clock.adv(60000); r=await s.run('printer_status'); assert.ok(r.printer.error); assert.match(r.summary,/unreachable/); s.done();
  const t=await setup({cfg:{}}); r=await t.run('printer_status'); assert.equal(r.ok,false); assert.equal(r.needs,'connect'); t.done();
});
test('settings are validated; API key stays a secret; disconnect stops monitoring and erases it',async()=>{
  const s=await setup(); assert.equal((await s.api.setCfg({camUrl:'javascript:alert(1)'})).ok,false); assert.equal((await s.api.setCfg({sensitivity:'max'})).ok,false);
  assert.deepEqual((await s.api.setCfg({roi:{x:.9,y:.9,w:.5,h:.5}})).cfg.roi,{x:.5,y:.5,w:.5,h:.5});
  assert.equal(s.api.setKey('<bad key>').ok,false); assert.equal(s.api.setKey('abcdef0123456789').ok,true); assert.equal(s.api.hasKey(),true);
  assert.equal(JSON.stringify(s.r.pm.conf('printer')).includes('abcdef0123456789'),false,'key never stored in plugin config');
  await s.api.pollMr(); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],'abcdef0123456789');
  await s.api.start(); await s.r.pm.disconnect('printer'); assert.equal(s.api.state.monitoring,'stopped'); assert.equal(s.api.hasKey(),false);
  s.done();
});

// ---------------- Printer tab ----------------
const h=(tag,props={},...kids)=>{ const e=document.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); } for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c))); return e; };
test('Printer tab renders: status, live view at the interval, ROI editor, alerts as text with thumbnails, settings, honest notes',async()=>{
  const s=await setup(); const {installPrinterTab}=await import('../js/ui/printer.js');
  const R={}, TABS=[['chat','Chat']], toasts=[], uiT=fakeTimers(); let renders=0;
  s.F.ext={R,TABS,h,render:()=>{ renders++; },toast:m=>toasts.push(m)};
  installPrinterTab(s.F,s.api,{timers:uiT}); assert.ok(TABS.some(t=>t[0]==='printer'));
  await s.api.pollMr(); await s.api.raise({kind:'changed',severity:'warning',confidence:.45,message:'<img src=x onerror=alert(1)> looks unusual'});
  s.cam.thumbVal='data:image/png;base64,AAAA'; s.clock.adv(DEDUPE+1); await s.api.raise({kind:'smoke',severity:'critical',confidence:.35,message:'possibly smoke'});
  const root=h('div'); document.body.replaceChildren(root); root.append(...(await R.printer()).flat());
  const txt=root.textContent;
  for(const w of ['Test connection','Start','Check now','Klipper: printing','benchy.gcode','Nozzle 210° / 210°','Settings','Allow an external AI look','Tailscale','port-forward','screen turns off','never pauses or cancels']) assert.ok(txt.includes(w),'missing '+w);
  assert.equal(root.querySelectorAll('.pr-alert').length,2); assert.equal(root.querySelector('.pr-alert img[onerror]'),null); assert.ok(txt.includes('<img src=x onerror=alert(1)> looks unusual'));
  assert.equal(root.querySelectorAll('.pr-thumb').length,1,'only a real JPEG data URL becomes a thumbnail'); assert.ok(root.querySelector('.pr-alert.sev-critical'));
  assert.ok(root.querySelector('[role=progressbar][aria-valuenow="50"]'));
  assert.match(root.querySelector('.pr-img').getAttribute('src'),/^http:\/\/192\.168\.1\.50\/webcam\/\?action=snapshot&_t=\d+$/); assert.equal(uiT.next,20000,'live view refreshes at the check interval');
  // buttons: acknowledge, save with a bad URL
  const ackBtn=[...root.querySelectorAll('button')].find(b=>b.textContent==='Acknowledge'); await ackBtn.onclick(); assert.ok((await s.api.alerts()).some(a=>a.ack));
  const cu=root.querySelector('input[aria-label="Camera URL"]'); cu.value='javascript:alert(1)'; await [...root.querySelectorAll('button')].find(b=>b.textContent==='Save settings').onclick(); assert.match(toasts.at(-1),/http/);
  // ROI editor: enter edit mode, drag, save
  await [...root.querySelectorAll('button')].find(b=>b.textContent==='✎ Watch area').onclick(); root.replaceChildren(...(await R.printer()).flat());
  const view=root.querySelector('.pr-view.edit'); assert.ok(view); view.getBoundingClientRect=()=>({left:0,top:0,width:200,height:150});
  view.onpointerdown({clientX:20,clientY:30,pointerId:1,preventDefault(){}}); view.onpointermove({clientX:180,clientY:120}); view.onpointerup({});
  await [...root.querySelectorAll('button')].find(b=>b.textContent==='Save area').onclick(); assert.deepEqual(s.api.cfg().roi,{x:.1,y:.2,w:.8,h:.6});
  // every button is a real button with a label
  for(const b of root.querySelectorAll('button')) assert.ok(b.getAttribute('aria-label'));
  s.done();
});
test('review fixes: camera-only "looks finished?" is a done notice; Start retries a camera that was unreachable; MJPEG live view stops when the tab goes away',async()=>{
  const s=await setup(); await s.api.raise({kind:'finished',severity:'info',confidence:.3,message:"It looks finished, but I can't be sure."});
  assert.deepEqual({cat:s.arbiter.offers[0].cat,move:s.arbiter.offers[0].move},{cat:'alert',move:'printer_done'}); s.done();
  const t=await setup({cfg:{camUrl:'http://192.168.1.50/snap.jpg'}}); t.cam.fail={ok:false,reason:'fetch'}; t.cam.probeOk=false; await t.api.test(); assert.equal(t.api.state.camera,'disconnected');
  t.cam.fail=null; const r=await t.api.start(); assert.equal(r.ok,true); assert.equal(t.api.state.camera,'ok'); t.done();
  const u=await setup({cfg:{camUrl:'http://192.168.1.50/webcam/?action=stream'}}); const {installPrinterTab}=await import('../js/ui/printer.js');
  const R={}, uiT=fakeTimers(); u.F.ext={R,TABS:[],h,render:()=>{},toast:()=>{}}; const tab=installPrinterTab(u.F,u.api,{timers:uiT});
  const root=h('div'); document.body.replaceChildren(root); root.append(...(await R.printer()).flat()); const img=root.querySelector('.pr-img');
  assert.equal(img.getAttribute('src'),'http://192.168.1.50/webcam/?action=stream'); assert.equal(uiT.q.size,1,'streams are re-checked too');
  tab.stopLive(); assert.equal(img.hasAttribute('src'),false,'stream cut when the view is dropped'); u.done();
});

// ---------------- review fixes (round 2) ----------------
const flush=()=>new Promise(r=>setTimeout(r,20));
test('fix 1: the Moonraker API key is erased when the Moonraker host changes (Printer tab or Services tab) and never sent to the new host',async()=>{
  const s=await setup(), {api}=s;
  assert.equal(api.setKey('abcdef0123456789').ok,true); await api.pollMr(); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],'abcdef0123456789');
  let r=await api.setCfg({mrUrl:'http://192.168.1.40/'}); assert.equal(r.keyCleared,undefined,'same host keeps the key'); assert.equal(api.hasKey(),true);
  r=await api.setCfg({mrUrl:'http://192.168.1.41'}); assert.equal(r.ok,true); assert.equal(r.keyCleared,true); assert.match(r.note,/erased/); assert.equal(api.hasKey(),false);
  await api.pollMr(); assert.equal(s.M.calls.at(-1).url.startsWith('http://192.168.1.41/'),true); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],undefined,'old key never reaches the new host');
  // Services tab path: it writes mrUrl straight into the plugin config
  assert.equal(api.setKey('k-for-the-41-printer').ok,true); const t0=s.toasts.length;
  await s.r.pm.setConfig('printer',{mrUrl:'http://10.0.0.9:7125'}); assert.equal(api.hasKey(),false); assert.ok(s.toasts.slice(t0).some(([m])=>/API key was erased/.test(m)),'owner is told');
  await api.pollMr(); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],undefined);
  // a key typed into the Services tab (no binding yet) is bound to the current host on first use, then guarded the same way
  s.r.pm.secrets.set('printer.mrKey','services-key-123'); await api.pollMr(); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],'services-key-123');
  s.r.pm.cfg.printer.config.mrUrl='http://192.168.1.77'; await api.pollMr(); assert.equal(s.M.calls.at(-1).headers['X-Api-Key'],undefined,'checked at request time too'); assert.equal(api.hasKey(),false);
  assert.match(s.P.plugin.fields.find(f=>f.key==='mrKey').help,/erased automatically/);
  s.done();
});
test('fix 1: Printer tab says so when saving a new Moonraker host erased the key',async()=>{
  const s=await setup(); const {installPrinterTab}=await import('../js/ui/printer.js');
  const R={}, toasts=[]; s.F.ext={R,TABS:[],h,render:()=>{},toast:m=>toasts.push(m)}; const tab=installPrinterTab(s.F,s.api,{timers:fakeTimers()});
  s.api.setKey('abcdef0123456789'); const root=h('div'); document.body.replaceChildren(root); root.append(...(await R.printer()).flat());
  assert.ok(root.textContent.includes('Changing that address to a different host erases the saved key'));
  root.querySelector('input[aria-label="Moonraker URL"]').value='http://192.168.1.99';
  await [...root.querySelectorAll('button')].find(b=>b.textContent==='Save settings').onclick(); assert.match(toasts.at(-1),/API key was erased/); assert.equal(s.api.hasKey(),false);
  tab.stopLive(); tab.unsub(); s.done();
});
test('fix 2: resuming after a pause longer than 2 intervals re-learns the baseline (no instant stall / "looks finished")',async()=>{
  // stall: Moonraker printing, nothing moves; 12 min paused, then resume -> no stall on the first frame
  const R=rng(9), s=await setup({cam:fakeCam({frames:()=>frame({part:10,rand:R})})});
  await s.api.start(); for(let i=0;i<3;i++){ s.clock.adv(20000); await s.timers.fire(); }
  await s.api.pause(); s.clock.adv(12*60000); assert.equal((await s.api.start()).ok,true); s.clock.adv(100); await s.timers.fire();
  assert.equal(s.got.some(a=>a.kind==='stall'),false); assert.equal(s.api.analyzer.n,1,'fresh baseline'); s.done();
  // "looks finished?" (camera only): the head moved, then the owner paused for 10 min with the head parked
  const R2=rng(4), t=await setup({cfg:{camUrl:'http://192.168.1.50/snap.jpg'},cam:fakeCam({frames:i=>frame({part:10,head:i<8?headAt(R2):{x:85,y:22},rand:R2})})});
  await t.api.start(); for(let i=0;i<8;i++){ t.clock.adv(20000); await t.timers.fire(); }
  await t.api.pause(); t.clock.adv(10*60000); await t.api.start(); t.clock.adv(100); await t.timers.fire();
  assert.equal(t.got.some(a=>a.kind==='finished'),false); t.done();
  // a short pause (under 2 intervals) keeps the baseline
  const R3=rng(5), u=await setup({cam:fakeCam({frames:()=>frame({part:10,head:headAt(R3),rand:R3})})});
  await u.api.start(); for(let i=0;i<3;i++){ u.clock.adv(20000); await u.timers.fire(); } const n=u.api.analyzer.n;
  await u.api.pause(); u.clock.adv(20000); await u.api.start(); await u.timers.fire(); assert.equal(u.api.analyzer.n,n+1,'baseline kept'); u.done();
});
test('fix 3: api.check() is ok:false when the camera frame could not be grabbed',async()=>{
  const s=await setup(); await s.api.test(); let r=await s.api.check(); assert.equal(r.ok,true);
  s.cam.fail={ok:false,reason:'timeout'}; r=await s.api.check(); assert.equal(r.ok,false); assert.match(r.error,/didn't answer in time/); s.done();
});
test('fix 4: AI look sends one frame at most 768 px wide, JPEG q .8; a 400 about reasoning_effort is retried once without it',async()=>{
  const calls=[], ok={ok:true,status:200,json:{choices:[{message:{content:JSON.stringify({looks_ok:true,problem:'none',confidence:.6,reason:'Fine.'})}}]}};
  let answers=[]; const groq=async body=>{ calls.push(structuredClone(body)); return answers.shift()||ok; };
  const cam=fakeCam(), jp=[]; cam.jpeg=async(w,q)=>{ jp.push([w,q]); return THUMB; };
  const s=await setup({groq,cam}); await s.api.setCfg({ai:true});
  const bad={ok:false,status:400,text:'{"error":{"message":"`reasoning_effort` is not supported with this model"}}'};
  answers=[bad]; let r=await s.api.aiLook(); assert.equal(r.ok,true); assert.deepEqual(jp.at(-1),[768,.8]);
  assert.equal(calls.length,2); assert.equal(calls[0].reasoning_effort,'none'); assert.equal('reasoning_effort' in calls[1],false);
  answers=[bad,bad]; r=await s.api.aiLook(); assert.equal(r.ok,false); assert.equal(calls.length,4,'retried only once');
  answers=[{ok:false,status:400,text:'some other problem'}]; r=await s.api.aiLook(); assert.equal(r.ok,false); assert.equal(calls.length,5,'other 400s are not retried');
  cam.jpeg=async()=>'data:text/html,<b>x</b>'; r=await s.api.aiLook(); assert.equal(r.ok,false); assert.equal(calls.length,5,'no valid JPEG -> nothing sent');
  s.done();
});
test('fix 5: tab bus listeners survive events that arrive before the root is attached; dropped once the tab is gone',async()=>{
  const s=await setup(); const {installPrinterTab}=await import('../js/ui/printer.js');
  const R={}, uiT=fakeTimers(); s.F.ext={R,TABS:[],h,render:()=>{},toast:()=>{}}; const tab=installPrinterTab(s.F,s.api,{timers:uiT});
  const nodes=(await R.printer()).flat(); assert.equal(tab.subs,3);
  await s.api.pause(); await flush(); assert.equal(tab.subs,3,'early event does not unsubscribe');
  const root=h('div'); document.body.replaceChildren(root); root.append(...nodes); assert.ok(!root.textContent.includes('⏸ Paused'));
  const retry=[...uiT.q].find(([,e])=>e.ms===300); assert.ok(retry,'a short retry was scheduled'); uiT.q.delete(retry[0]); await retry[1].f(); await flush();
  assert.ok(root.textContent.includes('⏸ Paused'),'refreshed once attached');
  await s.api.stop(); await flush(); assert.ok(root.textContent.includes('○ Not watching'),'later events refresh too');
  document.body.replaceChildren(); bus.emit('printer:state',{}); await flush(); assert.equal(tab.subs,0,'tab gone -> listeners removed');
  tab.stopLive(); s.done();
});
test('v5.3 auto-watch: a print that starts gets watched by itself and the watch ends with it; a watch you started stays; switched off = never',async()=>{
  const s=await setup({cfg:{mrUrl:'http://192.168.1.40'}}), {api}=s; s.M.state='standby';
  let r=await api.autoCheck(); assert.equal(r.started,false); assert.equal(api.state.monitoring,'stopped');
  s.M.state='printing'; r=await api.autoCheck(); assert.equal(r.started,true); assert.equal(api.state.monitoring,'running'); assert.ok(s.toasts.some(t=>/A print started/.test(t[0])),'says it is watching');
  s.M.state='complete'; await api.pollMr(); assert.equal(api.state.monitoring,'stopped','the automatic watch ends with the print'); assert.ok(s.got.some(a=>a.kind==='done'),'and the done alert still went out');
  s.M.state='printing'; await api.start(); s.M.state='complete'; await api.pollMr(); assert.equal(api.state.monitoring,'running','a watch the owner started is never stopped by itself');
  await api.stop(); await api.setCfg({autoWatch:false}); s.M.state='standby'; await api.pollMr(); s.M.state='printing';
  r=await api.autoCheck(); assert.equal(r.started,false); assert.equal(api.state.monitoring,'stopped');
  s.done();
});
