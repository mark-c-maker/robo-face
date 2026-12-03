// Printer Watch: LOOI keeps an eye on the owner's 3D printer through an IP camera (+ optional Klipper/Moonraker) and raises honest,
// uncertain-by-default alerts ("looks unusual, please take a look"). It NEVER pauses or cancels a print by itself: those are tools the
// owner must approve by tapping (TAP prefix), behind the 'printer.control' permission which is off by default.
// One frame per interval, a 96x72 canvas, and no work at all while monitoring is paused/stopped or the page is hidden (browsers suspend
// pages when the screen is off, so we say so instead of pretending to watch).
import {TAP} from './manager.js';
import {bus as globalBus} from '../core/bus.js';
import {PrintAnalyzer,FW,FH,clampRoi,SENS} from '../printer/analyze.js';
import {createMoonraker,cleanUrl,fetchInit,mixedBlocked,fmtDur} from '../printer/moonraker.js';
import {groqChat} from '../brain/groq.js';
import {installPrinterTab} from '../ui/printer.js';

export const DEDUPE=20*60000, KEEP=30, AI_W=768, AI_Q=.8;
export const DEFAULTS={camUrl:'',camType:'auto',mrUrl:'',interval:20,sensitivity:'normal',ai:false,visionModel:'qwen/qwen3.8-27b',roi:{x:0,y:0,w:1,h:1},monitor:'stopped',autoWatch:true};
export const IDLE_POLL=60000;   // v5.3: with Moonraker set, look once a minute whether a print started (page visible only), then watch it by itself
export const isStream=(url,type)=>type==='mjpeg'||(type!=='snapshot'&&/action=stream|\.mjpe?g\b|mjpg|\/stream\b|video\.cgi|faststream/i.test(url||''));
export const REASON={
  mixed:"This page is HTTPS but the camera address is plain HTTP with a name Chrome can't tell is local, so Chrome blocks it (mixed content). Use the camera's IP address (like http://192.168.1.50/...) so Chrome can ask for local-network permission, or give the camera an HTTPS address.",
  cors:"The camera picture loads, but the camera doesn't let web pages read its pixels (no CORS header). LOOI can show it but can't check it automatically. Fixes: run tools/printer-bridge.py on a computer on your Wi-Fi, or start ustreamer/crowsnest with --allow-origin set to this site, or open LOOI from the printer's own web server.",
  fetch:"Couldn't reach the camera. Check the address and that this phone is on the same Wi-Fi. If Chrome asked about devices on your local network, it has to be allowed (site settings).",
  blocked:"Couldn't reach the camera. Check the address and that this phone is on the same Wi-Fi. If Chrome asked about devices on your local network, it has to be allowed (site settings).",
  auth:"The camera wants a password. Browsers can't reliably send camera passwords to another site; use tools/printer-bridge.py.",
  notimage:"That address didn't return a picture. Use the snapshot address (for crowsnest usually .../webcam/?action=snapshot).",
  decode:"The camera sent something that isn't a readable picture.",
  timeout:"The camera didn't answer in time.",
  unset:'No camera address set yet.',
};
export const reasonText=(r,status)=>r==='http'?`The camera answered HTTP ${status}.`:REASON[r]||'Camera problem.';
const IMP={critical:.95,warning:.8,info:.5};
const MOVES={critical:['printer_alarm','startled'],warning:['printer_concern','worried'],info:['printer_concern','worried'],done:['printer_done','celebrate']};
const clip=(s,n=60)=>String(s??'').replace(/[\u0000-\u001f\[\]]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const JPEG=/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

// Real camera access (browser only). grab() -> {ok,img:ImageData 96x72,w,h} | {ok:false,reason:'fetch'|'cors'|'http'|'auth'|'notimage'|'decode'|'timeout',status?}
export function browserCamera({doc=globalThis.document,fetcher=(...a)=>globalThis.fetch(...a),timeout=8000}={}){
  let cx=null, last=null, img=null, imgUrl=null, objUrl=null;
  const canvas=(w,h)=>{ const c=doc.createElement('canvas'); c.width=w; c.height=h; return c; };
  // review fix: a canvas tainted once (CORS-less MJPEG <img>) stays tainted forever, so drop it on a read error; otherwise every later
  // grab (even from a CORS-clean bridge URL) would keep failing until a page reload
  const small=src=>{ cx??=canvas(FW,FH).getContext('2d',{willReadFrequently:true}); cx.drawImage(src,0,0,FW,FH); try{ return cx.getImageData(0,0,FW,FH); }catch(e){ cx=null; throw e; } };
  const loadImg=(url,cors)=>new Promise(res=>{ const i=new Image(); let done=false;
    const fin=ok=>{ if(done) return; done=true; clearTimeout(t); i.onload=i.onerror=null; if(!ok) try{ i.src=''; }catch{} res(ok?i:null); };
    const t=setTimeout(()=>fin(false),timeout); if(cors) i.crossOrigin='anonymous'; i.onload=()=>fin(true); i.onerror=()=>fin(false); i.src=url; });
  const C={
    async grab(url,type){
      if(isStream(url,type)) return C.grabStream(url);
      const ac=new AbortController(), t=setTimeout(()=>ac.abort(),timeout);
      try{
        let r; try{ r=await fetcher(url,fetchInit(url,{signal:ac.signal})); }catch{ return {ok:false,reason:ac.signal.aborted?'timeout':'fetch'}; }
        if(!r.ok) return {ok:false,reason:r.status===401||r.status===403?'auth':'http',status:r.status};
        const ct=String(r.headers?.get?.('content-type')||'').toLowerCase();
        if(ct.includes('multipart')){ try{ ac.abort(); }catch{} return C.grabStream(url); }   // it was an MJPEG stream after all; never read an endless body
        if(ct&&!ct.startsWith('image/')) return {ok:false,reason:'notimage'};
        const blob=await r.blob(); let bmp; try{ bmp=await createImageBitmap(blob); }catch{ return {ok:false,reason:'decode'}; }
        try{ const d=small(bmp); last={blob}; return {ok:true,img:d,w:bmp.width,h:bmp.height}; }finally{ bmp.close?.(); }
      }catch{ return {ok:false,reason:ac.signal.aborted?'timeout':'fetch'}; }
      finally{ clearTimeout(t); }
    },
    // MJPEG: an <img crossorigin> kept in the page (hidden) so Chrome keeps decoding frames; pixels are readable only if the camera sends CORS headers
    async grabStream(url){
      if(!img||imgUrl!==url){ C.release(); const i=await loadImg(url,true); if(!i) return {ok:false,reason:'fetch',stream:true};
        i.setAttribute('aria-hidden','true'); i.style.cssText='position:fixed;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none'; doc.body?.append(i); img=i; imgUrl=url; }
      try{ const d=small(img); last={img}; return {ok:true,img:d,w:img.naturalWidth,h:img.naturalHeight,stream:true}; }catch{ return {ok:false,reason:'cors',stream:true}; }
    },
    // can the camera at least be DISPLAYED (no CORS needed)?
    async probe(url){ const i=await loadImg(url,false); if(i) try{ i.src=''; }catch{} return !!i; },
    async jpeg(maxW=320,q=.7){ if(!last) return null; let src=last.img, bmp=null; if(last.blob){ bmp=await createImageBitmap(last.blob); src=bmp; }
      try{ const w0=src.width||src.naturalWidth, h0=src.height||src.naturalHeight; if(!w0||!h0) return null; const k=Math.min(1,maxW/w0), c=canvas(Math.round(w0*k),Math.round(h0*k));
        c.getContext('2d').drawImage(src,0,0,c.width,c.height); return c.toDataURL('image/jpeg',q); }catch{ return null; }finally{ bmp?.close?.(); } },
    thumb(maxW=320,q=.7){ return C.jpeg(maxW,q); },
    blobUrl(){ if(!last?.blob) return null; try{ if(objUrl) URL.revokeObjectURL(objUrl); objUrl=URL.createObjectURL(last.blob); return objUrl; }catch{ return null; } },
    release(){ if(img){ try{ img.src=''; img.remove(); }catch{} img=null; imgUrl=null; } },   // stops a running MJPEG download (battery, Wi-Fi)
  };
  return C;
}

export function installPrinter(F,o={}){
  const bus=F.bus||globalBus, store=F.store, now=o.now||F.now||(()=>Date.now());
  const timers=o.timers||{set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)};
  const doc=o.doc!==undefined?o.doc:globalThis.document;
  const cam=o.camera||browserCamera({doc});
  const fetcher=o.fetcher||((...a)=>globalThis.fetch(...a));
  const pageProto=o.pageProto||(()=>globalThis.location?.protocol||'https:');
  const groq=o.groq||groqChat;
  const groqKey=o.groqKey||F.groqKey||(()=>{ try{ return globalThis.localStorage?.getItem('groq_key')||''; }catch{ return ''; } });
  let ctx=null;
  const S={auto:false,idle:null,monitor:'stopped',camera:'unset',reason:'unset',detail:'',mr:null,mrErr:null,last:null,events:[],fails:0,camRead:false,timer:null,busy:false,expect:null,dismissed:new Map(),lastPush:null};
  // config, cleaned on every read (the Services tab can write raw strings)
  const cfg=()=>{ const c={...DEFAULTS,...(ctx?.cfg||{})}; c.camUrl=c.camUrl?(cleanUrl(c.camUrl).url||''):''; c.mrUrl=c.mrUrl?(cleanUrl(c.mrUrl,{base:true}).url||''):'';
    c.interval=Math.max(5,Math.min(3600,Math.round(+c.interval)||20)); if(!SENS[c.sensitivity]) c.sensitivity='normal'; c.roi=clampRoi(c.roi); c.ai=c.ai===true; c.autoWatch=c.autoWatch!==false; return c; };
  const an=new PrintAnalyzer();
  const ivMs=()=>cfg().interval*1000, hidden=()=>!!doc?.hidden;
  const persistEvents=()=>{ try{ Promise.resolve(store?.set?.('printer.events',S.events)).catch(()=>{}); }catch{} };
  const event=text=>{ S.events.push({ts:now(),text:clip(text,200)}); while(S.events.length>25) S.events.shift(); persistEvents(); };
  const mrInfo=()=>cfg().mrUrl?(S.mrErr?{error:S.mrErr}:S.mr?{...S.mr}:{state:'unknown'}):null;
  const emit=()=>{ try{ bus.emit('printer:state',{monitoring:S.monitor,camera:S.camera,moonraker:mrInfo()}); }catch{} };
  const toast=(m,a)=>{ try{ (F.ui?.toast||F.env?.toast)?.(m,a); }catch{} };
  // review fix: the API key belongs to ONE printer host. It is bound to the host it was saved for (config mrKeyHost, not secret) and erased
  // as soon as the Moonraker address points at a different host (Printer tab, Services tab or anything else), so it is never sent elsewhere.
  const hostOf=u=>{ try{ return u?new URL(u).host.toLowerCase():''; }catch{ return ''; } };
  const KEY_GONE='The Moonraker address now points to a different host, so the saved Moonraker API key was erased from this phone (it is only ever sent to the printer it was saved for). Enter the new printer\'s key if it needs one.';
  let quietGuard=false, seenHost='';   // seenHost: the Moonraker host keyGuard saw last time (set at init, then on every check)
  function keyGuard(){
    const cur=hostOf(cfg().mrUrl), prev=seenHost; seenHost=cur;
    if(!ctx?.secret.has('mrKey')) return false;
    let bound=ctx.cfg?.mrKeyHost||'';
    // review fix: a key saved elsewhere (Services tab) has no host yet. It belongs to the host that was configured when it was typed (the
    // last one seen), NOT to whatever the address says now: if the URL already moved to another host, binding to "now" would send A's key to B.
    if(!bound&&prev){ bound=prev; try{ Promise.resolve(ctx.setCfg({mrKeyHost:prev})).catch(()=>{}); }catch{} }
    else if(!bound){ if(cur) try{ Promise.resolve(ctx.setCfg({mrKeyHost:cur})).catch(()=>{}); }catch{} return false; }   // saved while no URL was set: bind to the first one
    if(bound===cur) return false;
    ctx.secret.del('mrKey'); try{ Promise.resolve(ctx.setCfg({mrKeyHost:''})).catch(()=>{}); }catch{} event('Moonraker API key erased: the Moonraker address changed to another host.');
    if(!quietGuard) toast('🖨️ '+KEY_GONE); return true;
  }
  const mrKey=()=>{ keyGuard(); return ctx?.secret.get('mrKey')||null; };
  const mrc=()=>{ const u=cfg().mrUrl; return u?createMoonraker({base:u,key:mrKey,fetcher,pageProto}):null; };
  const pickMove=k=>{ const c=MOVES[k]||MOVES.warning; return c.find(id=>!F.reg?.has||F.reg.has(id))||null; };
  // unprompted speech/emotes go through the arbiter; without one we only emote (never speak on our own)
  const offer=x=>{ try{ if(F.arbiter?.offer) return F.arbiter.offer(x); }catch(e){ console.warn('[printer] arbiter',e); }
    try{ if(x.move&&F.env?.mode?.()!=='off'){ const r=F.choreo?.play?.(x.move,{src:'app',silent:!!F.env?.muted?.()}); return {action:r?.ok?'emote':'drop'}; } }catch{} return {action:'drop'}; };

  // ---------- alerts (store collection 'alerts' is shared with other features: only touch src==='printer') ----------
  const mine=async()=>{ try{ return (await store.all('alerts')).filter(a=>a&&a.src==='printer').sort((a,b)=>b.ts-a.ts||b.id-a.id); }catch{ return []; } };
  const prune=async()=>{ const l=await mine(); for(const a of l.slice(KEEP)) try{ await store.remove('alerts',a.id); }catch{} };
  async function raise(f){
    const t=now(), dis=S.dismissed.get(f.kind); if(dis&&t-dis<DEDUPE) return {dup:true};
    const dup=(await mine()).find(a=>a.kind===f.kind&&t-a.ts<DEDUPE);
    if(dup){ dup.count=(dup.count||1)+1; dup.updated=t; try{ await store.put('alerts',dup); }catch{} emit(); return {dup:true,alert:dup}; }
    let frame=null; if(f.frame!==false) try{ frame=await cam.thumb?.(320,.7); }catch{}
    if(typeof frame!=='string'||frame.length>400000||!JPEG.test(frame)) frame=null;
    const rec={src:'printer',kind:f.kind,severity:f.severity,confidence:f.confidence,message:f.message,ts:t,updated:t,count:1,ack:false,frame};
    try{ rec.id=await store.add('alerts',rec); }catch(e){ console.warn('[printer] alert not stored',e); } await prune();
    const pay={id:rec.id,kind:f.kind,severity:f.severity,confidence:f.confidence,message:f.message,ts:t}; if(frame) pay.frame=frame;
    try{ bus.emit('printer:alert',pay); }catch{}
    event(`${f.severity==='critical'?'‼ ':f.severity==='warning'?'⚠ ':''}${f.message}`);
    const done=f.kind==='done'||f.kind==='finished';   // review fix: the camera-only "looks finished?" guess is a done notice (cat alert, printer_done), not a safety alarm
    offer({cat:done?'alert':'safety',key:'printer:'+f.kind,importance:done?.6:(IMP[f.severity]||.6),text:f.say||f.message,move:pickMove(done?'done':f.severity),cd:DEDUPE});
    toast('🖨️ '+(f.say||f.message),{label:'View',fn:()=>{ try{ F.ui?.open?.('printer'); }catch{} }});
    emit(); return {dup:false,alert:rec};
  }
  async function ack(id){ const a=(await mine()).find(x=>x.id===id); if(!a) return {ok:false,error:'No such alert.'}; a.ack=true; a.ackAt=now(); await store.put('alerts',a); emit(); return {ok:true}; }
  async function dismiss(id){ const a=(await mine()).find(x=>x.id===id); if(!a) return {ok:false,error:'No such alert.'}; S.dismissed.set(a.kind,now()); await store.remove('alerts',id); emit(); return {ok:true}; }

  // ---------- Moonraker ----------
  async function transition(prev,st){
    const exp=S.expect&&now()<S.expect.until&&S.expect.want.includes(st.state); if(exp) S.expect=null;
    event(`Printer: ${prev} → ${st.state}`); const file=st.filename?` "${clip(st.filename,60)}"`:'', fr=S.last&&now()-S.last.ts<ivMs()*2?undefined:false;
    if(st.state==='complete') await raise({kind:'done',severity:'info',confidence:.95,message:`Your print${file} is finished.`,say:'Your 3D print is done!',frame:fr});
    else if(st.state==='error') await raise({kind:'error',severity:'warning',confidence:.95,message:`The printer reports that the print${file} failed${st.message?': '+clip(st.message,120):'.'}`,frame:fr});
    else if(st.state==='paused'&&!exp) await raise({kind:'paused',severity:'warning',confidence:.9,message:`The printer paused the print${file}. I don't know why: someone may have paused it, or it may need you (filament?).`,frame:fr});
    else if(st.state==='cancelled'&&!exp) await raise({kind:'cancelled',severity:'info',confidence:.9,message:`The printer reports the print${file} was cancelled.`,frame:fr});
    if(st.state==='printing'&&prev!=='paused') an.reset();   // a new print: learn a fresh baseline
    // v5.3: a watch LOOI started by itself ends by itself when the print is over
    if(S.auto&&['complete','error','cancelled','standby'].includes(st.state)){ S.auto=false; await stop(); event('Print over: the automatic watch stopped'); }
  }
  async function pollMr(){
    const m=mrc(); if(!m) return null; const r=await m.status();
    if(!r.ok){ if(S.mrErr!==r.error) event('Moonraker: '+r.error); S.mrErr=r.error; return r; }
    // prev = last GOOD state, kept across outages, so a print that finished while Moonraker was unreachable still says so
    const prev=S.mr?.state; S.mrErr=null; const {ok,...st}=r; S.mr={...st,ts:now()};
    if(prev&&prev!==st.state) await transition(prev,st);
    return r;
  }
  // ---------- camera ----------
  async function classify(url,g){
    if(g.reason==='fetch'||g.reason==='cors'){
      if(mixedBlocked(url,pageProto())) return {state:'disconnected',reason:'mixed'};
      let view=g.reason==='cors'; if(!view) try{ view=!!(await cam.probe?.(url)); }catch{ view=false; }
      return view?{state:'view-only',reason:'cors'}:{state:'disconnected',reason:'blocked'};
    }
    return {state:'disconnected',reason:g.reason,status:g.status};
  }
  // review fix: a camera whose pixels were already readable (CORS OK) during this session and then fails has a connection problem, not a
  // CORS problem. Calling it 'view-only' would stop every later automatic grab, so it could never recover or raise camera_lost.
  async function reclassify(url,g){ const k=await classify(url,g); return S.camRead&&k.state==='view-only'?{state:'disconnected',reason:'blocked'}:k; }
  const setCam=(state,reason,detail)=>{ S.camera=state; S.reason=reason; S.detail=detail; if(state==='ok') S.camRead=true; };
  const mrCtx=()=>({printing:!S.mrErr&&S.mr?.state==='printing',mr:!!cfg().mrUrl&&!S.mrErr&&!!S.mr});
  async function grabAndAnalyse(){
    const c=cfg(), g=await cam.grab(c.camUrl,c.camType);
    if(!g.ok) return {ok:false,g};
    if(S.camera!=='ok') setCam('ok',null,`${g.w||'?'}×${g.h||'?'}${g.stream?' stream':''}`); S.fails=0;
    // review fix: after a gap of more than 2 intervals (paused, stopped, screen off, throttled timer) the old baseline and "last motion"
    // time are stale; comparing against them made the first frame after resuming look like a long stall / "looks finished". Re-learn instead.
    if(S.lastPush!=null&&now()-S.lastPush>2*ivMs()) an.reset();
    S.lastPush=now();
    const res=an.push(g.img,now(),mrCtx()); S.last={ts:now(),...res.m};
    for(const f of res.found) await raise(f);
    return {ok:true,res};
  }
  async function check({auto=false}={}){
    if(S.busy) return {ok:false,error:'A check is already running.'}; S.busy=true;
    try{
      const c=cfg(); if(c.mrUrl) await pollMr();
      let r=null;
      if(c.camUrl&&S.camera!=='view-only'){   // view-only: pixels can't be read, so don't keep downloading frames we can't use
        r=await grabAndAnalyse();
        if(!r.ok){ const wasOk=S.camera==='ok'; S.fails++;
          if(S.fails===1||!auto){ const k=await reclassify(c.camUrl,r.g); setCam(k.state,k.reason,reasonText(k.reason,k.status)); if(k.state==='view-only') event('Camera is view-only: automatic checks need CORS.'); }
          if(auto&&S.fails===3&&(wasOk||S.camera!=='view-only')) await raise({kind:'camera_lost',severity:'warning',confidence:.8,message:"I can't get a picture from the printer camera any more. "+S.detail,frame:false}); }
      }
      // review fix: a failed frame grab is a failed check (never pretend), even though Moonraker may have answered
      emit(); return r&&!r.ok?{ok:false,error:S.detail||"Couldn't get a picture from the printer camera.",r}:{ok:true,r};
    }finally{ S.busy=false; }
  }
  // ---------- monitor loop ----------
  function schedule(ms=ivMs()){ if(S.timer!=null) timers.clear(S.timer); S.timer=null; if(S.monitor==='running'&&!hidden()) S.timer=timers.set(tick,ms); }
  async function tick(){ S.timer=null; if(S.monitor!=='running'||hidden()) return; try{ await check({auto:true}); }catch(e){ console.warn('[printer] check failed',e); } schedule(); }
  async function setMonitor(m){ S.monitor=m; try{ await ctx?.setCfg({monitor:m}); }catch{} }
  // v5.3 automatic watch: while nothing is being watched, ask Moonraker once a minute (page visible only) whether a print is running
  const idleTimers=o.idleTimers||{set:(f,ms)=>{ const t=setTimeout(f,ms); try{ t?.unref?.(); }catch{} return t; },clear:id=>clearTimeout(id)};
  function armIdle(ms=IDLE_POLL){ if(S.idle!=null) idleTimers.clear(S.idle); S.idle=null; const c=cfg(); if(c.mrUrl&&c.autoWatch&&S.monitor==='stopped') S.idle=idleTimers.set(idleTick,ms); }
  async function idleTick(){ S.idle=null; try{ await autoCheck(); }catch(e){ console.warn('[printer] auto check',e); } armIdle(); }
  async function autoCheck(){
    const c=cfg(); if(!c.mrUrl||!c.autoWatch||S.monitor!=='stopped'||hidden()||S.busy) return {started:false};
    const r=await pollMr(); if(!r?.ok||r.state!=='printing'||S.monitor!=='stopped') return {started:false,state:r?.state};
    const s=await start(); if(!s.ok) return {started:false,error:s.error};
    S.auto=true; event('A print started: watching it automatically'); toast(`🖨️ A print started${S.mr?.filename?' ("'+clip(S.mr.filename,40)+'")':''}. I'm watching it and will tell you if it fails or finishes.`,{label:'View',fn:()=>{ try{ F.ui?.open?.('printer'); }catch{} }});
    return {started:true}; }
  async function start(){
    const c=cfg(); if(!c.camUrl&&!c.mrUrl) return {ok:false,error:'Set a camera or Moonraker address in the Printer tab first.'};
    // review fix: always re-check a configured camera before claiming it works: an 'ok' from an earlier test or session may be stale (camera
    // unplugged since monitoring was stopped), and an unreachable one may be on now. test() also polls Moonraker when it is set.
    if(c.camUrl) await test(); else if(c.mrUrl&&!S.mr) await pollMr();
    const camOk=c.camUrl&&S.camera==='ok', mrOk=c.mrUrl&&!S.mrErr&&!!S.mr;   // only claim what really answered
    if(!camOk&&!mrOk) return {ok:false,error:`Nothing I can watch automatically right now. ${S.detail||S.mrErr||''}`.trim()};
    if(S.monitor!=='paused') an.reset(); S.fails=0; await setMonitor('running'); event('Monitoring started'); schedule(100); emit();
    const parts=[camOk?'camera':null,mrOk?'Moonraker':null].filter(Boolean).join(' + ');
    return {ok:true,monitoring:'running',watching:parts,summary:`Watching the printer (${parts}) every ${c.interval} s. Checks pause while the screen is off or LOOI is in the background.`,
      ...(c.camUrl&&!camOk?{camera_note:S.detail}:{})};
  }
  async function pause(){ await setMonitor('paused'); schedule(); cam.release?.(); event('Monitoring paused'); emit(); return {ok:true,monitoring:'paused',summary:'Printer monitoring paused.'}; }
  async function stop(){ S.auto=false; await setMonitor('stopped'); schedule(); cam.release?.(); an.reset(); event('Monitoring stopped'); emit(); armIdle(); return {ok:true,monitoring:'stopped',summary:'Printer monitoring stopped.'}; }
  // first contact must come from a tap ("Test connection"): Chrome shows its local-network permission prompt only for a user gesture
  async function test(){
    const c=cfg(), out={};
    if(c.camUrl){ cam.release?.(); const g=await cam.grab(c.camUrl,c.camType);
      if(g.ok){ setCam('ok',null,`${g.w||'?'}×${g.h||'?'}${g.stream?' stream':''}`); S.fails=0; out.camera={ok:true,detail:S.detail}; }
      else { const k=await reclassify(c.camUrl,g); setCam(k.state,k.reason,reasonText(k.reason,k.status)); out.camera={ok:false,state:k.state,error:S.detail}; } }
    else setCam('unset','unset','');
    if(c.mrUrl){ const r=await pollMr(); out.moonraker=r.ok?{ok:true,state:r.state}:{ok:false,error:r.error}; }
    event(`Connection test: camera ${S.camera}${c.mrUrl?', Moonraker '+(out.moonraker.ok?'ok':'failed'):''}`); emit();
    const ok=!!(out.camera?.ok||out.camera?.state==='view-only'||out.moonraker?.ok);
    const summary=[c.camUrl?(out.camera.ok?'Camera OK, automatic checks possible.':out.camera.state==='view-only'?'Camera view-only: '+S.detail:'Camera: '+S.detail):null,c.mrUrl?(out.moonraker.ok?`Moonraker OK (${out.moonraker.state}).`:'Moonraker: '+out.moonraker.error):null].filter(Boolean).join(' ')||'Nothing set up yet.';
    return {ok,...out,summary,...(ok?{}:{error:summary})};
  }
  // ---------- optional external AI look: ONE frame, only if the owner switched it on AND asked ----------
  async function aiLook(){
    const key=groqKey(); if(!key) return {ok:false,error:'No Groq key is set.'};
    // review fix: at most 768 px wide, JPEG q .8 (smaller upload, fewer image tokens)
    let url=null; try{ url=await cam.jpeg?.(AI_W,AI_Q); }catch{} if(typeof url!=='string'||!JPEG.test(url)) return {ok:false,error:"Couldn't get a picture to send."};
    const model=/^[\w./:-]{1,80}$/.test(cfg().visionModel)?cfg().visionModel:DEFAULTS.visionModel;
    const body={model,temperature:.2,max_completion_tokens:300,reasoning_effort:'none',response_format:{type:'json_object'},messages:[
      {role:'system',content:'You see one photo from a camera pointed at a 3D printer. Reply only JSON: {"looks_ok":true|false|null,"problem":"none|spaghetti|detached|blob|smoke|no_print_visible|unclear","confidence":0..1,"reason":"one short sentence"}. If you are unsure, use null and "unclear".'},
      {role:'user',content:[{type:'text',text:'Does this 3D print look OK?'},{type:'image_url',image_url:{url}}]}]};
    let r; try{ r=await groq(body,{key,kind:'vision'}); }catch{ return {ok:false,error:'Network error reaching Groq.'}; }
    // review fix: not every vision model accepts reasoning_effort; if Groq says so (HTTP 400 naming it), ask once more without it
    if(r&&!r.ok&&r.status===400&&/reasoning_effort/i.test(r.text||'')){ delete body.reasoning_effort; try{ r=await groq(body,{key,kind:'vision'}); }catch{ return {ok:false,error:'Network error reaching Groq.'}; } }
    if(!r?.ok) return {ok:false,error:r?.status===401?'Groq rejected the key.':(r?.status===404||(r?.status===400&&/model/i.test(r?.text||'')))?`The vision model "${model}" isn't available (preview models change). Set another one in the Printer tab.`:`Groq answered HTTP ${r?.status}.`};
    let j=null; try{ j=JSON.parse(r.json?.choices?.[0]?.message?.content||''); }catch{}
    if(!j||typeof j!=='object') return {ok:false,error:"The AI's answer wasn't readable."};
    const cf=+j.confidence;
    return {ok:true,opinion:{source:`AI opinion (Groq ${model}); it can be wrong`,looks_ok:typeof j.looks_ok==='boolean'?j.looks_ok:null,problem:clip(j.problem,30)||'unclear',confidence:Number.isFinite(cf)?Math.max(0,Math.min(1,cf)):null,reason:clip(j.reason,200)}};
  }
  async function checkTool({ai=false}={}){
    const c=cfg(); if(!c.camUrl) return {ok:false,error:'No printer camera is set up (Printer tab).'};
    if(S.camera==='view-only') return {ok:false,error:'I can show the camera but not analyse it. '+S.detail};
    if(c.mrUrl) await pollMr();
    const r=await grabAndAnalyse();
    if(!r.ok){ const k=await reclassify(c.camUrl,r.g); setCam(k.state,k.reason,reasonText(k.reason,k.status)); emit(); return {ok:false,error:S.detail}; }
    const m=r.res.m, out={ok:true,method:'simple local picture checks (motion, brightness, texture), not real understanding',
      findings:r.res.found.map(f=>({kind:f.kind,confidence:f.confidence,message:f.message})),
      picture:m.dark?'almost black':m.frozen?'identical to the last one (feed may be frozen)':'normal',
      motion:an.n<2?'unknown (only one picture so far)':m.motion>.008?'something moved since the last picture':'nothing moved since the last picture'};
    if(ai){ if(!c.ai) out.ai_opinion='The external AI check is switched off (Printer tab → settings).'; else { const a=await aiLook(); out.ai_opinion=a.ok?a.opinion:{error:a.error}; } }
    out.summary=out.findings.length?out.findings.map(f=>f.message).join(' '):'Nothing unusual in the simple checks.';
    emit(); return out;
  }
  async function statusTool(){
    const c=cfg(); if(!c.camUrl&&!c.mrUrl) return {ok:false,error:'No printer is set up yet (Printer tab).'};
    if(c.mrUrl&&(!S.mr||S.mrErr||now()-S.mr.ts>15000)) await pollMr();
    const st=S.mr, open=(await mine()).filter(a=>!a.ack).length;
    const printer=!c.mrUrl?null:S.mrErr?{error:S.mrErr}:st?{state:st.state,file:st.filename||null,progress_pct:st.progress==null?null:Math.round(st.progress*100),elapsed:st.elapsed==null?null:fmtDur(st.elapsed),eta:st.eta==null?null:fmtDur(st.eta),
      nozzle_c:st.nozzle?.temp??null,nozzle_target_c:st.nozzle?.target??null,bed_c:st.bed?.temp??null,bed_target_c:st.bed?.target??null,...(st.message?{message:st.message}:{})}:null;
    const ago=S.last?Math.round((now()-S.last.ts)/1000):null;
    return {ok:true,monitoring:S.monitor,camera:{state:S.camera,...(S.detail?{detail:S.detail}:{})},printer,last_check_s_ago:ago,open_alerts:open,
      summary:[printer&&!printer.error?`Printer ${printer.state}${printer.progress_pct!=null?` ${printer.progress_pct}%`:''}${printer.eta?`, about ${printer.eta} left`:''}.`:printer?.error?'Moonraker unreachable.':null,`Camera ${S.camera}, monitoring ${S.monitor}.`,open?`${open} open alert(s).`:null].filter(Boolean).join(' ')};
  }
  // ---------- control (Moonraker), never automatic ----------
  const CTRL={pause:{need:['printing'],want:['paused'],past:'paused',q:f=>`${TAP}Pause the 3D print${f}? It can be resumed afterwards.`},
    resume:{need:['paused'],want:['printing'],past:'resumed',q:f=>`${TAP}Resume the 3D print${f}? Make sure nothing is in the nozzle's way.`},
    cancel:{need:['printing','paused'],want:['cancelled','standby'],past:'cancelled',q:f=>`${TAP}⚠️ CANCEL the 3D print${f}?\nThis STOPS IT FOR GOOD: it cannot be resumed, and the part on the bed stays unfinished. Only tap Yes if you are sure.`}};
  async function control(a,sleep=ms=>new Promise(r=>setTimeout(r,ms))){
    const m=mrc(); if(!m) return {ok:false,error:'Pausing or cancelling needs Moonraker (Klipper). Set its address in the Printer tab.'};
    const cur=await m.status(); if(!cur.ok) return {ok:false,error:cur.error};
    if(!CTRL[a].need.includes(cur.state)) return {ok:false,error:`The printer isn't ${a==='resume'?'paused':'printing'} right now (it says "${cur.state}"). Nothing was changed.`};
    S.expect={want:CTRL[a].want,until:now()+60000};
    const r=await m.action(a); if(!r.ok){ S.expect=null; return {ok:false,error:r.error}; }
    for(let i=0;i<6;i++){ await sleep(1500); const s=await m.status();
      if(s.ok&&CTRL[a].want.includes(s.state)){ const {ok,...st}=s; S.mr={...st,ts:now()}; S.mrErr=null; S.expect=null; event(`Print ${CTRL[a].past} (you tapped Yes; the printer confirmed "${s.state}")`); emit();
        return {ok:true,state:s.state,summary:`Print ${CTRL[a].past}. The printer confirms "${s.state}".`}; } }
    return {ok:false,error:`I sent "${a}" and Moonraker accepted it, but the printer hasn't confirmed the change yet. Please check the printer.`};
  }
  const fileQ=()=>S.mr?.filename?` "${clip(S.mr.filename,60)}"`:'';
  const ctl=a=>({name:'printer_'+a,description:{pause:'Pause the current 3D print (owner must tap to approve).',resume:'Resume a paused 3D print (owner must tap).',cancel:'Cancel the current 3D print for good (owner must tap). Only when explicitly asked.'}[a],
    parameters:{type:'object',properties:{}},perm:'printer.control',confirm:async()=>CTRL[a].q(fileQ()),activity:()=>`🖨️ ${a} print`,run:(args,c)=>control(a,c?.sleep)});

  // ---------- settings ----------
  async function setCfg(p={}){
    const out={};
    if('camUrl' in p){ if(!String(p.camUrl||'').trim()) out.camUrl=''; else { const u=cleanUrl(p.camUrl); if(!u.ok) return {ok:false,error:u.error}; out.camUrl=u.url; } }
    if('mrUrl' in p){ if(!String(p.mrUrl||'').trim()) out.mrUrl=''; else { const u=cleanUrl(p.mrUrl,{base:true}); if(!u.ok) return {ok:false,error:u.error}; out.mrUrl=u.url; } }
    if('camType' in p){ if(!['auto','snapshot','mjpeg'].includes(p.camType)) return {ok:false,error:'bad camera type'}; out.camType=p.camType; }
    if('interval' in p){ const n=Math.round(+p.interval); if(!Number.isFinite(n)) return {ok:false,error:'Interval must be a number of seconds.'}; out.interval=Math.max(5,Math.min(3600,n)); }
    if('sensitivity' in p){ if(!SENS[p.sensitivity]) return {ok:false,error:'bad sensitivity'}; out.sensitivity=p.sensitivity; }
    if('ai' in p) out.ai=p.ai===true;
    if('visionModel' in p){ const v=String(p.visionModel||'').trim()||DEFAULTS.visionModel; if(!/^[\w./:-]{1,80}$/.test(v)) return {ok:false,error:'That model id looks wrong.'}; out.visionModel=v; }
    if('roi' in p) out.roi=clampRoi(p.roi);
    if('autoWatch' in p) out.autoWatch=p.autoWatch!==false;
    const hadKey=!!ctx?.secret.has('mrKey'), oldHost=hostOf(cfg().mrUrl);
    if(hadKey&&!ctx.cfg?.mrKeyHost&&oldHost) await ctx.setCfg({mrKeyHost:oldHost});   // a key saved before this fix belongs to the address it was used with
    quietGuard=true; let keyCleared=false;
    try{ if(F.pm?.setConfig) await F.pm.setConfig('printer',out); else await ctx?.setCfg(out); keyGuard(); keyCleared=hadKey&&!ctx?.secret.has('mrKey'); }finally{ quietGuard=false; }
    if('camUrl' in out||'camType' in out){ cam.release?.(); setCam('unset','unset',''); S.camRead=false; an.reset(); }
    if('mrUrl' in out){ S.mr=null; S.mrErr=null; }
    if(out.roi) an.setRoi(out.roi); if(out.sensitivity) an.setSensitivity(out.sensitivity);
    if('interval' in out&&S.monitor==='running') schedule();
    if('mrUrl' in out||'autoWatch' in out) armIdle(15000);
    emit(); return {ok:true,cfg:cfg(),...(keyCleared?{keyCleared:true,note:KEY_GONE}:{})};
  }
  const setKey=v=>{ const k=String(v||'').trim(); if(!k) return {ok:false,error:'empty'}; if(!/^[\x21-\x7e]{8,200}$/.test(k)) return {ok:false,error:"That doesn't look like an API key."};
    ctx.secret.set('mrKey',k); try{ Promise.resolve(ctx.setCfg({mrKeyHost:hostOf(cfg().mrUrl)})).catch(()=>{}); }catch{} return {ok:true}; };
  const clearKey=()=>{ ctx?.secret.del('mrKey'); try{ Promise.resolve(ctx?.setCfg({mrKeyHost:''})).catch(()=>{}); }catch{} };
  async function findCams(){ const m=mrc(); if(!m) return {ok:false,error:'Set the Moonraker address first.'}; return m.webcams(); }
  // what the live view should show: the frame we already downloaded (no second download) or the camera URL itself
  function viewSrc(){ const c=cfg(); if(!c.camUrl) return null;
    if(S.monitor==='running'&&S.camera==='ok'&&S.last&&now()-S.last.ts<ivMs()*2&&!isStream(c.camUrl,c.camType)){ const u=cam.blobUrl?.(); if(u) return u; }
    return isStream(c.camUrl,c.camType)?c.camUrl:c.camUrl+(c.camUrl.includes('?')?'&':'?')+'_t='+now(); }

  const api={get state(){ return {monitoring:S.monitor,camera:S.camera,reason:S.reason,detail:S.detail,moonraker:mrInfo(),last:S.last,hidden:hidden()}; },
    cfg,setCfg,setKey,hasKey:()=>!!ctx?.secret.has('mrKey'),clearKey,test,start,pause,stop,check:()=>check({auto:false}),checkTool,status:statusTool,
    alerts:mine,ack,dismiss,events:()=>[...S.events].reverse(),findCams,viewSrc,aiLook,raise,pollMr,tick,autoCheck,analyzer:an,isStream,_S:S};
  const pl={id:'printer',name:'Printer',icon:'🖨️',description:'3D printer watch (IP camera + optional Klipper/Moonraker)',enabledByDefault:true,
    hint:/\b(3d ?print\w*|printers?|printing|print job|my print|the print|klipper|moonraker|mainsail|fluidd|nozzle|spaghetti|filament|hot ?end|heat ?bed|bed temp\w*)\b/i,
    permissions:[{id:'printer.control',label:'Pause, resume or cancel prints (you always tap to approve)',risk:'sensitive',default:false}],
    fields:[{key:'camUrl',label:'Camera snapshot or stream URL',type:'text',placeholder:'http://192.168.1.50/webcam/?action=snapshot',help:'Full setup, test and live view: Printer tab.'},
      {key:'mrUrl',label:'Moonraker URL (optional)',type:'text',placeholder:'http://192.168.1.40'},{key:'mrKey',label:'Moonraker API key (optional)',type:'password',secret:true,help:'Sent only to the Moonraker address above. If that address changes to a different host, the saved key is erased automatically.'}],
    tools:[
      {name:'printer_status',description:'3D printer status: camera, monitoring, Klipper state/progress/temps/ETA.',parameters:{type:'object',properties:{}},activity:()=>'🖨️ printer status',run:()=>statusTool()},
      {name:'printer_check',description:'Look at the printer camera now. ai:true only if the user explicitly asks for an AI look.',parameters:{type:'object',properties:{ai:{type:'boolean'}}},activity:()=>'🖨️ checking the printer',run:a=>checkTool(a)},
      {name:'printer_monitor',description:'Start, pause or stop LOOI watching the 3D printer.',parameters:{type:'object',properties:{action:{type:'string',enum:['start','pause','stop']}},required:['action']},activity:a=>`🖨️ monitoring ${a.action}`,run:a=>({start,pause,stop})[a.action]()},
      ctl('pause'),ctl('resume'),ctl('cancel')],
    // review fix: don't say 'connected' when every configured source was tried and failed (camera unreachable AND Moonraker unreachable).
    // 'disconnected' (not 'error': a printer that is simply switched off shouldn't turn the header dot red). Untested sources still count
    // as connected (the manager blocks every printer tool otherwise, so nothing could ever test them), and so does a running/paused
    // monitor, so "stop watching" / "pause" keep working by voice while the printer is unreachable.
    status(){ const c=cfg(); if(!c.camUrl&&!c.mrUrl) return {state:'disconnected',detail:'set up in the Printer tab'};
      const detail=`camera ${S.camera}${c.mrUrl?(S.mrErr?', Moonraker unreachable':', Moonraker'):''} · monitoring ${S.monitor}`;
      const allFailed=(!c.camUrl||S.camera==='disconnected')&&(!c.mrUrl||!!S.mrErr);
      return allFailed&&S.monitor==='stopped'?{state:'disconnected',detail:`not reachable: ${detail}`}:{state:'connected',detail}; },
    async connect(){ const r=await test(); return r.ok?{ok:true,detail:r.summary}:{ok:false,error:r.error}; },
    async disconnect(){ await stop(); try{ await ctx?.setCfg({mrKeyHost:''}); }catch{} },
    init(c){ ctx=c; const k=cfg(); an.setSensitivity(k.sensitivity); an.setRoi(k.roi); keyGuard();
      Promise.resolve(store?.get?.('printer.events',[])).then(e=>{ if(Array.isArray(e)) S.events=[...e.slice(-25),...S.events].slice(-25); }).catch(()=>{});
      // resume after a reload (the local-network permission is remembered per site, so no tap is needed again)
      if(k.monitor==='running'&&(k.camUrl||k.mrUrl)){ S.monitor='running'; schedule(3000); } else if(o.autoPoll!==false) armIdle(15000); },
    api};
  F.pm.register(pl);
  if(doc?.addEventListener) doc.addEventListener('visibilitychange',()=>{ if(S.monitor!=='running') return;
    if(hidden()){ schedule(); cam.release?.(); event('Screen off or app in background: monitoring paused'); }
    else { an.reset(); event('Back on screen: monitoring resumed'); schedule(1500); } emit(); });
  if(doc?.addEventListener&&o.autoPoll!==false) doc.addEventListener('visibilitychange',()=>{ if(!hidden()&&S.monitor==='stopped') armIdle(3000); });
  // the Services tab writes mrUrl straight into the plugin config: check the key binding right away (not only at the next request)
  let offCfg=null; try{ offCfg=bus.on?.('plugin:changed',e=>{ if(e?.id==='printer') keyGuard(); }); }catch{}
  let tab=null; try{ if(F.ext&&o.tab!==false) tab=installPrinterTab(F,api,{timers:o.uiTimers}); }catch(e){ console.warn('[printer] tab not installed:',e); }
  emit();
  return {plugin:pl,api,tab,stop(){ if(S.timer!=null) timers.clear(S.timer); S.timer=null; if(S.idle!=null) idleTimers.clear(S.idle); S.idle=null; S.monitor='stopped'; cam.release?.(); try{ offCfg?.(); }catch{} }};
}
