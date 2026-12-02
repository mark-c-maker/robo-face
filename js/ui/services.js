// Services tab (inside the ☰ sheet) + the little activity chip on the face screen. All text goes through textContent (device names, subjects, plugin text are untrusted).
const RISK={read:'reads',write:'changes things',sensitive:'sensitive'};
export function activityChip(bus,doc=document,timers={set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t)}){
  const el=doc.createElement('div'); el.id='activity'; el.setAttribute('role','status'); el.setAttribute('aria-live','polite'); doc.body.append(el); let t;
  bus.on('plugin:activity',e=>{ if(e.tool==='connect'||e.tool==='disconnect') return; el.textContent=e.text; el.className='show '+(e.phase==='start'?'busy':e.ok===false?'bad':'good'); timers.clear(t); if(e.phase!=='start') t=timers.set(()=>{ el.className=''; },3800); });
  return el;
}
export function installServices({pm,ext,toast,reg,choreo}){
  const {R,TABS,render,h,row,btn,input}=ext; if(!TABS.some(t=>t[0]==='services')) TABS.splice(Math.min(4,TABS.length),0,['services','Services']);
  const badge=pl=>{ const s=pm.status(pl.id); return {connected:'● connected','needs-signin':'● sign in again',error:'● error',disconnected:'○ off'}[s.state]||s.state; };
  const field=(pl,f)=>{
    const cur=f.secret?'':(pm.conf(pl.id).config[f.key]??''), el=f.type==='select'?h('select',{},(f.options||[]).map(o=>h('option',{value:o,selected:o===(cur||f.options[0])},o))):input(f.secret?(pm.secrets.has(pl.id+'.'+f.key)?'••••••• saved on this device':'paste here'):(f.placeholder||''),{type:f.type==='password'?'password':'text',value:cur,autocomplete:'off',spellcheck:'false'});
    // Save in place, WITHOUT redrawing the tab: 'change' fires when the field loses focus, i.e. at the very moment you tap a button (Connect)
    // or start scrolling. A redraw there replaced the button under your finger (tap lost) and threw the page to the top.
    let last=String(cur);
    el.onchange=async()=>{ const v=el.value.trim();
      if(f.secret){ if(!v) return; pm.secrets.set(pl.id+'.'+f.key,v); el.value=''; el.placeholder='••••••• saved on this device'; }
      else{ if(v===last) return; last=v; await pm.setConfig(pl.id,{[f.key]:v}); if(pl.id==='google'&&v) pl.api?.auth?.preload?.().catch(()=>{}); } // load Google's sign-in script now, so the On switch can open the popup straight away
      toast('Saved'); };
    return h('label',{class:'fld'},f.label,el,f.help?h('small',{class:'dim'},f.help):null);
  };
  const panel=async pl=>{
    const out=[];
    if(pl.id==='homeassistant'&&pm.status(pl.id).state==='connected'){
      const r=await pl.api.devices(); if(!r.ok) return [h('p',{class:'dim'},r.error)];
      const rooms=[...new Set(r.devices.map(d=>d.room).filter(Boolean))], dr=pm.conf(pl.id).config.defaultRoom||'';
      const sel=h('select',{},h('option',{value:''},'(none)'),rooms.map(x=>h('option',{value:x,selected:x===dr},x))); sel.onchange=async()=>{ await pl.api.setDefaultRoom(sel.value); toast('Default room saved'); };
      out.push(h('h5',{},'Devices LOOI may control'),h('label',{class:'fld'},'Default room (for "turn on the lights")',sel),h('p',{class:'dim'},'Lights are on by default. Switches, scenes and scripts stay off until you tick them. Locks, doors, alarms and cameras can never be controlled.'));
      for(const d of r.devices){ const cb=h('input',{type:'checkbox',checked:d.enabled,'aria-label':'Allow '+d.name}); cb.onchange=async()=>{ await pl.api.setDevice(d.id,{enabled:cb.checked}); };
        const al=input('aliases, comma separated',{value:(pm.conf(pl.id).config.devices?.[d.id]?.alias)||'',style:'max-width:200px'}); al.onchange=async()=>{ await pl.api.setDevice(d.id,{alias:al.value.trim()}); toast('Saved'); };
        const quick=['light','switch','fan','input_boolean'].includes(d.domain)?[btn('On',async()=>{ const x=await pl.api.quick(d.id,true); toast(x.ok?d.name+' on':x.error); }),btn('Off',async()=>{ const x=await pl.api.quick(d.id,false); toast(x.ok?d.name+' off':x.error); })]:[];
        out.push(h('div',{class:'row'},h('div',{class:'main'},h('div',{class:'t'},cb,' ',d.name),h('div',{class:'m'},`${d.domain}${d.room?' · '+d.room:''} · ${d.state}`),al),h('div',{class:'btns'},...quick))); }
    }
    if(pl.id==='google'&&pm.status(pl.id).state==='connected'){
      const box=h('div',{}); out.push(h('div',{class:'add'},btn('Peek at unread mail',async()=>{ box.replaceChildren(h('p',{class:'dim'},'Checking…')); const x=await pl.api.helpers.search('is:unread in:inbox',6); box.replaceChildren(...(x.ok?(x.items.length?x.items.map(m=>row(m.subject,`${m.from} · ${m.date}`)):[h('p',{class:'dim'},'No unread mail.')]):[h('p',{class:'dim'},x.error)])); })),box); }
    if(pl.id==='weather'){ out.push(h('div',{class:'add'},btn('Test now',async()=>{ const x=await pl.api.get({days:1}); toast(x.ok?x.summary:x.error); }),btn('Use my location',()=>navigator.geolocation?.getCurrentPosition(async p=>{ await pm.setConfig('weather',{lat:p.coords.latitude,lon:p.coords.longitude,label:'My location'}); toast('Location saved'); render(); },()=>toast('Location permission denied')))));}
    return out;
  };
  R.services=async()=>{
    const cards=[]; for(const pl of pm.list()){ const c=pm.conf(pl.id), st=pm.status(pl.id);
      const perms=(pl.permissions||[]).map(p=>{ const cb=h('input',{type:'checkbox',checked:!!c.perms[p.id],'aria-label':p.label}); cb.onchange=async()=>{ const was=pm.status(pl.id).state; await pm.setPerm(pl.id,p.id,cb.checked);
        if(cb.checked&&pl.id==='google'&&was!=='disconnected'){ toast('Asking Google for this permission…'); const r=await pm.connect(pl.id); toast(r.ok?'Allowed: '+p.label:r.error); render(); }
        else toast(cb.checked?'Allowed':'Turned off'); }; return h('label',{class:'perm chk'},cb,' ',p.label,h('span',{class:'risk '+p.risk},RISK[p.risk]||p.risk)); });
      const acts=[]; if(pl.connect||pl.status) acts.push(btn(st.state==='connected'?'Reconnect':st.state==='needs-signin'?'Sign in again':'Connect',async()=>{ const r=await pm.connect(pl.id); toast(r.ok?(r.detail||'Connected'):r.error); render(); }));
      if(c.enabled&&pl.status) acts.push(btn('Disconnect & erase local key',async()=>{ if(await ext.confirm(`Disconnect ${pl.name} and erase its saved credentials from this device?`)){ await pm.disconnect(pl.id); render(); } }));
      // On/Off switch at the top of every card. ON = connect (sign-in popups need this tap) or simply enable; OFF = pause, keeping settings and keys.
      const sw=h('input',{type:'checkbox',role:'switch',checked:!!c.enabled,'aria-label':`${pl.name} on or off`});
      sw.onchange=async()=>{ sw.disabled=true;
        if(sw.checked){ toast(`Turning on ${pl.name}…`); const r=pl.connect?await pm.connect(pl.id):await pm.setEnabled(pl.id,true);
          if(!r.ok){ sw.checked=false; toast(r.error||`${pl.name} could not be turned on`); } else toast(`${pl.name} is on${r.detail?' · '+r.detail:''}`); }
        else{ await pm.setEnabled(pl.id,false); toast(`${pl.name} is off. Your settings are kept.`); }
        sw.disabled=false; render(); };
      const onoff=h('label',{class:'svc-on'},sw,h('span',{class:'svc-knob','aria-hidden':'true'}),h('b',{},c.enabled?'On':'Off'),h('span',{class:'dim'},c.enabled?(st.state==='connected'?'LOOI can use this':st.state==='needs-signin'?'sign-in needed: tap Sign in again below':'turned on, '+(st.detail||'not connected')):'LOOI will not use this'));
      cards.push(h('details',{class:'svc',open:true},h('summary',{},`${pl.icon||'🔌'} ${pl.name} `,h('span',{class:'st '+st.state},badge(pl))),onoff,
        h('p',{class:'dim'},pl.description+(st.detail?` · ${st.detail}`:'')),(pl.fields||[]).map(f=>field(pl,f)),perms.length?h('h5',{},'What LOOI may do'):null,perms,h('div',{class:'add'},...acts),await panel(pl))); }
    const acts=pm.acts.slice(-10).reverse();
    return [h('p',{class:'dim'},'Everything here is optional. LOOI can only do what you switch on, every action is logged (Log tab), and sensitive ones ask first.'),...cards,h('h4',{},'Recent activity'),acts.length?acts.map(a=>row(a.text,new Date(a.ts).toLocaleTimeString())):h('p',{class:'dim'},'Nothing yet.')];
  };
  if(reg&&choreo) installMoves({R,reg,choreo,render,close:ext.close||(()=>{}),h,btn,input});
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
