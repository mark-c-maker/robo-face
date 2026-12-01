// Two interface modes for the main screen: "eyes" (v4's full-screen face) and "chat" (face shrinks to a band at the top, a
// type-to-chat panel fills the rest). The view is ONLY layout: app.js's voice mode (off/asleep/awake), the Brain history and the
// convo log are untouched by switching, so voice keeps working in chat view and typing keeps working in eyes view (☰ → Chat).
//   installModes(F, {doc, win, storage}) -> {view, set(v,{user}), toggle(), chat, el, destroy()}
// F needs: bus, face, convo, typed(text). Optional: choreo, arbiter, env (muted()).
import {createChatView} from '../ui/chatview.js';
export const VIEWS=['eyes','chat'], KEY='looi.view';
export function installModes(F,{doc=globalThis.document,win=doc?.defaultView||globalThis.window,storage=safeStorage(win)}={}){
  const {bus,face,choreo,arbiter,env}=F, body=doc.body, root=doc.documentElement;
  if(!body||!bus||typeof F.typed!=='function') throw new Error('modes: needs document, bus and typed()');
  ensureCss(doc);
  let view=VIEWS.includes(read(storage))?read(storage):'eyes';
  const chat=createChatView({doc,win,bus,convo:F.convo,typed:t=>F.typed(t),speaking:F.voice?()=>!!F.voice.speaking:null});
  body.append(chat.el);

  // ---- toggle: two 44px segments; floats under the status dots in eyes view, docks in the chat header in chat view (see apply) ----
  const tog=doc.createElement('div'); tog.id='viewtog'; tog.setAttribute('role','group'); tog.setAttribute('aria-label','Screen mode');
  const seg=(v,icon,label)=>{ const b=doc.createElement('button'); b.type='button'; b.dataset.view=v; b.textContent=icon; b.title=label; b.setAttribute('aria-label',label); b.onclick=()=>set(v,{user:true}); tog.append(b); return b; };
  seg('eyes','👀','Eyes view'); seg('chat','💬','Chat view'); body.append(tog);

  // ---- face sizing ----
  // Face.resize() measures innerWidth/innerHeight, which is right only when the canvas is full-screen. In chat view the canvas is a
  // CSS band, so measure the canvas itself; the backing store then matches its on-screen size × DPR and the eyes stay crisp and centred.
  const r0=face?.resize?.bind(face);
  if(face&&r0) face.resize=function(){
    if(view!=='chat'||!this.cv?.getBoundingClientRect) return r0();
    const b=this.cv.getBoundingClientRect(), W=Math.round(b.width), H=Math.round(b.height); if(W<20||H<20) return r0();
    const d=win?.devicePixelRatio||1; if(W===this.W&&H===this.H&&this.cv.width===Math.round(W*d)&&this.cv.height===Math.round(H*d)) return; // unchanged: don't clear/realloc the canvas on every visualViewport scroll
    this.W=W; this.H=H; this.cv.width=Math.round(W*d); this.cv.height=Math.round(H*d); this.ctx?.setTransform(d,0,0,d,0,0);
  };
  const refit=()=>{ try{ face?.resize?.(); }catch(e){ console.warn('[modes] resize',e); } };

  // ---- on-screen keyboard ----
  // Chrome on Android shrinks only the VISUAL viewport when the keyboard opens, so fixed elements at bottom:0 end up under it.
  // Track the keyboard height and lift the chat panel by it; while it is open the bottom bar hides and the face band slims down.
  const vv=win?.visualViewport; let kbOpen=false;
  function viewport(){
    const ih=win?.innerHeight||0, kb=vv?Math.max(0,Math.round(ih-vv.height-vv.offsetTop)):0, open=kb>80;
    root.style.setProperty('--kb',(open?kb:0)+'px'); root.style.setProperty('--vvtop',(vv?Math.round(vv.offsetTop):0)+'px');
    const bar=doc.getElementById('bar'); if(!open&&view==='chat'&&bar?.offsetHeight) root.style.setProperty('--cbar',bar.offsetHeight+'px');
    if(open!==kbOpen){ kbOpen=open; body.classList.toggle('kb-open',open); if(open) chat.list.scrollTop=chat.list.scrollHeight; }
    if(view==='chat') refit();
  }
  vv?.addEventListener('resize',viewport); vv?.addEventListener('scroll',viewport); win?.addEventListener?.('resize',viewport);

  function apply(){
    body.classList.toggle('view-chat',view==='chat'); body.classList.toggle('view-eyes',view==='eyes');
    for(const b of tog.children){ const on=b.dataset.view===view; b.setAttribute('aria-pressed',String(on)); }
    // in chat view the toggle docks into the panel header (the face band is too short to keep it clear of the eyes); in eyes view it floats under the status dots
    if(view==='chat'){ if(tog.parentNode!==chat.head) chat.head.prepend(tog); } else if(tog.parentNode!==body) body.append(tog);
    if(view==='chat') chat.show(); else chat.hide();
    viewport(); refit(); win?.requestAnimationFrame?.(()=>{ viewport(); refit(); }); // once more after the browser has laid out the band
  }
  function set(v,{user=false}={}){
    if(!VIEWS.includes(v)) return {ok:false,error:'unknown view'};
    if(v===view) return {ok:true,view,changed:false};
    view=v; try{ storage?.setItem(KEY,v); }catch{} apply();
    try{ arbiter?.set?.('view',v); }catch(e){ console.warn('[modes] arbiter',e); }
    bus.emit('view:change',{view:v});
    // little transition flourish; the move ids are optional (choreo answers {ok:false,reason:'unknown'} if missing) and never required
    if(user&&choreo?.play){ try{ choreo.play(v==='chat'?'to_chat':'to_eyes',{src:'app',silent:!!env?.muted?.()}); }catch(e){ console.warn('[modes] move',e); } }
    return {ok:true,view:v,changed:true};
  }
  apply(); try{ arbiter?.set?.('view',view); }catch{}
  return {get view(){ return view; },set,toggle:()=>set(view==='chat'?'eyes':'chat',{user:true}),chat,el:tog,
    destroy(){ chat.destroy(); tog.remove(); if(face&&r0) face.resize=r0; vv?.removeEventListener('resize',viewport); vv?.removeEventListener('scroll',viewport); win?.removeEventListener?.('resize',viewport); body.classList.remove('view-chat','view-eyes','kb-open'); refit(); }};
}
function safeStorage(win){ try{ return win?.localStorage||globalThis.localStorage||null; }catch{ return null; } }
function read(s){ try{ return s?.getItem(KEY); }catch{ return null; } }
// boot.js loads feature CSS, but load our own too if it has not, so the panel is never shown unstyled (idempotent).
function ensureCss(doc){ if(doc.querySelector('link[href$="css/modes.css"]')) return; const l=doc.createElement('link'); l.rel='stylesheet'; l.href='css/modes.css'; doc.head?.append(l); }
