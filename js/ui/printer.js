// Printer tab (☰ sheet): live camera view, watch-area editor, monitor buttons, status cards, alerts with frame thumbnails, events, settings
// and plain-language notes on why a web page can or can't see a LAN camera. File names, printer messages and URLs are untrusted: only text nodes.
// Pause / resume / cancel buttons go through the tool registry (F.tools.run) so permission + tap-only confirmation + action log always apply.
const JPEG=/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const SEV=['info','warning','critical'];
const tm=ts=>new Date(ts).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const dur=s=>{ if(s==null) return '—'; s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60); return h?`${h} h ${m} min`:m?`${m} min`:`${s} s`; };
const temp=t=>t?`${Math.round(t.temp)}°${t.target?` / ${Math.round(t.target)}°`:''}`:'—';
export const NOTES=origin=>[
  ['Local network only',"LOOI is an HTTPS web page; cameras and printers at home are usually plain HTTP. Chrome allows that only for local addresses (an IP like 192.168.1.50 or a name ending in .local), and only after you allow access to devices on your local network. Tap Test connection so Chrome can ask."],
  ['Why "view-only"?',`To check pictures automatically LOOI must read the pixels, and the camera has to allow that (a CORS header). Most cameras don't, so LOOI can show the picture but not check it. Fixes: crowsnest/ustreamer: add --allow-origin=${origin}; or run tools/printer-bridge.py on a computer on your Wi-Fi and use its address here; or serve LOOI from your own network.`],
  ['Klipper / Moonraker',`In moonraker.conf under [authorization] add cors_domains: ${origin} (exactly, no wildcards). Prefer an API key over trusting the whole Wi-Fi in trusted_clients. The key stays on this phone and is sent only to your printer.`],
  ['Away from home',"Use a private, encrypted tunnel such as Tailscale. Never port-forward the camera or printer to the internet: they usually have no password protection."],
  ['When it watches',"Only while LOOI is open on screen. When the screen turns off or you switch apps, Chrome pauses the page, so checks stop until you come back."],
  ['How good is it?',"Simple picture comparisons (movement, sudden changes, messy texture, haze, darkness). They can miss real problems and sometimes worry for nothing. LOOI never pauses or cancels a print on its own."],
];
export function installPrinterTab(F,api,{timers={set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)}}={}){
  const ext=F.ext, {R,TABS,h}=ext, now=F.now||(()=>Date.now());
  if(!TABS.some(t=>t[0]==='printer')) TABS.push(['printer','Printer']);
  const toast=m=>{ try{ (ext.toast||F.ui?.toast)?.(m); }catch{} };
  const render=()=>{ try{ ext.render?.(); }catch{} };
  const B=(label,fn,cls='',aria)=>h('button',{type:'button',class:'pr-btn '+cls,'aria-label':aria||label,onclick:fn},label);
  const U={edit:false,roi:null,drag:null};
  let live=null;
  const subs=[]; const unsub=()=>{ for(const f of subs.splice(0)) try{ f(); }catch{} };   // bus listeners of the current render
  const stopLive=()=>{ if(live){ timers.clear(live.t); try{ live.end?.(); }catch{} live=null; } };
  // review fix: sheet.close() only hides the <dialog>; the tab's nodes stay connected. A node inside a closed dialog counts as gone.
  const shown=n=>{ if(!n.isConnected) return false; const d=n.closest?.('dialog'); return !d||d.open; };
  const tool=async(name,args={})=>{ if(!F.tools) return {ok:false,error:'Unavailable.'}; const r=await F.tools.run(name,args,{source:'user'}); if(r?.ok===false&&!r.denied) toast(r.error); return r; };
  const cards=()=>{
    const st=api.state, c=api.cfg(), mr=st.moonraker, out=[];
    const camTxt={ok:'● Camera OK: automatic checks possible','view-only':'◐ Camera view-only','disconnected':'● Camera not reachable',unset:c.camUrl?'○ Camera not tested yet':'○ No camera set'}[st.camera]||st.camera;
    out.push(h('div',{class:'pr-card'},h('div',{class:'pr-k '+(st.camera==='ok'?'good':st.camera==='unset'?'':'bad')},camTxt),st.detail?h('div',{class:'pr-m'},st.detail):null,
      st.last?h('div',{class:'pr-m'},`Last check ${tm(st.last.ts)}${st.last.dark?' · picture dark':st.last.frozen?' · picture unchanged':st.last.motion>.008?' · movement seen':' · no movement'}`):null));
    out.push(h('div',{class:'pr-card'},h('div',{class:'pr-k '+(st.monitoring==='running'?'good':'')},{running:'● Watching',paused:'⏸ Paused',stopped:'○ Not watching'}[st.monitoring]),
      h('div',{class:'pr-m'},st.monitoring==='running'?`One picture every ${c.interval} s. Pauses while the screen is off.`:'Tap Start to watch the printer.')));
    if(mr){ if(mr.error) out.push(h('div',{class:'pr-card'},h('div',{class:'pr-k bad'},'● Klipper not reachable'),h('div',{class:'pr-m'},mr.error)));
      else { const pct=mr.progress==null?null:Math.round(mr.progress*100);
        out.push(h('div',{class:'pr-card wide'},h('div',{class:'pr-k '+(mr.state==='error'?'bad':mr.state==='printing'?'good':'')},`Klipper: ${mr.state||'unknown'}`),mr.filename?h('div',{class:'pr-file'},mr.filename):null,
          pct!=null?h('div',{class:'pr-prog',role:'progressbar','aria-label':'Print progress','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':String(pct)},h('i',{style:`width:${pct}%`})):null,
          h('div',{class:'pr-grid'},h('span',{},`Progress ${pct==null?'—':pct+'%'}`),h('span',{},`Left ${dur(mr.eta)}`),h('span',{},`Nozzle ${temp(mr.nozzle)}`),h('span',{},`Bed ${temp(mr.bed)}`),h('span',{},`Elapsed ${dur(mr.elapsed)}`)),
          mr.message?h('div',{class:'pr-m'},mr.message):null,
          mr.state==='printing'||mr.state==='paused'?h('div',{class:'pr-row'},
            mr.state==='printing'?B('⏸ Pause print',async()=>{ await tool('printer_pause'); render(); }):B('▶ Resume print',async()=>{ await tool('printer_resume'); render(); }),
            B('✖ Cancel print',async()=>{ await tool('printer_cancel'); render(); },'danger')):null)); } }
    return out;
  };
  const alertList=async()=>{
    const list=await api.alerts(); if(!list.length) return [h('p',{class:'dim'},'No alerts.')];
    return list.map(a=>{ const sev=SEV.includes(a.severity)?a.severity:'info';
      return h('div',{class:`pr-alert sev-${sev}${a.ack?' ack':''}`},a.frame&&JPEG.test(a.frame)?h('img',{class:'pr-thumb',src:a.frame,alt:'Camera picture at the time of the alert'}):null,
        h('div',{class:'pr-amain'},h('div',{class:'pr-amsg'},String(a.message||'')),
          h('div',{class:'pr-m'},`${tm(a.ts)} · ${sev} · confidence ${Math.round((+a.confidence||0)*100)}%${a.count>1?` · seen ${a.count}×`:''}${a.ack?' · acknowledged':''}`),
          h('div',{class:'pr-row'},a.ack?null:B('Acknowledge',async()=>{ await api.ack(a.id); render(); },'sm'),B('Dismiss',async()=>{ await api.dismiss(a.id); render(); },'sm')))); });
  };
  const viewer=root=>{
    const c=api.cfg(), wrap=h('div',{class:'pr-view'+(U.edit?' edit':'')}), img=h('img',{class:'pr-img',alt:'Printer camera',referrerpolicy:'no-referrer'}), box=h('div',{class:'pr-roi'}), cap=h('div',{class:'pr-m'});
    const drawBox=()=>{ const r=U.roi||c.roi, full=r.x<=0&&r.y<=0&&r.w>=1&&r.h>=1; box.hidden=full&&!U.edit; box.style.cssText=`left:${r.x*100}%;top:${r.y*100}%;width:${r.w*100}%;height:${r.h*100}%`; };
    wrap.append(img,box); drawBox();
    if(!c.camUrl){ wrap.classList.add('empty'); img.remove(); wrap.prepend(h('div',{class:'pr-ph'},'No camera yet: add its address under Settings.')); return [wrap]; }
    img.onerror=()=>{ cap.textContent="The picture didn't load here. See the notes below (local network permission, HTTPS)."; };
    img.onload=()=>{ cap.textContent=''; };
    const pt=e=>{ const r=wrap.getBoundingClientRect(); return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/(r.width||1))),y:Math.max(0,Math.min(1,(e.clientY-r.top)/(r.height||1)))}; };
    wrap.onpointerdown=e=>{ if(!U.edit) return; U.drag=pt(e); try{ wrap.setPointerCapture?.(e.pointerId); }catch{} e.preventDefault?.(); };
    wrap.onpointermove=e=>{ if(!U.edit||!U.drag) return; const p=pt(e), a=U.drag; U.roi={x:Math.min(a.x,p.x),y:Math.min(a.y,p.y),w:Math.abs(p.x-a.x),h:Math.abs(p.y-a.y)}; drawBox(); };
    wrap.onpointerup=()=>{ U.drag=null; };
    // refresh at the monitoring interval, never faster; MJPEG streams update by themselves
    // review fix: an MJPEG <img> keeps downloading until its src is removed, so streams are also re-checked at the interval and cut
    // when the tab closes / re-renders (stopLive -> end) or the page is hidden; previously they kept streaming after the tab was gone
    // (closing the sheet with ✕ / Esc only hides the dialog, so shown() also treats a closed dialog as gone)
    const t0=now(), stream=api.isStream(c.camUrl,c.camType); let seen=false, first=true;
    const end=()=>{ if(stream&&img.hasAttribute('src')) img.removeAttribute('src'); };
    const refresh=()=>{ if(shown(root)) seen=true; if((seen&&!shown(root))||(!seen&&now()-t0>5000)){ end(); stopLive(); return; }
      if(first||!globalThis.document?.hidden){ const s=api.viewSrc(); if(s&&img.getAttribute('src')!==s) img.src=s; } else end(); first=false;
      live.t=timers.set(refresh,c.interval*1000); };
    live={t:null,end}; refresh();
    const editBtns=U.edit?[B('Save area',async()=>{ if(U.roi&&(U.roi.w<.1||U.roi.h<.1)) return toast('Draw a bigger box.'); const r=await api.setCfg({roi:U.roi||c.roi}); toast(r.ok?'Watch area saved':r.error); U.edit=false; U.roi=null; render(); },'primary'),
      B('Whole picture',()=>{ U.roi={x:0,y:0,w:1,h:1}; drawBox(); }),B('Cancel',()=>{ U.edit=false; U.roi=null; render(); })]
      :[B('✎ Watch area',()=>{ U.edit=true; render(); },'','Edit the watch area')];
    return [wrap,cap,U.edit?h('p',{class:'pr-m'},'Drag a box around the print bed. LOOI only looks inside it.'):null,h('div',{class:'pr-row'},...editBtns)];
  };
  const settings=()=>{
    const c=api.cfg(), I=(ph,v,a={})=>h('input',{placeholder:ph,value:v??'',autocomplete:'off',spellcheck:'false',...a});
    const cu=I('http://192.168.1.50/webcam/?action=snapshot',c.camUrl,{'aria-label':'Camera URL',inputmode:'url'}), ct=h('select',{'aria-label':'Camera type'},['auto','snapshot','mjpeg'].map(o=>h('option',{value:o,selected:o===c.camType},o==='auto'?'detect':o==='mjpeg'?'MJPEG stream':'snapshot (JPEG)')));
    const mu=I('http://192.168.1.40',c.mrUrl,{'aria-label':'Moonraker URL',inputmode:'url'}), mk=I(api.hasKey()?'••••••• saved on this phone':'API key (optional)','',{type:'password','aria-label':'Moonraker API key'});
    const iv=I('20',String(c.interval),{type:'number',min:'5',max:'3600',step:'1','aria-label':'Seconds between checks'});
    const se=h('select',{'aria-label':'Sensitivity'},['low','normal','high'].map(o=>h('option',{value:o,selected:o===c.sensitivity},o)));
    const ai=h('input',{type:'checkbox',checked:c.ai,'aria-label':'Allow an external AI look'}), vm=I('qwen/qwen3.8-27b',c.visionModel,{'aria-label':'Groq vision model id'});
    const found=h('div',{class:'pr-found'});
    const save=async()=>{ const r=await api.setCfg({camUrl:cu.value,camType:ct.value,mrUrl:mu.value,interval:iv.value,sensitivity:se.value,ai:ai.checked,visionModel:vm.value});
      if(!r.ok) return toast(r.error); if(mk.value.trim()){ const k=api.setKey(mk.value); if(!k.ok) return toast(k.error); }
      toast(r.keyCleared&&!mk.value.trim()?`Saved. ${r.note} Then tap Test connection.`:'Saved. Tap Test connection.'); render(); };
    const find=async()=>{ if(mu.value.trim()!==c.mrUrl){ const r=await api.setCfg({mrUrl:mu.value}); if(!r.ok) return toast(r.error); if(r.keyCleared) toast(r.note); }
      found.replaceChildren(h('p',{class:'pr-m'},'Asking Moonraker…')); const r=await api.findCams();
      if(!r.ok) return void found.replaceChildren(h('p',{class:'pr-m'},r.error));
      if(!r.webcams.length) return void found.replaceChildren(h('p',{class:'pr-m'},'Moonraker has no cameras configured.'));
      found.replaceChildren(...r.webcams.map(w=>h('div',{class:'pr-row'},h('span',{class:'pr-cam'},w.name),w.snapshot?B('Use snapshot',()=>{ cu.value=w.snapshot; ct.value='snapshot'; },'sm'):null,w.stream?B('Use stream',()=>{ cu.value=w.stream; ct.value='mjpeg'; },'sm'):null))); };
    return h('details',{class:'pr-set',open:!c.camUrl&&!c.mrUrl},h('summary',{},'Settings'),
      h('label',{class:'fld'},'Camera address',cu),h('label',{class:'fld'},'Camera type',ct),
      h('label',{class:'fld'},'Klipper / Moonraker address (optional)',mu),h('div',{class:'pr-row'},B('Find cameras from Moonraker',find,'sm')),found,
      h('label',{class:'fld'},'Moonraker API key (optional, stays on this phone)',mk),h('p',{class:'pr-m'},'The key is sent only to the Moonraker address above. Changing that address to a different host erases the saved key.'),api.hasKey()?h('div',{class:'pr-row'},B('Forget API key',()=>{ api.clearKey(); toast('API key erased from this phone'); render(); },'sm')):null,
      h('label',{class:'fld'},'Seconds between checks (5 or more)',iv),h('label',{class:'fld'},'Sensitivity',se),
      h('label',{class:'pr-chk'},ai,' Allow an external AI look'),h('p',{class:'pr-m'},'Off by default. When on, and only when you ask ("ask the AI to look at my print"), ONE picture is sent to Groq. The answer is an AI opinion and can be wrong.'),
      h('label',{class:'fld'},'Groq vision model',vm),h('div',{class:'pr-row'},B('Save settings',save,'primary wide')));
  };
  R.printer=async()=>{
    stopLive(); unsub();
    const st=api.state, root=h('div',{class:'pr'}), cardBox=h('div',{class:'pr-cards'},...cards()), alertBox=h('div',{class:'pr-alerts'},...await alertList());
    const run=fn=>async()=>{ const r=await fn(); toast(r.ok?(r.summary||'Done'):r.error); render(); };
    const mon=st.monitoring==='running'?[B('⏸ Pause',run(api.pause)),B('■ Stop',run(api.stop))]:[B('▶ Start',run(api.start),'primary'),st.monitoring==='paused'?B('■ Stop',run(api.stop)):null];
    const ev=api.events();
    root.append(cardBox,...viewer(root),
      h('div',{class:'pr-row'},B('Test connection',run(api.test)),...mon,B('Check now',async()=>{ const r=await tool('printer_check',{}); if(r?.ok) toast(r.summary); render(); })),
      h('h4',{},'Alerts'),alertBox,
      h('h4',{},'Recent events'),ev.length?h('ul',{class:'pr-events'},ev.slice(0,12).map(e=>h('li',{},h('span',{class:'pr-m'},tm(e.ts)+' '),String(e.text)))):h('p',{class:'dim'},'Nothing yet.'),
      settings(),
      h('details',{class:'pr-notes'},h('summary',{},'How the camera connection works'),NOTES(globalThis.location?.origin||'https://<you>.github.io').map(([t,x])=>h('p',{},h('b',{},t+': '),x))));
    // live refresh of cards/alerts while this tab is the one showing
    // review fix: R.printer returns the root BEFORE the sheet attaches it, so an event arriving in between used to see !isConnected and
    // unsubscribe for good (the tab then never refreshed). Now: before the root was ever attached, retry shortly (max 5 s); unsubscribe only
    // once it was attached and is gone again (sheet closed / tab changed) or when the tab renders again.
    const t0=now(); let seen=false, retry=null;
    const upd=async()=>{
      if(shown(root)) seen=true;
      else { if(seen||now()-t0>=5000){ unsub(); return; }
        if(retry==null&&now()-t0<5000) retry=timers.set(()=>{ retry=null; upd().catch(()=>{}); },300); return; }
      cardBox.replaceChildren(...cards()); alertBox.replaceChildren(...await alertList()); };
    if(F.bus?.on){ subs.push(F.bus.on('printer:state',()=>{ upd().catch(()=>{}); }),F.bus.on('printer:alert',()=>{ upd().catch(()=>{}); }),()=>{ if(retry!=null) timers.clear(retry); retry=null; }); }
    return [root];
  };
  return {stopLive,unsub,get subs(){ return subs.length; },get live(){ return live; },U};
}
