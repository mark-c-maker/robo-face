// Chat view: the full-screen type-to-chat panel shown under the face band when the main screen is in "chat" mode (js/v5/modes.js).
// It is only a VIEW of state that already exists: the convo log (history + live 'convo:add'), app.js typed() (same Brain, same history,
// same voice mode) and the existing #status line. Nothing here talks to the AI itself.
// Every piece of message text is untrusted (user + model + email/web summaries) → text nodes only, never innerHTML.
const norm=t=>String(t||'').replace(/\[\w+\]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
const BUSY=/thinking|working|talking|loading/i, MAX=200, PENDING_MS=90000;
export function createChatView({doc=document,win=doc.defaultView,bus,convo,typed,statusEl=doc.getElementById('status'),captionEl=doc.getElementById('caption'),speaking=null,timers={set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t)}}){
  const h=(tag,cls,...kids)=>{ const e=doc.createElement(tag); if(cls) e.className=cls; for(const k of kids) if(k!=null) e.append(k.nodeType?k:doc.createTextNode(String(k))); return e; };
  const list=h('div','cv-list'), act=h('div','cv-act'), inp=h('input','cv-text'), send=h('button','cv-send','Send'), empty=h('p','cv-empty','No messages yet. Type below, or tap Start to talk. Replies show up here either way.');
  list.setAttribute('role','log'); list.setAttribute('aria-live','polite'); list.setAttribute('aria-label','Conversation'); act.setAttribute('aria-live','polite');
  Object.assign(inp,{type:'text',placeholder:'Type to LOOI…',autocomplete:'off',maxLength:2000}); inp.setAttribute('enterkeyhint','send'); inp.setAttribute('aria-label','Message to LOOI'); send.type='button';
  const head=h('div','cv-head',act), el=h('section','',head,list,h('div','cv-in',inp,send)); el.id='chatview'; el.hidden=true; el.setAttribute('aria-label','Chat'); // head: modes.js docks the view toggle here
  const seen=new Set(), pend=[], offs=[]; let visible=false, lastSaid='', capT=null, mo=null;

  const nearBottom=()=>list.scrollHeight-list.scrollTop-list.clientHeight<80;
  const toBottom=()=>{ list.scrollTop=list.scrollHeight; };
  const bubble=(cls,who,text,title)=>{ const b=h('div','cv-msg '+cls,h('span','cv-who',who),h('div','cv-body',text)); if(title) b.title=title; return b; };
  const node=e=>e.role==='user'?bubble('user','You',e.text,new Date(e.ts).toLocaleString()):bubble('assistant'+(e.via==='event'?' event':''),e.via==='event'?'LOOI (on its own)':'LOOI',e.text,new Date(e.ts).toLocaleString());
  const trim=()=>{ const ms=list.querySelectorAll('.cv-msg'); for(let i=0;i<ms.length-MAX;i++) ms[i].remove(); };
  const syncEmpty=()=>{ if(list.querySelector('.cv-msg')) empty.remove(); else if(!empty.isConnected) list.append(empty); };
  const shown=e=>e&&e.id!=null&&e.role!=='event'&&e.text; // 'event' rows are internal notes the v4 Chat tab hides too

  // A typed message shows at once as "sending…"; the Brain only writes it to the convo log after the reply, so the real entry
  // replaces the placeholder when it arrives. If it never arrives (no key, network error) it is marked, not silently dropped.
  function addPending(text){
    const b=bubble('user pending','You',text); b.querySelector('.cv-who').append(doc.createTextNode(' · sending…'));
    const p={text,key:norm(text),b,t:timers.set(()=>{ b.classList.add('failed'); b.querySelector('.cv-who').textContent='You · no reply (check the status line)'; },PENDING_MS)};
    pend.push(p); list.append(b); syncEmpty(); toBottom(); return p;
  }
  function add(e){
    if(!shown(e)||seen.has(e.id)) return false; seen.add(e.id);
    const stick=nearBottom()||e.role==='user';
    if(e.role==='user'){ const i=pend.findIndex(p=>p.key===norm(e.text)); if(i>=0){ const [p]=pend.splice(i,1); timers.clear(p.t); p.b.replaceWith(node(e)); trim(); return true; } }
    if(e.role==='assistant'&&norm(e.text)===lastSaid) list.querySelectorAll('.cv-msg.said').forEach(b=>{ if(norm(b.querySelector('.cv-body').textContent)===lastSaid) b.remove(); });
    // keep pending placeholders last: a reply that arrives belongs above a message typed after it was asked
    const firstPend=pend[0]?.b; firstPend?list.insertBefore(node(e),firstPend):list.append(node(e)); trim(); syncEmpty(); if(stick) toBottom(); return true;
  }
  async function load(){
    let es=[]; try{ es=(await convo.all()).filter(shown).slice(-MAX); }catch(err){ console.warn('[chatview] history',err); }
    seen.clear(); list.replaceChildren(); for(const e of es){ seen.add(e.id); list.append(node(e)); } for(const p of pend) list.append(p.b);
    syncEmpty(); toBottom(); return es.length;
  }
  function submit(){
    const v=inp.value.trim(); if(!v) return false;
    inp.value=''; addPending(v);
    try{ typed(v); }catch(err){ console.warn('[chatview] typed',err); setActivity('Could not send: '+(err?.message||err)); }
    return true;
  }
  function setActivity(text,busy=BUSY.test(text||'')){ act.textContent=text||''; act.classList.toggle('busy',!!busy&&!!text); }

  send.onclick=()=>{ submit(); inp.focus(); };
  inp.onkeydown=e=>{ if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey){ e.preventDefault(); submit(); } };
  offs.push(bus.on('convo:add',add));
  offs.push(bus.on('brain:tool',({name}={})=>setActivity('Working on it… ('+String(name||'tool').replace(/_/g,' ')+')',true)));
  // mirror app.js's #status ("Thinking…", errors, "Say Hey LOOI") into the panel: in chat view the top status line is hidden
  const MO=win?.MutationObserver;
  if(MO&&statusEl){ mo=new MO(()=>setActivity(statusEl.textContent)); mo.observe(statusEl,{childList:true,characterData:true,subtree:true}); setActivity(statusEl.textContent); }
  if(MO&&captionEl){ const m2=new MO(()=>said()); m2.observe(captionEl,{childList:true,characterData:true,subtree:true}); offs.push(()=>m2.disconnect()); }
  // Lines LOOI says aloud without the Brain (director/arbiter fixed lines) never reach the convo log. Show them as a light "said" bubble
  // so a chat-mode user sees them too, unless the same text lands in the log a moment later (then it was a normal reply).
  function said(){
    // any caption change cancels a pending "said" bubble: #caption also shows the user's interim speech (app.js voice.cb), which is
    // replaced by "You: …" when the sentence is final. `speaking` (voice.speaking, set synchronously by voice.speak) tells LOOI's lines apart.
    timers.clear(capT); capT=null;
    const t=(captionEl?.textContent||'').trim(), k=norm(t); if(!visible||!t||/^you:/i.test(t)||k===lastSaid) return;
    if(speaking&&!speaking()) return;
    lastSaid=k; capT=timers.set(()=>{ if(!visible) return; const dup=[...list.querySelectorAll('.cv-msg.assistant .cv-body')].slice(-3).some(b=>norm(b.textContent)===k); if(dup) return;
      const stick=nearBottom(); list.append(bubble('assistant said','LOOI said',t)); trim(); syncEmpty(); if(stick) toBottom(); },1500);
  }
  syncEmpty();
  return {el,head,list,input:inp,button:send,activity:act,add,load,submit,setActivity,
    get pending(){ return pend.map(p=>p.text); },
    show(){ visible=true; el.hidden=false; return load(); },
    hide(){ visible=false; el.hidden=true; inp.blur?.(); },
    destroy(){ offs.forEach(f=>f()); mo?.disconnect(); pend.forEach(p=>timers.clear(p.t)); timers.clear(capT); el.remove(); }};
}
