// Home tab (☰ sheet): smart-home dashboard grouped by room. Every tap goes through api.act → the same tools the AI uses, so it is
// validated, permission-gated, logged (Log tab) and verified by reading the state back. Taps need no extra confirmation, except scripts
// and automations (their tools always ask). Device names, rooms and song titles come from Home Assistant (untrusted): text nodes only, via ext.h.
// Unavailable devices are shown greyed as "unavailable", never hidden and never given a made-up state.
const time=t=>t?new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):'never';
const rgbCss=c=>Array.isArray(c)&&c.length===3&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=255)?`background:rgb(${c.join(',')})`:null; // only our own constants, still validated
export function stateText(d){
  if(d.unavailable) return 'unavailable';
  if(d.domain==='light') return d.state==='on'?(d.pct!=null?`on · ${d.pct}%`:'on'):d.state;
  if(d.domain==='media_player') return [d.state,d.vol!=null?`vol ${d.vol}%`:null,d.muted?'muted':null].filter(Boolean).join(' · ');
  if(d.domain==='scene') return 'scene';
  if(d.domain==='script') return d.state==='on'?'running':'script';
  if(d.domain==='automation') return d.state==='on'?'automation':'automation (off in HA)';
  return d.state;
}
// F.ext: {R,TABS,h,render,toast}. api: the Home Assistant plugin api. o.tips: setup lines ({origin} is filled in).
export function installHomeTab(F,api,o={}){
  const ext=F.ext, {R,TABS,h}=ext; if(!TABS.some(t=>t[0]==='home')) TABS.push(['home','Home']);
  const toast=m=>{ try{ (ext.toast||F.ui?.toast)?.(m); }catch{} };
  const S=R._hm||(R._hm={force:false});
  const B=(label,aria,fn,cls='',extra={})=>h('button',{class:'hm-btn '+cls,'aria-label':aria,title:aria,onclick:fn,...extra},label);
  // one action at a time per card: lock its controls, run, report, then redraw from fresh HA state
  const run=async(card,tool,args)=>{
    if(card.classList.contains('busy')) return null; card.classList.add('busy'); const ctl=[...card.querySelectorAll('button,input')].filter(x=>!x.disabled); ctl.forEach(x=>{ x.disabled=true; });
    let r; try{ r=await api.act(tool,args); }catch(e){ r={ok:false,error:String(e?.message||e)}; }
    if(r?.denied) toast('Cancelled'); else toast(r?.ok?(r.summary||'Done'):(r?.error||"That didn't work"));
    card.classList.remove('busy'); ctl.forEach(x=>{ x.disabled=false; }); // usable even if the redraw below fails
    S.force=true; ext.render?.(); return r;
  };
  const head=d=>h('div',{class:'hm-head'},h('span',{class:'hm-name'},d.name),h('span',{class:'hm-st'+(d.unavailable?' un':'')},stateText(d)));
  const slider=(label,value,min,onset,dis)=>{ const s=h('input',{type:'range',min:String(min),max:'100',step:'1',value:String(value),'aria-label':label,class:'hm-range',disabled:dis||null});
    s.onchange=()=>{ const v=Math.round(Number(s.value)); if(Number.isFinite(v)) onset(v); }; return s; };
  const card=d=>{
    const on=d.state==='on'||d.state==='playing', el=h('div',{class:'hm-dev '+d.domain.replace('_','-')+(d.unavailable?' unavailable':'')+(on?' on':''),'data-id':d.id},head(d));
    if(d.unavailable) return el; // shown, greyed, no controls: HA can't reach it right now
    const row=h('div',{class:'hm-row'}); el.append(row);
    if(d.domain==='light'){
      row.append(B(on?'On':'Off',`Turn ${d.name} ${on?'off':'on'}`,()=>run(el,'lights_control',{target:d.id,action:on?'off':'on'}),'tog'+(on?' on':''),{'aria-pressed':on?'true':'false'}));
      if(d.canDim) row.append(slider('Brightness of '+d.name,d.pct??(on?100:1),1,v=>run(el,'lights_control',{target:d.id,brightness_pct:v})));
      if(d.canColor||d.canKelvin) el.append(h('div',{class:'hm-sw'},(api.swatches||[]).filter(([n])=>n==='warm'?d.canKelvin:d.canColor).map(([n,c])=>
        B('',`Make ${d.name} ${n}`,()=>run(el,'lights_control',{target:d.id,...(n==='warm'?{warmth:'warm'}:{color:n})}),'sw '+(n==='warm'?'warm':''),{style:n==='warm'?null:rgbCss(c)}))));
    }else if(['switch','fan','input_boolean'].includes(d.domain)){
      row.append(B(on?'On':'Off',`Turn ${d.name} ${on?'off':'on'}`,()=>run(el,'device_power',{target:d.id,action:on?'off':'on'}),'tog'+(on?' on':''),{'aria-pressed':on?'true':'false'}));
    }else if(d.domain==='scene') row.append(B('Activate','Activate scene '+d.name,()=>run(el,'home_scene',{name:d.id}),'primary'));
    else if(d.domain==='script') row.append(B('Run…','Run script '+d.name+' (asks first)',()=>run(el,'home_script',{name:d.id})));
    else if(d.domain==='automation') row.append(B('Run…','Run automation '+d.name+' (asks first)',()=>run(el,'automation_trigger',{name:d.id})));
    else if(d.domain==='media_player'){
      const playing=d.state==='playing';
      if(d.title) el.insertBefore(h('div',{class:'hm-now'},d.title,d.artist?h('span',{class:'dim'},' · '+d.artist):null,d.app?h('span',{class:'dim'},' · '+d.app):null),row);
      row.append(B(playing?'❚❚':'▶',playing?'Pause '+d.name:'Resume '+d.name,()=>run(el,'speaker_control',{target:d.id,action:playing?'pause':'play'})),
        B(d.muted?'🔇':'🔈',d.muted?'Unmute '+d.name:'Mute '+d.name,()=>run(el,'speaker_control',{target:d.id,action:d.muted?'unmute':'mute'}),'',{'aria-pressed':d.muted?'true':'false'}),
        slider('Volume of '+d.name,d.vol??0,0,v=>run(el,'speaker_control',{target:d.id,action:'volume',value:v}),d.vol==null));
      if(d.vol==null) el.append(h('div',{class:'dim hm-note'},'Volume not reported (speaker idle or off).'));
    }
    return el;
  };
  const setup=d=>{
    const url=h('input',{type:'url',placeholder:'https://your-home.example.com',value:api.url?.()||'','aria-label':'Home Assistant URL',autocomplete:'off',spellcheck:'false',inputmode:'url'});
    const msg=d.state==='needs-signin'?'Your Home Assistant sign-in expired. Sign in again.':d.state==='error'?`Home Assistant problem: ${d.detail||'unknown'}`:'Home Assistant is not connected yet.';
    return h('div',{class:'hm-setup'},h('p',{class:'hm-msg'},msg),h('label',{class:'fld'},'Home Assistant URL',url),
      h('div',{class:'hm-actions'},B('Sign in with Home Assistant','Sign in with Home Assistant',async()=>{ const r=await api.signIn(url.value.trim()); if(!r?.redirecting) toast(r?.error||'Could not start sign-in'); },'primary'),
        F.ui?.open?B('Services','Open Services (long-lived token, permissions)',()=>F.ui.open('services')):null),
      h('h4',{},'Good to know'),h('ul',{class:'hm-tips'},(o.tips||[]).map(t=>h('li',{},t.replace('{origin}',o.origin||"this page's address")))));
  };
  R.home=async()=>{
    const d=await api.dashboard(S.force); S.force=false;
    if(!d.connected) return [h('div',{class:'hm'},setup(d))];
    const top=h('div',{class:'hm-top'},h('span',{class:'dim',role:'status'},d.ok?`Updated ${time(d.at)}`:'Could not refresh'),B('↻ Refresh','Refresh device states',()=>{ S.force=true; ext.render?.(); },'primary'));
    if(!d.ok) return [h('div',{class:'hm'},top,h('p',{class:'hm-err'},d.error))];
    const rooms=d.rooms.map(r=>h('section',{class:'hm-room'},h('h4',{},r.room||'Other'),r.devices.map(card)));
    return [h('div',{class:'hm'},top,...(rooms.length?rooms:[h('p',{class:'dim'},'No devices are enabled for LOOI yet. Tick them in Services → Home Assistant.')]),
      h('p',{class:'dim hm-note'},`Showing devices you enabled for LOOI${d.hidden?` (${d.hidden} more in Services)`:''}. Taps are logged in the Log tab and checked against Home Assistant.`))];
  };
  return {card,setup};
}
