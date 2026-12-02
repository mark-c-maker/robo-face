// Services tab (inside the ☰ sheet) + the little activity chip on the face screen. All text goes through textContent (device names, subjects, plugin text are untrusted).
export function activityChip(bus,doc=document,timers={set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t)}){
  const el=doc.createElement('div'); el.id='activity'; el.setAttribute('role','status'); el.setAttribute('aria-live','polite'); doc.body.append(el); let t;
  bus.on('plugin:activity',e=>{ if(e.tool==='connect'||e.tool==='disconnect') return; el.textContent=e.text; el.className='show '+(e.phase==='start'?'busy':e.ok===false?'bad':'good'); timers.clear(t); if(e.phase!=='start') t=timers.set(()=>{ el.className=''; },3800); });
  return el;
}
export function installServices({pm,ext,toast,reg,choreo,open}){
  const {R,TABS,render,h,row,btn,input}=ext; if(!TABS.some(t=>t[0]==='services')) TABS.splice(Math.min(4,TABS.length),0,['services','Services']);
  // Redesigned (v5.2). Rules that fix the old tab's bugs:
  //  - nothing redraws the whole tab; an action redraws only its own card (no lost taps, no jumping scroll)
  //  - every button shows it is working (spinner) and every result is printed ON the card and stays there (toasts were hidden behind the menu)
  //  - every service has one On/Off switch in its header; ON connects/signs in, OFF pauses and keeps settings
  const ACCOUNTS=['google','homeassistant','spotify','printer','weather'], TABFOR={homeassistant:['home','Home tab'],spotify:['music','Music tab'],printer:['printer','Printer tab'],sports:['sports','Sports tab'],games:['games','Games tab'],beat:['music','Music tab']};
  const S=R._svc||(R._svc={res:new Map()}), cards=new Map();
  const PILL={connected:['Connected','ok'],'needs-signin':['Sign-in needed','warn'],error:['Problem','bad'],disconnected:['Not set up','off']};
  const pill=pl=>{ const c=pm.conf(pl.id), st=pm.status(pl.id); if(!c.enabled) return h('span',{class:'sv-pill off'},'Off'); const [t,k]=PILL[st.state]||[st.state,'off']; return h('span',{class:'sv-pill '+k},t); };
  const say=(id,ok,text)=>{ S.res.set(id,{ok,text,ts:Date.now()}); };
  // a button that shows it is busy and can't be double-tapped; fn may return {ok,text} to print on the card
  const act=(label,fn,{cls='',title}={})=>{ const b=h('button',{class:'sv-btn '+cls,type:'button',title,'aria-label':title||label},label);
    b.onclick=async()=>{ if(b.classList.contains('busy')) return; b.classList.add('busy'); b.disabled=true; b.setAttribute('aria-busy','true');
      try{ await fn(b); }catch(e){ console.warn('[services]',e); } finally{ b.classList.remove('busy'); b.disabled=false; b.removeAttribute('aria-busy'); } }; return b; };
  const sw=(on,label,onchange)=>{ const i=h('input',{type:'checkbox',role:'switch',checked:!!on,'aria-label':label}); i.onchange=async()=>{ i.disabled=true; try{ await onchange(i.checked,i); }finally{ i.disabled=false; } };
    return h('label',{class:'sv-sw'},i,h('span',{class:'sv-knob','aria-hidden':'true'})); };
  const refresh=async id=>{ const old=cards.get(id), pl=pm.get(id); if(!old||!pl) return; const n=await (ACCOUNTS.includes(id)?card(pl):mini(pl)); if(old.isConnected) old.replaceWith(n); cards.set(id,n); };
  const turnOn=async pl=>{ say(pl.id,null,pl.id==='google'?'Opening Google sign-in…':'Turning on…'); await refresh(pl.id);
    const r=pl.connect?await pm.connect(pl.id):await pm.setEnabled(pl.id,true);
    if(r.redirecting) say(pl.id,null,'Opening the sign-in page…');
    else if(!r.ok) say(pl.id,r.cancelled?null:false,r.error||`${pl.name} could not be turned on.`);
    else say(pl.id,r.warn?'warn':true,r.warn?`Signed in, but: ${r.warn}`:(r.detail||'On')); await refresh(pl.id); };
  // ---------- account card ----------
  const field=(pl,f)=>{
    const cur=f.secret?'':(pm.conf(pl.id).config[f.key]??''), mark=h('span',{class:'sv-saved','aria-live':'polite'});
    const el=f.type==='select'?h('select',{},(f.options||[]).map(o=>h('option',{value:o,selected:o===(cur||f.options[0])},o))):input(f.secret?(pm.secrets.has(pl.id+'.'+f.key)?'••••••• saved on this device':'paste here'):(f.placeholder||''),{type:f.type==='password'?'password':'text',value:cur,autocomplete:'off',spellcheck:'false',inputmode:f.type==='url'?'url':undefined});
    let last=String(cur); // saved in place when the field loses focus (no redraw: that used to swallow the next tap)
    el.onchange=async()=>{ const v=el.value.trim();
      if(f.secret){ if(!v) return; pm.secrets.set(pl.id+'.'+f.key,v); el.value=''; el.placeholder='••••••• saved on this device'; }
      else{ if(v===last) return; last=v; await pm.setConfig(pl.id,{[f.key]:v}); if(pl.id==='google'&&v) pl.api?.auth?.preload?.().catch(()=>{}); }
      mark.textContent='✓ saved'; };
    return h('label',{class:'fld sv-fld'},h('span',{},f.label,' ',mark),el,f.help?h('small',{class:'dim'},f.help):null);
  };
  const extras=async pl=>{
    const out=[], st=pm.status(pl.id).state, on=pm.conf(pl.id).enabled;
    if(pl.id==='google'&&on&&st==='connected'){ const box=h('div',{class:'sv-box'}); out.push(h('div',{class:'sv-acts'},act('📬 Peek at unread mail',async()=>{ const x=await pl.api.helpers.search('is:unread in:inbox',6); box.replaceChildren(...(x.ok?(x.items.length?x.items.map(m=>row(m.subject||'(no subject)',`${m.from} · ${m.date}`)):[h('p',{class:'dim'},'No unread mail. 🎉')]):[h('p',{class:'sv-res bad'},'✗ '+x.error)])); })),box); }
    if(pl.id==='weather'){ out.push(h('div',{class:'sv-acts'},
      act('Test now',async()=>{ const x=await pl.api.get({days:1}); say(pl.id,x.ok,x.ok?x.summary:x.error); await refresh(pl.id); }),
      act('📍 Use my location',()=>new Promise(res=>{ if(!navigator.geolocation){ say(pl.id,false,'This browser cannot share its location.'); return refresh(pl.id).then(res); }
        navigator.geolocation.getCurrentPosition(async p=>{ await pm.setConfig('weather',{lat:p.coords.latitude,lon:p.coords.longitude,label:'My location'}); if(!pm.conf('weather').enabled) await pm.setEnabled('weather',true); say(pl.id,true,'Location saved. Weather is on.'); await refresh(pl.id); res(); },
          async()=>{ say(pl.id,false,'Location permission was denied. Type a city instead.'); await refresh(pl.id); res(); },{timeout:15000}); })))); }
    if(pl.id==='homeassistant'&&on&&st==='connected'&&pl.api?.devices){ const r=await pl.api.devices(); if(!r.ok) out.push(h('p',{class:'sv-res bad'},'✗ '+r.error)); else{
      const rooms=[...new Set(r.devices.map(d=>d.room).filter(Boolean))], dr=pm.conf(pl.id).config.defaultRoom||'';
      const sel=h('select',{},h('option',{value:''},'(none)'),rooms.map(x=>h('option',{value:x,selected:x===dr},x))), ok=h('span',{class:'sv-saved'}); sel.onchange=async()=>{ await pl.api.setDefaultRoom(sel.value); ok.textContent='✓ saved'; };
      out.push(h('h5',{},`Devices LOOI may control (${r.devices.filter(d=>d.enabled).length} of ${r.devices.length})`),h('label',{class:'fld sv-fld'},h('span',{},'Default room for "turn on the lights" ',ok),sel),
        h('p',{class:'dim'},'Lights are allowed by default. Plugs, scenes and scripts stay off until you switch them on. Locks, doors, alarms and cameras can never be controlled.'),
        ...r.devices.map(d=>h('div',{class:'sv-row'},h('div',{class:'sv-main'},h('div',{},d.name),h('div',{class:'dim'},`${d.domain}${d.room?' · '+d.room:''} · ${d.state}`)),
          sw(d.enabled,'Allow '+d.name,async v=>{ await pl.api.setDevice(d.id,{enabled:v}); })))); } }
    const t=TABFOR[pl.id]; if(t&&open) out.push(h('div',{class:'sv-acts'},h('button',{class:'sv-btn link',type:'button',onclick:()=>open(t[0])},`More in the ${t[1]} →`)));
    return out;
  };
  const card=async pl=>{
    const c=pm.conf(pl.id), st=pm.status(pl.id), res=S.res.get(pl.id), pending=pl.id==='google'&&pl.api?.auth?.pending;
    const head=h('div',{class:'sv-head'},h('span',{class:'sv-icon','aria-hidden':'true'},pl.icon||'🔌'),h('div',{class:'sv-title'},h('b',{},pl.name),pill(pl)),
      sw(c.enabled,`${pl.name}: on or off`,async v=>{ if(v) await turnOn(pl); else{ await pm.setEnabled(pl.id,false); say(pl.id,null,'Off. Your settings and sign-in are kept.'); await refresh(pl.id); } }));
    const body=[h('p',{class:'dim sv-desc'},pl.description)];
    if(pending) body.push(h('div',{class:'sv-wait',role:'status'},h('span',{},'⏳ Waiting for Google… finish choosing your account in the Google window, then come back here.'),act('Cancel',async()=>{ pl.api.auth.pending?.cancel(); },{cls:'sm'})));
    if(res&&res.text&&!pending) body.push(h('div',{class:'sv-res '+(res.ok===true?'ok':res.ok===false?'bad':res.ok==='warn'?'warn':''),role:'status'},(res.ok===true?'✓ ':res.ok===false?'✗ ':res.ok==='warn'?'⚠ ':'')+res.text));
    else if(c.enabled&&st.detail&&st.state!=='connected') body.push(h('div',{class:'sv-res warn'},'⚠ '+st.detail));
    if(c.enabled&&st.state==='needs-signin') body.push(h('div',{class:'sv-acts'},act(pl.id==='google'?'Sign in to Google again':'Sign in again',()=>turnOn(pl),{cls:'primary'})));
    if((pl.fields||[]).length) body.push(h('div',{class:'sv-sec'},h('h5',{},'Setup'),...pl.fields.map(f=>field(pl,f))));
    const perms=pl.permissions||[];
    if(perms.length) body.push(h('div',{class:'sv-sec'},h('h5',{},'What LOOI may do'),...perms.map(p=>h('div',{class:'sv-row'},h('div',{class:'sv-main'},h('div',{},p.label),h('span',{class:'risk '+p.risk},{read:'reads',write:'changes things',sensitive:'sensitive'}[p.risk]||p.risk)),
      sw(c.perms[p.id],p.label,async v=>{ await pm.setPerm(pl.id,p.id,v);
        if(v&&pl.id==='google'&&pm.conf(pl.id).enabled){ await turnOn(pl); } // ask Google for the new permission right away (inside this tap)
        else{ say(pl.id,null,`${v?'Allowed':'Not allowed'}: ${p.label}`); await refresh(pl.id); } })))));
    body.push(...await extras(pl));
    if(c.enabled&&pl.status&&(pl.fields||[]).some(f=>f.secret)||pl.id==='google'&&c.enabled) body.push(h('div',{class:'sv-acts sv-danger'},act('Disconnect & erase sign-in from this phone',async()=>{ if(await ext.confirm(`Disconnect ${pl.name} and erase its saved sign-in from this phone?`)){ await pm.disconnect(pl.id); say(pl.id,null,'Disconnected. Saved sign-in erased from this phone.'); await refresh(pl.id); } },{cls:'danger sm'})));
    const el=h('section',{class:'sv-card'+(c.enabled?' is-on':''),'data-id':pl.id},head,...body); cards.set(pl.id,el); return el;
  };
  // ---------- built-in feature row ----------
  const mini=async pl=>{ const c=pm.conf(pl.id), res=S.res.get(pl.id), t=TABFOR[pl.id];
    const el=h('div',{class:'sv-mini'+(c.enabled?' is-on':''),'data-id':pl.id},h('span',{class:'sv-icon','aria-hidden':'true'},pl.icon||'✨'),
      h('div',{class:'sv-main'},h('b',{},pl.name),h('div',{class:'dim'},pl.description),res&&res.text?h('div',{class:'sv-res '+(res.ok===false?'bad':'')},res.text):null,t&&open?h('button',{class:'sv-btn link',type:'button',onclick:()=>open(t[0])},`Open ${t[1]} →`):null),
      sw(c.enabled,`${pl.name}: on or off`,async v=>{ const r=v?(pl.connect?await pm.connect(pl.id):await pm.setEnabled(pl.id,true)):await pm.setEnabled(pl.id,false); say(pl.id,r.ok?null:false,r.ok?(v?'On':'Off'):r.error); await refresh(pl.id); }));
    cards.set(pl.id,el); return el; };
  // Google's sign-in window opening/closing redraws just the Google card (shows/hides "Waiting for Google… Cancel")
  const ga=pm.get('google')?.api?.auth; if(ga) ga.onPending=()=>{ refresh('google').catch(()=>{}); };
  R.services=async()=>{
    cards.clear(); const list=pm.list(), acc=list.filter(p=>ACCOUNTS.includes(p.id)).sort((a,b)=>ACCOUNTS.indexOf(a.id)-ACCOUNTS.indexOf(b.id)), feat=list.filter(p=>!ACCOUNTS.includes(p.id));
    const on=acc.filter(p=>pm.conf(p.id).enabled&&pm.status(p.id).state==='connected').length, acts=pm.acts.slice(-10).reverse();
    const out=[h('p',{class:'dim'},`${on} of ${acc.length} accounts connected. LOOI only uses what is switched on. Every action is in the Log tab, and sensitive ones ask you first.`),h('h4',{},'Accounts & devices')];
    for(const pl of acc) out.push(await card(pl));
    out.push(h('h4',{},'Built-in features'),h('div',{class:'sv-minis'},...await Promise.all(feat.map(mini))));
    out.push(h('h4',{},'Recent activity'),acts.length?h('div',{},...acts.map(a=>row(a.text,new Date(a.ts).toLocaleTimeString()))):h('p',{class:'dim'},'Nothing yet.'));
    return out;
  };
  if(reg&&choreo) installMoves({R,reg,choreo,render,close:ext.close||(()=>{}),h,btn,input});
  return {refresh};
}
// Animation browser: replaces the v4 Moves list at runtime (v4's sheet.js is not edited). Same tap-to-play, plus search, categories and what each move does / what triggers it / how it behaves.
export function installMoves({R,reg,choreo,render,close,h,btn,input}){
  const name=m=>m.id.replace(/^(obj|gest|scene|prop)\./,'');
  R.moves=async()=>{
    const all=reg.all(), st=reg.stats(), S=R._mv||(R._mv={q:'',cat:'all',sel:null}), cats=['all',...new Set(all.map(m=>m.cat))];
    const detail=h('div',{class:'mvdetail'}), box=h('div',{class:'chips'}), q=input('Search moves…',{value:S.q});
    const show=m=>detail.replaceChildren(h('b',{},name(m)),h('p',{class:'dim'},m.desc||(m.legacy?`Emoji reaction ${m.legacy[1]} (${m.legacy[2]}).`:'')),
      h('p',{class:'dim'},`priority ${m.pri} · ${m.dur}s · cooldown ${Math.round(m.cd/1000)}s · ${m.interruptible?'can be interrupted':'cannot be interrupted'} · ${m.whileTalking?'may play while talking':'waits for silence'}${m.groups?.length?' · group '+m.groups.join('/'):''}${m.excl?.length?' · blocked during '+m.excl.join('/'):''}${m.needs&&m.needs!=='any'?' · only when '+m.needs:''}`),
      h('p',{class:'dim'},'Trigger: '+(m.trigger||(m.legacy?(m.tag?'AI prop tag, or camera sees it':'camera sees the object / gesture'):'—'))),btn('▶ Play',()=>{ close(); setTimeout(()=>choreo.play(m.id,{force:true}),250); }));
    const list=()=>{ const w=S.q.toLowerCase().trim(); box.replaceChildren(...all.filter(m=>(S.cat==='all'||m.cat===S.cat)&&(!w||(m.id+' '+(m.desc||'')).toLowerCase().includes(w))).map(m=>h('button',{class:'chip'+(S.sel===m.id?' on':''),onclick:()=>{ S.sel=m.id; show(m); list(); }},name(m)))); };
    q.oninput=()=>{ S.q=q.value; list(); }; list(); const sel=S.sel&&reg.get(S.sel); if(sel) show(sel);
    return [h('p',{class:'dim'},`${st.moves} choreographed moves + ${st.legacy} prop reactions = ${st.total}. Tap one for details, then Play.`),q,h('div',{class:'chips'},cats.map(c=>h('button',{class:'chip'+(S.cat===c?' on':''),onclick:()=>{ S.cat=c; render(); }},c))),box,detail];
  };
}
