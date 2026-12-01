// Music tab (☰ sheet): Spotify setup, now playing, transport buttons, devices, and the "Listen with mic" switch for the beat detector.
// Song titles, artists, albums and device names come from Spotify, i.e. strangers: they only ever become text nodes (ext.h does that).
// Buttons go through the tool registry (F.tools.run) so they get the same permission checks, verification and action log as voice commands.
const fmt=ms=>ms==null?'0:00':`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
const httpsOnly=u=>{ try{ return new URL(u).protocol==='https:'?u:null; }catch{ return null; } };
export const MUSIC_NOTE="Spotify audio can't be analysed by a web page, so LOOI can't hear the song directly. Dancing to the beat uses the microphone (it listens to the room).";
export function installMusicTab(F,api){
  const ext=F.ext, {R,TABS,h}=ext, pm=F.pm, now=F.now||(()=>Date.now());
  if(!TABS.some(t=>t[0]==='music')) TABS.push(['music','Music']);
  const toast=m=>{ try{ (ext.toast||F.ui?.toast)?.(m); }catch{} };
  const run=async(name,args)=>{ if(!F.tools) return {ok:false,error:'Unavailable.'}; const r=await F.tools.run(name,args,{source:'user'}); if(r?.ok===false&&!r.denied) toast(r.error); return r; };
  const B=(label,aria,fn,cls='')=>h('button',{class:'music-btn '+cls,'aria-label':aria,title:aria,onclick:fn},label);
  // the now-playing card; rebuilt in place on every music:state while the tab is open
  const card=st=>{
    if(!st||st.empty) return [h('p',{class:'dim'},'Nothing is playing on Spotify right now. Start something by voice, or open Spotify on a device.')];
    const art=httpsOnly(st.art), pct=st.durationMs?Math.max(0,Math.min(100,Math.round((st.progressMs||0)/st.durationMs*100))):0;
    return [h('div',{class:'music-np'},
      art?h('img',{class:'music-art',src:art,alt:st.album?`Cover of ${st.album}`:'Album cover',referrerpolicy:'no-referrer',loading:'lazy'}):h('div',{class:'music-art none','aria-hidden':'true'},'🎵'),
      h('div',{class:'music-meta'},h('div',{class:'music-title'},st.track||'Unknown'),h('div',{class:'music-artist'},[st.artist,st.album].filter(Boolean).join(' · ')),
        h('div',{class:'music-dev dim'},(st.playing?'▶ ':'⏸ ')+(st.device?st.device.name+(st.device.volume!=null?` · ${st.device.volume}%`:''):'')))),
      h('div',{class:'music-prog',role:'progressbar','aria-label':'Track progress','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':String(pct)},h('i',{style:`width:${pct}%`})),
      h('div',{class:'music-time dim'},h('span',{},fmt(st.progressMs)),h('span',{},fmt(st.durationMs)))];
  };
  const setup=()=>{
    const uri=api.redirectUri(), cid=h('input',{placeholder:'Client ID (32 letters and digits)',value:pm.conf('spotify')?.config.clientId||'',autocomplete:'off',spellcheck:'false','aria-label':'Spotify Client ID'});
    cid.onchange=async()=>{ await pm.setConfig('spotify',{clientId:cid.value.trim()}); toast('Saved'); };
    const copy=B('Copy','Copy redirect URI',async()=>{ try{ await navigator.clipboard.writeText(uri); toast('Copied'); }catch{ toast('Copy failed: select the text and copy it'); } },'sm2');
    return [h('h4',{},'Set up Spotify (one time)'),
      h('ol',{class:'music-steps'},
        h('li',{},'On a computer open developer.spotify.com/dashboard, Create app, tick "Web API".'),
        h('li',{},'Add this Redirect URI exactly (no extra slash):',h('div',{class:'music-uri'},h('code',{},uri),copy)),
        h('li',{},'Under User Management add the Spotify account you listen with (Development Mode allows 5 people).'),
        h('li',{},'Copy the app\'s Client ID here, then tap Connect. Spotify asks you to approve; you come back here.')),
      h('label',{class:'fld'},'Client ID',cid),
      h('div',{class:'music-row'},B('Connect Spotify','Connect Spotify',async()=>{ await pm.setConfig('spotify',{clientId:cid.value.trim()}); const r=await pm.connect('spotify'); if(!r.redirecting) toast(r.ok?'Spotify connected':r.error); ext.render?.(); },'wide primary')),
      h('p',{class:'dim'},'No password or secret is stored. The sign-in lasts up to 6 months (Spotify\'s rule), then tap Connect again.')];
  };
  const micToggle=()=>{
    const beat=F.beat, on=!!(beat&&(beat.active??beat.on??beat.running));
    const b=h('button',{class:'music-btn wide'+(on?' on':''),'aria-pressed':String(on),disabled:!beat},on?'🎤 Listening with mic: on':'🎤 Listen with mic');
    b.onclick=async()=>{ try{ const r=on?await beat.stop?.():await beat.start?.(); if(r&&r.ok===false) toast(r.error||'Microphone unavailable'); }catch(e){ toast('Microphone unavailable'); } ext.render?.(); };
    return [b,h('p',{class:'dim'},beat?'Uses the microphone only while switched on. Nothing is recorded or sent anywhere.':'The beat detector isn\'t available in this version yet.')];
  };
  // live bus subscription bound to a node: drops itself once the node has left the page (R.music builds nodes before the sheet mounts
  // them, hence the 3 s grace). Also checked by the poller's watch, so a closed tab unsubscribes even when no event arrives.
  // sheet.close() hides the dialog but keeps its nodes connected, so a node inside a closed <dialog> counts as gone too.
  const live=(node,t0,type,fn)=>{
    const alive=()=>{ if(!node.isConnected) return now()-t0<3000; const d=node.closest?.('dialog'); return !(d&&!d.open); }; let off=null;
    const check=()=>{ const a=alive(); if(!a){ off?.(); off=null; } return a; };
    off=F.bus?.on?.(type,p=>{ if(check()) try{ fn(p); }catch(e){ console.warn('[music tab]',e); } })||null;
    return check;
  };
  R.music=async()=>{
    const st=pm.status('spotify'), out=[], t0=now();
    if(!pm.get('spotify')) return [h('p',{class:'dim'},'Spotify is unavailable.')];
    out.push(h('p',{class:'music-status '+st.state},{connected:'● Spotify connected','needs-signin':'● Spotify: sign in again',error:'● Spotify error',disconnected:'○ Spotify not set up'}[st.state]||st.state,st.detail?` · ${st.detail}`:''));
    if(st.state!=='connected'){ out.push(...setup()); }
    else {
      const box=h('div',{class:'music-card'}), root=h('div',{class:'music'},box);
      const stale=!api.last||now()-(api.last.ts||0)>5000;
      // the card and the Play/Pause button follow music:state live while the tab is open (no full re-render)
      const pp=B('▶','Play',async()=>{ await run('music_control',{action:api.last?.playing?'pause':'resume'}); if(alive()) draw(); },'big');
      const draw=()=>{ box.replaceChildren(...(stale&&!api.last?[h('p',{class:'dim'},'Checking what\'s playing…')]:card(api.last)));
        const on=!!api.last?.playing, l=on?'Pause':'Play'; pp.textContent=on?'⏸':'▶'; pp.setAttribute('aria-label',l); pp.title=l; };
      draw(); // render at once with the cached state; fresh data arrives below
      const alive=live(root,t0,'music:state',draw); api.watch(alive);
      const ctl=a=>()=>run('music_control',{action:a});
      root.append(h('div',{class:'music-ctl'},B('⏮','Previous track',ctl('previous')),pp,B('⏭','Next track',ctl('next')),B('🔉','Volume down',ctl('volume_down')),B('🔊','Volume up',ctl('volume_up'))));
      const list=h('div',{class:'music-devs'});
      const loadDevs=async()=>{ list.replaceChildren(h('p',{class:'dim'},'Looking for devices…')); const d=await api.devices();
        if(!d.ok) return void list.replaceChildren(h('p',{class:'dim'},d.error));
        if(!d.devices.length) return void list.replaceChildren(h('p',{class:'dim'},'No devices. Open Spotify on your phone, computer or speaker first. Google Nest / Cast speakers only show up while something is already casting to them.'));
        list.replaceChildren(...d.devices.map(dv=>h('div',{class:'row music-devrow'},h('div',{class:'main'},h('div',{class:'t'},dv.name),h('div',{class:'m'},`${dv.type}${dv.volume!=null?' · '+dv.volume+'%':''}${dv.restricted?' · cannot be controlled':''}`)),
          h('div',{class:'btns'},dv.active?h('span',{class:'music-here'},'● playing here'):B('Play here','Play on '+dv.name,async()=>{ const r=await run('music_device_select',{device:dv.id,play:true}); if(r?.ok) toast(r.summary); loadDevs(); },'sm2'+(dv.restricted?' off':'')))))); };
      root.append(h('h4',{},'Devices'),list,h('div',{class:'music-row'},B('↻ Refresh devices','Refresh devices',loadDevs,'wide')));
      out.push(root);
      // load in the background so a slow network never leaves the tab blank (each call has its own 10 s timeout)
      if(stale) Promise.resolve().then(()=>api.player()).then(r=>{ if(alive()&&r&&!r.ok&&!api.last) box.replaceChildren(h('p',{class:'dim'},r.error||'Couldn\'t reach Spotify.')); else if(alive()) draw(); },()=>{});
      Promise.resolve().then(loadDevs).catch(()=>{});
    }
    const mic=h('div',{class:'music-mic'},...micToggle());
    live(mic,t0,'beat:state',()=>mic.replaceChildren(...micToggle())); // the mic can be switched by voice or the face chip too
    out.push(h('h4',{},'Dance to the music'),mic,h('p',{class:'dim music-note'},MUSIC_NOTE));
    if(st.state!=='disconnected'||pm.conf('spotify')?.enabled) out.push(h('div',{class:'music-row'},B('Disconnect Spotify','Disconnect Spotify',async()=>{
      if(!await (ext.confirm||F.ui?.confirm)?.('Disconnect Spotify and erase its sign-in from this phone?')) return; await pm.disconnect('spotify'); toast(api.revokeHelp); ext.render?.(); },'wide')),h('p',{class:'dim'},api.revokeHelp));
    return out;
  };
  return {render:()=>R.music()};
}
