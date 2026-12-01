// Klipper/Moonraker client + URL helpers shared by the printer camera code. Read-only except pause/resume/cancel, which only the
// printer plugin calls, only from a tool the owner approved by tapping. The API key (optional) is sent ONLY to the configured printer.
// Chrome Local Network Access: an https page may fetch http://<private IP or .local> after a permission prompt if the request says
// targetAddressSpace:'local'. A public hostname that happens to resolve to a LAN address is NOT exempt (mixed content stays blocked).
export const STATES=['standby','printing','paused','complete','error','cancelled'];
const priv4=h=>{ const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); if(!m) return false; const [a,b]=[+m[1],+m[2]];
  return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===169&&b===254); }  // not 100.64/10 (Tailscale): Chrome may class it differently, and a wrong declaration aborts the fetch
const loop=h=>h==='localhost'||/^127\./.test(h)||h==='::1';
// 'local' for LAN addresses (private IP literal, .local, IPv6 ULA/link-local), else null
export function addrSpace(url){ try{ const h=new URL(url).hostname.replace(/^\[|\]$/g,'').toLowerCase();
  if(loop(h)) return null; if(/\.local$/.test(h)||priv4(h)||/^f[cd][0-9a-f]{2}:/.test(h)||/^fe80:/.test(h)) return 'local'; return null; }catch{ return null; } }
export const isLoopback=url=>{ try{ return loop(new URL(url).hostname.replace(/^\[|\]$/g,'')); }catch{ return false; } };
export const fetchInit=(url,extra={})=>{ const s=addrSpace(url); return {mode:'cors',cache:'no-store',credentials:'omit',...extra,...(s?{targetAddressSpace:s}:{})}; };
// accepts http(s) only; trims; refuses embedded passwords (they would end up in logs/history, and browsers drop them cross-origin anyway)
export function cleanUrl(s,{base=false}={}){
  const t=String(s||'').trim(); if(!t) return {ok:false,error:'empty'};
  // 'voron.local:7125' is host:port (gets http://), 'javascript:x' is a scheme (refused below)
  let u; try{ u=new URL(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(t)?t:'http://'+t); }catch{ return {ok:false,error:'That is not a valid web address.'}; }
  if(!/^https?:$/.test(u.protocol)) return {ok:false,error:'Only http:// or https:// addresses work here.'};
  if(u.username||u.password) return {ok:false,error:'Please leave the password out of the address. Cameras that need a password usually need tools/printer-bridge.py.'};
  let out=u.href; if(base) out=out.replace(/\/+$/,''); return {ok:true,url:out};
}
// https page + http target that Chrome can't tell is local => blocked as mixed content before it even leaves the phone
export const mixedBlocked=(url,pageProto)=>{ try{ return pageProto==='https:'&&new URL(url).protocol==='http:'&&!addrSpace(url)&&!isLoopback(url); }catch{ return false; } };
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const str=(v,n=120)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').slice(0,n):'';
// Moonraker wraps everything as {result:...}; objects/fields that don't exist are silently missing, so every field is optional.
export function parseStatus(json){
  const s=json?.result?.status; if(!s||typeof s!=='object') return null;
  const ps=s.print_stats||{}, ds=s.display_status||{}, vs=s.virtual_sdcard||{}, ex=s.extruder||{}, bed=s.heater_bed||{};
  const progress=num(ds.progress)??num(vs.progress), elapsed=num(ps.print_duration);
  const eta=progress!=null&&progress>=.01&&elapsed!=null?Math.max(0,Math.round(elapsed/progress-elapsed)):null;
  const t=o=>num(o.temperature)==null?null:{temp:Math.round(o.temperature*10)/10,target:num(o.target)};
  const info=ps.info||{};
  return {state:STATES.includes(ps.state)?ps.state:'unknown',filename:str(ps.filename),message:str(ps.message,200),
    progress:progress==null?null:Math.max(0,Math.min(1,progress)),elapsed,total:num(ps.total_duration),eta,
    nozzle:t(ex),bed:t(bed),layer:num(info.current_layer),layers:num(info.total_layer)};
}
export const fmtDur=s=>{ if(s==null) return '—'; s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60); return h?`${h} h ${m} min`:m?`${m} min`:`${s} s`; };
export function mrError(status,url,pageProto){
  if(status===401||status===403) return "Moonraker refused the request. Add an API key (Moonraker → Machine → API key) or add this phone to trusted_clients in moonraker.conf.";
  if(status===404) return "That address answered, but it doesn't look like Moonraker (404).";
  if(status) return `Moonraker answered HTTP ${status}.`;
  if(mixedBlocked(url,pageProto)) return "This page is HTTPS and the printer address is plain HTTP with a name Chrome can't tell is local, so Chrome blocks it. Use the printer's IP address, like http://192.168.1.40.";
  return "Couldn't reach Moonraker. Check the address and that the phone is on the same Wi-Fi, allow 'local network' access if Chrome asks, and make sure moonraker.conf has this site in cors_domains.";
}
const QUERY='/printer/objects/query?print_stats&display_status&virtual_sdcard&extruder=temperature,target&heater_bed=temperature,target';
// base: 'http://192.168.1.40' (no trailing slash). key(): returns the API key or null. fetcher: injectable fetch.
export function createMoonraker({base,key=()=>null,fetcher=(...a)=>globalThis.fetch(...a),timeout=8000,pageProto=()=>globalThis.location?.protocol}={}){
  const req=async(path,method='GET')=>{
    const url=base+path, ac=new AbortController(), t=setTimeout(()=>ac.abort(),timeout), headers={Accept:'application/json'}, k=key();
    if(k) headers['X-Api-Key']=k;
    try{ const r=await fetcher(url,fetchInit(url,{method,headers,signal:ac.signal})); let j=null; try{ j=await r.json(); }catch{}
      return r.ok?{ok:true,status:r.status,json:j}:{ok:false,status:r.status,error:mrError(r.status,url,pageProto())}; }
    catch{ return {ok:false,status:0,error:ac.signal.aborted?'Moonraker did not answer in time.':mrError(0,url,pageProto())}; }
    finally{ clearTimeout(t); }
  };
  return {base,
    async status(){ const r=await req(QUERY); if(!r.ok) return r; const s=parseStatus(r.json); return s?{ok:true,...s}:{ok:false,error:"Moonraker's answer didn't contain printer status."}; },
    // camera URLs configured in Mainsail/Fluidd; relative URLs are resolved against the printer's host
    async webcams(){ const r=await req('/server/webcams/list'); if(!r.ok) return r; const list=Array.isArray(r.json?.result?.webcams)?r.json.result.webcams:[];
      const abs=u=>{ if(!u||typeof u!=='string') return null; try{ const x=new URL(u,base+'/'); return /^https?:$/.test(x.protocol)?x.href:null; }catch{ return null; } };
      return {ok:true,webcams:list.filter(w=>w&&w.enabled!==false).map(w=>({name:str(w.name,40)||'camera',snapshot:abs(w.snapshot_url),stream:abs(w.stream_url),rotation:num(w.rotation)||0})).filter(w=>w.snapshot||w.stream)}; },
    // pause | resume | cancel  (POST /printer/print/<action>) -> {ok} means Moonraker ACCEPTED it; callers still read the state back
    async action(a){ if(!['pause','resume','cancel'].includes(a)) return {ok:false,error:'unknown action'}; const r=await req('/printer/print/'+a,'POST'); return r.ok?{ok:true}:r; },
  };
}
