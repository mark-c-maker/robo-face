// Home Assistant integration (REST). Runs in the browser; nothing about your home is stored outside this device.
// Auth, two ways (docs/research/RESEARCH.md, "Home Assistant"):
//  - HA's own sign-in (default; the OAuth flow cast.home-assistant.io and home-assistant-js-websocket use): client_id = this page's URL,
//    redirect_uri = the same page (HA requires the same host), PKCE S256. Only the REFRESH token is stored (ctx.secret); the access token
//    (~30 min) lives in memory and is renewed on expiry or on a 401. /auth/token and /auth/revoke answer CORS "*", so sign-in needs no HA
//    config; REST /api/* still needs this page's origin under CORS allowed origins (Settings > System > Network > HTTP server, HA 2026.8+).
//  - a pasted long-lived token (alternative). Disconnect revokes the sign-in at HA and erases both from this device.
// Safety: LOOI can only touch domains in ALL below, only the services in SVC for speakers/automations, and only entities you enabled in Services.
// Locks, alarms, covers (garage doors), cameras, climate etc. are never reachable. Automations can do anything they were built to do, so they
// need their own permission AND a tap every time.
// Every command is verified by reading the state back; "ok" means HA confirmed it, not merely that it accepted the request.
import {http,sleep as realSleep} from './http.js'; import {TAP} from './manager.js'; import {bus as globalBus} from '../core/bus.js'; import {installHomeTab} from '../ui/home.js';
export const POWER_DOMAINS=['switch','fan','input_boolean'], ALL=['light',...POWER_DOMAINS,'scene','script','media_player','automation'];
const SVC={media_player:['volume_set','volume_mute','media_pause','media_play','media_stop','media_next_track'],automation:['trigger']}; // anything else in these domains (play_media, turn_off...) is refused
export const COLORS={red:[255,0,0],orange:[255,140,0],yellow:[255,220,0],green:[0,200,60],lime:[120,255,0],teal:[0,200,180],cyan:[0,220,255],blue:[0,60,255],navy:[10,20,140],purple:[150,60,255],violet:[170,90,255],pink:[255,80,160],magenta:[255,0,200],white:[255,255,255],gold:[255,190,40],coral:[255,100,80],turquoise:[40,224,208]};
export const PRESETS={cozy:{kelvin:2200,pct:35},relax:{kelvin:2700,pct:50},focus:{kelvin:5000,pct:90},reading:{kelvin:3500,pct:75},movie:{kelvin:2200,pct:10},night:{kelvin:2200,pct:5},bright:{kelvin:4000,pct:100}};
const WARM={warm:2200,cozy:2200,soft:2700,neutral:3500,cool:5000,daylight:6500};
export function parseColor(c){
  if(c==null||c==='') return null;
  if(Array.isArray(c)&&c.length===3&&c.every(Number.isFinite)) return c.map(v=>Math.max(0,Math.min(255,Math.round(v))));
  if(typeof c==='object'&&'r' in c) return parseColor([c.r,c.g,c.b]);
  const s=String(c).trim().toLowerCase(); if(COLORS[s]) return [...COLORS[s]];
  const m=s.match(/^#?([0-9a-f]{6})$/); if(m) return [0,2,4].map(i=>parseInt(m[1].slice(i,i+2),16)); return null;
}
export function parseKelvin(w){ if(w==null||w==='') return null; if(typeof w==='number') return Math.max(1500,Math.min(9000,Math.round(w))); const s=String(w).toLowerCase().trim(); if(WARM[s]) return WARM[s]; const n=+s.replace(/k$/,''); return Number.isFinite(n)&&n>=1500&&n<=9000?Math.round(n):null; }
export const glowFor=(rgb,kelvin)=>rgb||(kelvin?(kelvin<=2500?[255,170,90]:kelvin<=3800?[255,210,150]:[220,235,255]):[255,235,160]);
const COLOR_MODES=['hs','rgb','xy','rgbw','rgbww'], canColor=e=>e.modes.some(m=>COLOR_MODES.includes(m)), canKelvin=e=>e.modes.includes('color_temp')||canColor(e), canDim=e=>e.modes.some(m=>m!=='onoff');
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
const STOPW=new Set(['the','my','a','an','light','lights','lamp','lamps','all','in','of','room','to','on','off','switch','please','everything','every']);
const pct=b=>b==null?null:Math.round(b/255*100);
const clean=(s,n=80)=>s==null?null:String(s).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n)||null; // HA text (titles, names) is untrusted
export const UNAV=new Set(['unavailable','unknown']);
// media_player supported_features bits (HA MediaPlayerEntityFeature)
export const MF={pause:1,volume:4,mute:8,next:32,step:1024,stop:4096,play:16384};
const supports=(e,bit)=>typeof e.feat!=='number'||!!(e.feat&bit); // features not reported -> try, the read-back decides
const pageOrigin=()=>{ try{ return globalThis.location?.origin||''; }catch{ return ''; } };
const corsHelp=o=>`In Home Assistant add ${o||"this page's address"} (no trailing slash) under Settings > System > Network > HTTP server > More options > CORS allowed origins (HA 2026.8+; confirm the change within 5 minutes or HA undoes it).`;
const failOf=(r,kind='token')=>r.status===401||r.status===403?{ok:false,signin:kind==='oauth',error:kind==='oauth'?'Home Assistant sign-in expired or was revoked. Tap Connect (Services or Home tab) to sign in again.':'Home Assistant rejected the token (HTTP '+r.status+'). Make a new long-lived access token in your HA profile.'}
  :r.status===0?{ok:false,error:r.error==='timeout'?'Home Assistant did not answer in time.':"Couldn't reach Home Assistant. The URL must be https and reachable from this phone, and HA must allow this page (CORS). "+corsHelp(pageOrigin())}:{ok:false,error:`Home Assistant answered HTTP ${r.status}.`};
// ---------- OAuth helpers (pure, tested) ----------
const b64url=bytes=>{ let s=''; for(const b of bytes) s+=String.fromCharCode(b); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); };
export async function pkceChallenge(verifier){ return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))); }
export function randomString(n=64,rand=a=>crypto.getRandomValues(a)){ const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~', b=rand(new Uint8Array(n)); let s=''; for(const x of b) s+=A[x%A.length]; return s; }
export const appUrl=(loc=globalThis.location)=>{ try{ return loc?loc.origin+loc.pathname.replace(/index\.html$/,''):''; }catch{ return ''; } }; // client_id AND redirect_uri ('/x/' and '/x/index.html' are one app)
export const normUrl=u=>String(u||'').trim().replace(/\/+$/,'');
export function authorizeUrl({haUrl,clientId,state,challenge}){
  return normUrl(haUrl)+'/auth/authorize?'+new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:clientId,state,code_challenge:challenge,code_challenge_method:'S256'});
}
const FORM={'Content-Type':'application/x-www-form-urlencoded'}, form=o=>new URLSearchParams(o).toString(), OAUTH_KEY='looi5.ha.oauth';
export class HAClient{
  // auth (OAuth mode): {get()->{token}|{error:'network'|'signin'}, renew()->same}; without it the fixed long-lived token is used
  constructor({url,token,fetcher=http,auth=null,WS}){ this.url=normUrl(url); this.token=token; this.f=fetcher; this.auth=auth; this.kind=auth?'oauth':'token'; this.WS=WS; }
  async req(path,o={}){
    const send=tok=>this.f(this.url+path,{...o,headers:{Authorization:'Bearer '+tok,...(o.headers||{})}});
    if(!this.auth) return send(this.token);
    let t=await this.auth.get(); if(!t.token) return {ok:false,status:t.error==='network'?0:401,json:null,text:'',error:t.error};
    let r=await send(t.token); if(r.status!==401||o.noRenew) return r;
    t=await this.auth.renew(); return t.token?send(t.token):{ok:false,status:t.error==='network'?0:401,json:null,text:'',error:t.error}; // one retry with a fresh token
  }
  async ping(){ const r=await this.req('/api/'); return r.ok?{ok:true,message:r.json?.message||'ok'}:failOf(r,this.kind); }
  async states(){ const r=await this.req('/api/states',{timeout:15000,maxText:8e6}); return r.ok&&Array.isArray(r.json)?{ok:true,states:r.json}:failOf(r,this.kind); }
  async state(id){ const r=await this.req('/api/states/'+encodeURIComponent(id)); return r.ok?{ok:true,state:r.json}:failOf(r,this.kind); }
  async service(domain,service,data){ if(!ALL.includes(domain)||(SVC[domain]&&!SVC[domain].includes(service))) return {ok:false,error:`domain "${domain}" is not allowed`}; const r=await this.req(`/api/services/${domain}/${service}`,{method:'POST',json:data}); return r.ok?{ok:true}:failOf(r,this.kind); }
  // area per entity. /api/template is admin-only (a non-admin HA user gets 401), so then fall back to the WebSocket registries, which
  // any user may read and which need no CORS setting. A 401 here must not burn a token refresh (noRenew). Failure is fine: no rooms.
  async rooms(){
    const tpl=`{% for s in states if s.domain in ${JSON.stringify(ALL)} %}{{ s.entity_id }}|{{ area_name(s.entity_id) or '' }}\n{% endfor %}`;
    const r=await this.req('/api/template',{method:'POST',json:{template:tpl},maxText:2e6,noRenew:true}); const out={};
    if(r.ok){ for(const l of String(r.text).split('\n')){ const [id,room]=l.split('|'); if(id&&room&&room.trim()&&room.trim()!=='None') out[id.trim()]=room.trim(); } return {ok:true,rooms:out,via:'template'}; }
    if(r.status===0) return {ok:false,rooms:out};
    const t=this.auth?await this.auth.get():{token:this.token}; if(!t.token) return {ok:false,rooms:out};
    const w=await wsRooms(this.url,t.token,{WS:this.WS}); return w.ok?{...w,via:'websocket'}:{ok:false,rooms:out,error:w.error};
  }
}
// Areas over HA's WebSocket API: auth, then the area, device and entity registries (an entity's own area wins over its device's area).
// wss only: an https page may not open ws://. Resolves within `timeout`, never throws, closes the socket.
export function wsRooms(url,token,{WS=globalThis.WebSocket,timeout=8000,timers={set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)}}={}){
  return new Promise(done=>{
    if(!WS||!/^https:\/\//i.test(url)&&!/^http:\/\/(localhost|127\.0\.0\.1)/i.test(url)) return done({ok:false,error:'no websocket'});
    let ws, fin=false, to=null; const res={}, end=r=>{ if(fin) return; fin=true; timers.clear(to); try{ ws?.close(); }catch{} done(r); };
    to=timers.set(()=>end({ok:false,error:'timeout'}),timeout);
    try{ ws=new WS(normUrl(url).replace(/^http/i,'ws')+'/api/websocket'); }catch{ return end({ok:false,error:'websocket failed'}); }
    const send=o=>{ try{ ws.send(JSON.stringify(o)); }catch{ end({ok:false,error:'websocket failed'}); } };
    ws.onerror=()=>end({ok:false,error:'websocket failed'}); ws.onclose=()=>end({ok:false,error:'websocket closed'});
    ws.onmessage=ev=>{ let m; try{ m=JSON.parse(String(ev.data)); }catch{ return; }
      if(m.type==='auth_required') return send({type:'auth',access_token:token});
      if(m.type==='auth_invalid') return end({ok:false,error:'auth'});
      if(m.type==='auth_ok'){ ['config/area_registry/list','config/device_registry/list','config/entity_registry/list'].forEach((type,i)=>send({id:i+1,type})); return; }
      if(m.type==='result'&&m.id>=1&&m.id<=3){ if(!m.success||!Array.isArray(m.result)) return end({ok:false,error:'registry'}); res[m.id]=m.result;
        if(res[1]&&res[2]&&res[3]){ const area=new Map(res[1].map(a=>[a.area_id,clean(a.name,40)])), dev=new Map(res[2].map(d=>[d.id,d.area_id])), rooms={};
          for(const e of res[3]){ if(!ALL.includes(String(e.entity_id).split('.')[0])) continue; const n=area.get(e.area_id||dev.get(e.device_id)); if(n) rooms[e.entity_id]=n; }
          end({ok:true,rooms}); } }
    };
  });
}
export function toEntity(s,rooms={}){ const a=s.attributes||{}, domain=s.entity_id.split('.')[0];
  return {id:s.entity_id,domain,name:clean(a.friendly_name,80)||s.entity_id,state:s.state,room:rooms[s.entity_id]||'',modes:a.supported_color_modes||[],pct:pct(a.brightness),rgb:a.rgb_color||null,
    unavailable:UNAV.has(s.state),feat:typeof a.supported_features==='number'?a.supported_features:null,
    ...(domain==='media_player'?{vol:a.volume_level==null?null:Math.round(a.volume_level*100),muted:a.is_volume_muted??null,title:clean(a.media_title),artist:clean(a.media_artist||a.media_album_artist),app:clean(a.app_name,40)}:{}),
    ...(domain==='automation'?{last:a.last_triggered||null}:{})}; }
// Natural-language target -> entities. ents must already be filtered (enabled, right domain) and carry {name,room,alias[]}. An exact entity id also works (Home tab).
// strict (scripts, automations): a name match must contain EVERY significant word, so one shared word ("open") never picks another script.
export function resolveTarget(ents,target,defaultRoom='',{strict=false}={}){
  if(!ents.length) return {ok:false,error:'No devices are enabled for LOOI yet. Enable some in the menu under Services.'};
  const byId=ents.filter(e=>e.id===String(target||'').trim()); if(byId.length) return {ok:true,ents:byId,how:'id'};
  const t=norm(target), rooms=[...new Set(ents.map(e=>e.room).filter(Boolean))];
  if(!t){ const r=norm(defaultRoom); if(r){ const m=ents.filter(e=>norm(e.room)===r); if(m.length) return {ok:true,ents:m,how:'default room'}; }
    if(ents.length<=8) return {ok:true,ents,how:'all (few devices)'}; return {ok:false,error:'Which room or light?',rooms}; }
  if(/^(all|everything|every|all (the )?(lights|lamps))$/.test(t)) return {ok:true,ents,how:'all'};
  const exact=ents.filter(e=>norm(e.name)===t||e.alias.some(a=>norm(a)===t)); if(exact.length) return {ok:true,ents:exact,how:'name'};
  const sig=t.split(' ').filter(w=>w&&!STOPW.has(w));
  const rm=rooms.filter(r=>t.includes(norm(r))); if(rm.length&&!sig.some(w=>!rm.some(r=>norm(r).includes(w))&&!ents.some(e=>norm(e.name).includes(w)||e.alias.some(a=>norm(a).includes(w))))){ const m=ents.filter(e=>rm.includes(e.room)); if(m.length) return {ok:true,ents:m,how:'room'}; }
  if(sig.length){ const hay=e=>norm([e.name,e.room,...e.alias].join(' ')); let best=0, hits=ents.map(e=>({e,n:sig.filter(w=>hay(e).includes(w)).length}));
    best=Math.max(...hits.map(h=>h.n)); if(best>0&&(!strict||best===sig.length)){ const need=sig.length; const m=hits.filter(h=>h.n===best&&(best===need||best>=1)).map(h=>h.e); if(best===need||m.length) return {ok:true,ents:m,how:'words'}; } }
  return {ok:false,error:`No enabled device matches "${target}".`,known:ents.map(e=>e.name).slice(0,20),rooms};
}
export function check(s,exp){ // null = matches expectation, else a reason string
  if(!s) return 'no state returned'; const on=s.state==='on';
  if(exp.on===false) return on?'still on':null;
  if(!on) return s.state==='unavailable'?'unavailable':'did not turn on';
  const a=s.attributes||{};
  if(exp.pct!=null&&a.brightness!=null){ const n=pct(a.brightness); if(Math.abs(n-exp.pct)>8) return `brightness is ${n}% not ${exp.pct}%`; }
  if(exp.rgb&&a.rgb_color&&Math.max(...exp.rgb.map((v,i)=>Math.abs(v-a.rgb_color[i])))>70) return 'colour differs from the request';
  return null;
}
// speakers: exp {vol, muted, states:[...], changedFrom}
export function mediaCheck(s,exp){
  if(!s) return 'no state returned'; if(UNAV.has(s.state)) return 'unavailable'; const a=s.attributes||{};
  if(exp.vol!=null){ if(a.volume_level==null) return 'did not report a volume'; const v=Math.round(a.volume_level*100); if(Math.abs(v-exp.vol)>3) return `volume is ${v}% not ${exp.vol}%`; }
  if(exp.muted!=null&&!!a.is_volume_muted!==exp.muted) return exp.muted?'is not muted':'is still muted';
  if(exp.states&&!exp.states.includes(s.state)) return `is ${s.state}`;
  if(exp.changedFrom!==undefined&&(a.media_content_id??a.media_title??null)===exp.changedFrom) return 'the track did not change';
  return null;
}
const S=d=>({type:'string',description:d});
const NOT_PLAYING=['paused','idle','off','standby','on'];
// opts: fetcher, now, session (sessionStorage), nav (location.assign), loc (location) - all injectable for tests
export function createHomeAssistant({fetcher=http,now=null,session=(()=>{ try{ return globalThis.sessionStorage||null; }catch{ return null; } })(),nav=u=>globalThis.location.assign(u),loc=globalThis.location,WS=globalThis.WebSocket}={}){
  let ctx=null; const T=()=>(now||ctx?.now||Date.now)(), tapped=new WeakSet(); // args objects created by a Home-tab tap (the model's args are always fresh JSON)
  const A={access:null,exp:0,p:null}; // OAuth access token: memory only
  const mode=(c=ctx)=>c.secret.has('refresh')?'oauth':c.secret.has('token')?'token':null;
  // review fix: the sign-in / long-lived token belong to ONE HA host (config tokenHost, not secret). If the URL now points at another host
  // (a typo, a second instance) both are erased here and nothing is sent; the next Connect starts a fresh sign-in. Same rule as the printer key.
  const hostOf=u=>{ try{ return u?new URL(normUrl(u)).host.toLowerCase():''; }catch{ return ''; } };
  function guard(c=ctx){ // true = the URL moved to another host: secrets erased, do not send anything
    if(!c||(!c.secret.has('refresh')&&!c.secret.has('token'))) return false;
    const cur=hostOf(c.cfg.url), bound=c.cfg.tokenHost||'';
    if(!bound){ if(cur) try{ Promise.resolve(c.setCfg({tokenHost:cur})).catch(()=>{}); }catch{} return false; } // pasted token / older sign-in: bind it to today's host
    if(bound===cur) return false;
    c.secret.del('refresh'); c.secret.del('token'); A.access=null; A.exp=0; H.cache={ents:[],at:0}; H.rooms={map:{},at:-Infinity};
    try{ Promise.resolve(c.setCfg({tokenHost:'',auth:''})).catch(()=>{}); }catch{} globalBus.emit('plugin:changed',{id:'homeassistant'}); return true;
  }
  const OA={
    async get(){ if(A.access&&T()<A.exp-60000) return {token:A.access}; return OA.renew(); },
    renew(){ return A.p||(A.p=(async()=>{ try{ await null; // yield first: an early return must not run `finally` before A.p is assigned (it would stay cached forever)
      if(guard()) return {error:'signin'}; const rt=ctx.secret.get('refresh'); if(!rt) return {error:'signin'};
      const r=await fetcher(normUrl(ctx.cfg.url)+'/auth/token',{method:'POST',headers:FORM,body:form({grant_type:'refresh_token',refresh_token:rt,client_id:ctx.cfg.clientId||appUrl(loc)})});
      if(r.ok&&r.json?.access_token){ A.access=r.json.access_token; A.exp=T()+(+r.json.expires_in||1800)*1000; return {token:A.access}; }
      if(r.status===0) return {error:'network'};
      if(r.status>=400&&r.status<500){ ctx.secret.del('refresh'); A.access=null; globalBus.emit('plugin:changed',{id:'homeassistant'}); } // invalid_grant: revoked, or unused for 90 days
      return {error:'signin'};
    }finally{ A.p=null; } })()); },
  };
  const H={cache:{ents:[],at:0},rooms:{map:{},at:-Infinity},
    client(){ if(guard()) return null; const url=ctx.cfg.url, m=mode(); if(!url||!m) return null; return m==='oauth'?new HAClient({url,fetcher,auth:OA,WS}):new HAClient({url,token:ctx.secret.get('token'),fetcher,WS}); },
    async roomMap(c){ // rooms change rarely: look them up at most every 10 min (one websocket round trip for non-admin users)
      if(T()-H.rooms.at<10*60000) return H.rooms.map; const r=await c.rooms(); if(r.ok) H.rooms={map:r.rooms,at:T()}; else H.rooms.at=T()-9*60000; // failed: retry in 1 min, not on every tool call (a websocket timeout costs 8 s)
      return r.ok?r.rooms:H.rooms.map; },
    devCfg(id){ return ctx.cfg.devices?.[id]||{}; },
    eff(e){ const d=H.devCfg(e.id); return {...e,enabled:d.enabled??(e.domain==='light'),room:d.room||e.room,alias:String(d.alias||'').split(',').map(s=>s.trim()).filter(Boolean)}; },
    async entities(force=false){
      if(!force&&H.cache.ents.length&&T()-H.cache.at<60000) return {ok:true,ents:H.cache.ents};
      const c=H.client(); if(!c) return {ok:false,error:'Home Assistant is not set up.'};
      const r=await c.states(); if(!r.ok) return r; const rooms=await H.roomMap(c);
      H.cache={ents:r.states.filter(s=>ALL.includes(String(s.entity_id).split('.')[0])).map(s=>toEntity(s,rooms)),at:T()}; return {ok:true,ents:H.cache.ents};
    },
    async pick(domains,target,dflt,o){ const r=await H.entities(true); if(!r.ok) return r; const eff=r.ents.filter(e=>domains.includes(e.domain)).map(H.eff).filter(e=>e.enabled); return resolveTarget(eff,target,dflt,o); },
    async verify(c,ids,exp,chk=check){ let bad={};
      for(let i=0;i<4;i++){ await (ctx.sleep||realSleep)(i?500:350); const sts={};
        if(ids.length<=6) for(const id of ids){ const r=await c.state(id); sts[id]=r.ok?r.state:null; } else { const r=await c.states(); for(const s of r.states||[]) sts[s.entity_id]=s; }
        bad={}; for(const id of ids){ const why=chk(sts[id],exp[id]); if(why) bad[id]=why; } if(!Object.keys(bad).length) return {bad,states:sts};
        if(i===3) return {bad,states:sts}; } },
  };
  const namesOf=ents=>ents.map(e=>e.name);
  const NOSETUP={ok:false,error:'Home Assistant is not set up.',needs:'connect'};
  const lightsControl=async(a)=>{
    const c=H.client(); if(!c) return NOSETUP;
    const pk=await H.pick(['light'],a.target,ctx.cfg.defaultRoom); if(!pk.ok) return pk;
    const pre=a.preset&&PRESETS[a.preset], rgb=a.color!=null?parseColor(a.color):null; if(a.color!=null&&!rgb) return {ok:false,error:`I don't know the colour "${a.color}".`};
    const kel=a.warmth!=null?parseKelvin(a.warmth):(pre?pre.kelvin:null); if(a.warmth!=null&&kel==null) return {ok:false,error:`I don't understand warmth "${a.warmth}".`};
    let p=a.brightness_pct??pre?.pct; if(p!=null) p=Math.max(0,Math.min(100,p)); const step=a.change==='brighter'?20:a.change==='dimmer'?-20:null;
    const action=a.action||((p===0)?'off':'on'); const off=action==='off'||p===0;
    const skipped=[], todo=[]; // todo: {e, svc, data, exp}
    for(const e of pk.ents){ const on=e.state==='on'; let svc=off?'turn_off':action==='toggle'?(on?'turn_off':'turn_on'):'turn_on';
      if(svc==='turn_off'){ todo.push({e,svc,data:{},exp:{on:false}}); continue; }
      const data={}, exp={on:true}; let why=null;
      if(rgb){ if(canColor(e)) { data.rgb_color=rgb; exp.rgb=rgb; } else why='does not support colour'; }
      else if(kel){ if(canKelvin(e)) data.color_temp_kelvin=kel; else why='does not support warmth'; }
      if(p!=null&&!why){ if(canDim(e)){ data.brightness_pct=p; exp.pct=p; } else why='cannot be dimmed'; }
      if(step&&!why){ if(canDim(e)) data.brightness_step_pct=step; else why='cannot be dimmed'; }
      if(why) skipped.push({name:e.name,why}); else todo.push({e,svc,data,exp});
    }
    if(!todo.length) return {ok:false,error:'None of those lights can do that.',skipped};
    const groups=new Map(); for(const t of todo){ const k=t.svc+JSON.stringify(t.data); if(!groups.has(k)) groups.set(k,{svc:t.svc,data:t.data,ids:[]}); groups.get(k).ids.push(t.e.id); }
    const failed=[]; for(const g of groups.values()){ const r=await c.service('light',g.svc,{entity_id:g.ids,...g.data}); if(!r.ok) for(const id of g.ids) failed.push({name:todo.find(t=>t.e.id===id).e.name,problem:r.error}); }
    const sent=todo.filter(t=>!failed.some(f=>f.name===t.e.name)); const v=sent.length?await H.verify(c,sent.map(t=>t.e.id),Object.fromEntries(sent.map(t=>[t.e.id,t.exp]))):{bad:{},states:{}};
    const applied=[]; for(const t of sent){ const why=v.bad[t.e.id]; if(why) failed.push({name:t.e.name,problem:why}); else{ const s=v.states[t.e.id]; applied.push({name:t.e.name,room:t.e.room||undefined,state:s?.state,brightness_pct:pct(s?.attributes?.brightness)??undefined}); } }
    const ok=applied.length>0&&failed.length===0;
    return {ok,applied,failed:failed.length?failed:undefined,skipped:skipped.length?skipped:undefined,power:off?'off':'on',glow:off?null:glowFor(rgb,kel),
      summary:ok?`${off?'Turned off':'Set'} ${applied.map(x=>x.name).join(', ')}`:(applied.length?`Partly done: ${failed.map(f=>f.name+' ('+f.problem+')').join('; ')}`:`Failed: ${failed.map(f=>f.name+' ('+f.problem+')').join('; ')}`),
      error:ok?undefined:'Home Assistant did not reach the requested state for: '+failed.map(f=>f.name+' ('+f.problem+')').join('; ')};
  };
  const lightsStatus=async a=>{
    const pk=await H.pick(['light'],a.target,ctx.cfg.defaultRoom); if(!pk.ok&&a.target) return pk; if(!pk.ok&&pk.error.startsWith('Which')){ const r=await H.entities(); if(!r.ok) return r; pk.ents=r.ents.filter(e=>e.domain==='light').map(H.eff).filter(e=>e.enabled); pk.ok=true; } if(!pk.ok) return pk;
    const list=pk.ents.filter(e=>!a.only_on||e.state==='on').map(e=>({name:e.name,room:e.room||undefined,state:e.state,brightness_pct:e.pct??undefined,rgb:e.rgb||undefined}));
    return {ok:true,count:list.length,on:list.filter(l=>l.state==='on').length,lights:list,summary:`${list.filter(l=>l.state==='on').length} of ${pk.ents.length} lights on`};
  };
  // any enabled entity: on/off, brightness, speaker volume and what it is playing. Unavailable devices are reported as unavailable, never guessed.
  const deviceStatus=async a=>{
    const r=await H.entities(true); if(!r.ok) return r; const all=r.ents.map(H.eff).filter(e=>e.enabled); let ents=all;
    if(a.target){ const pk=resolveTarget(all,a.target,''); if(!pk.ok) return pk; ents=pk.ents; } else if(!all.length) return {ok:false,error:'No devices are enabled for LOOI yet. Enable some in the menu under Services.'};
    const list=ents.slice(0,40).map(e=>({name:e.name,room:e.room||undefined,type:e.domain.replace('_',' '),state:e.state,brightness_pct:e.domain==='light'&&e.state==='on'?e.pct??undefined:undefined,
      volume_pct:e.vol??undefined,muted:e.muted??undefined,playing:e.title?{title:e.title,artist:e.artist||undefined,app:e.app||undefined}:undefined,last_triggered:e.last||undefined}));
    const on=list.filter(d=>['on','playing'].includes(d.state)).length, un=list.filter(d=>UNAV.has(d.state)).length;
    return {ok:true,count:list.length,devices:list,summary:`${on} of ${list.length} device(s) on or playing${un?`, ${un} unavailable`:''}`};
  };
  const devicePower=async a=>{
    const c=H.client(); if(!c) return NOSETUP;
    const pk=await H.pick(POWER_DOMAINS,a.target,''); if(!pk.ok) return pk; if(!a.target) return {ok:false,error:'Which device?',known:namesOf(pk.ents)};
    const todo=pk.ents.map(e=>({e,svc:a.action==='toggle'?(e.state==='on'?'turn_off':'turn_on'):a.action==='off'?'turn_off':'turn_on'})), failed=[];
    for(const t of todo){ const r=await c.service(t.e.domain,t.svc,{entity_id:t.e.id}); if(!r.ok) failed.push({name:t.e.name,problem:r.error}); }
    const sent=todo.filter(t=>!failed.some(f=>f.name===t.e.name)), v=sent.length?await H.verify(c,sent.map(t=>t.e.id),Object.fromEntries(sent.map(t=>[t.e.id,{on:t.svc==='turn_on'}]))):{bad:{}};
    for(const t of sent) if(v.bad[t.e.id]) failed.push({name:t.e.name,problem:v.bad[t.e.id]});
    const ok=!failed.length; return {ok,devices:todo.map(t=>t.e.name),failed:failed.length?failed:undefined,power:todo[0]?.svc==='turn_off'?'off':'on',glow:todo[0]?.svc==='turn_off'?null:[255,235,160],summary:ok?`${todo.map(t=>t.svc==='turn_on'?'on':'off').at(0)==='on'?'Turned on':'Turned off'} ${todo.map(t=>t.e.name).join(', ')}`:'Failed: '+failed.map(f=>f.name+' ('+f.problem+')').join('; '),error:ok?undefined:'Home Assistant did not reach the requested state for: '+failed.map(f=>f.name+' ('+f.problem+')').join('; ')};
  };
  // Google Cast (Nest/Home) and Alexa speakers are media_player entities. Only acts on what the speaker already has: it cannot pick or start music.
  const speaker=async a=>{
    const c=H.client(); if(!c) return NOSETUP;
    const pk=await H.pick(['media_player'],a.target,ctx.cfg.defaultRoom); if(!pk.ok) return {...pk,error:pk.error+(pk.error.startsWith('No devices')?' (Speakers must be enabled in Services first.)':'')};
    if(!a.target&&pk.how==='all (few devices)'&&pk.ents.length>1) return {ok:false,error:'Which speaker?',known:namesOf(pk.ents)};
    const act=a.action, done=[], failed=[], plan=[];
    for(const e of pk.ents){
      if(e.unavailable){ failed.push({name:e.name,problem:'unavailable in Home Assistant'}); continue; }
      const P=(svc,data,exp,bit)=>bit&&!supports(e,bit)?failed.push({name:e.name,problem:`does not support ${act.replace('_',' ')}`}):plan.push({e,svc,data,exp});
      if(act==='volume'||act==='volume_up'||act==='volume_down'){
        let v; if(act==='volume'){ if(!Number.isFinite(a.value)) return {ok:false,error:'Give the volume as a number from 0 to 100.'}; v=a.value; }
        else{ if(e.vol==null){ failed.push({name:e.name,problem:"isn't reporting its volume right now (it may be off or idle), so I can't step it reliably"}); continue; }
          const step=Number.isFinite(a.value)&&a.value>0?Math.min(50,a.value):10; v=e.vol+(act==='volume_up'?step:-step); }
        v=Math.max(0,Math.min(100,Math.round(v))); if(e.vol===v&&act!=='volume'){ done.push({name:e.name,volume_pct:v,note:v>=100?'already at maximum':'already at minimum'}); continue; }
        P('volume_set',{volume_level:v/100},{vol:v},MF.volume);
      }else if(act==='mute'||act==='unmute') P('volume_mute',{is_volume_muted:act==='mute'},{muted:act==='mute'},MF.mute);
      else if(act==='pause'){ if(e.state!=='playing'){ failed.push({name:e.name,problem:`nothing is playing (it is ${e.state})`}); continue; } P('media_pause',{},{states:NOT_PLAYING.filter(s=>s!=='on')},MF.pause); }
      else if(act==='play') P('media_play',{},{states:['playing']},MF.play);
      else if(act==='stop') P('media_stop',{},{states:NOT_PLAYING},MF.stop);
      else if(act==='next'){ if(e.state!=='playing'&&e.state!=='paused'){ failed.push({name:e.name,problem:`nothing is playing (it is ${e.state})`}); continue; }
        P('media_next_track',{},{changedFrom:null},MF.next); }
      else return {ok:false,error:`Unknown speaker action "${act}".`};
    }
    // "next": compare against the content id when HA has one (two songs can share a title)
    for(const t of plan) if(t.svc==='media_next_track'){ const s=await c.state(t.e.id); const at=s.state?.attributes||{}; t.exp.changedFrom=at.media_content_id??at.media_title??null; }
    for(const t of plan){ const r=await c.service('media_player',t.svc,{entity_id:t.e.id,...t.data}); if(!r.ok){ failed.push({name:t.e.name,problem:r.error}); t.bad=true; } }
    const sent=plan.filter(t=>!t.bad), v=sent.length?await H.verify(c,sent.map(t=>t.e.id),Object.fromEntries(sent.map(t=>[t.e.id,t.exp])),mediaCheck):{bad:{},states:{}};
    for(const t of sent){ const why=v.bad[t.e.id]; if(why){ failed.push({name:t.e.name,problem:why}); continue; } const s=v.states[t.e.id], at=s?.attributes||{};
      done.push({name:t.e.name,state:s?.state,volume_pct:at.volume_level==null?undefined:Math.round(at.volume_level*100),muted:at.is_volume_muted??undefined,playing:clean(at.media_title)||undefined}); }
    const ok=done.length>0&&!failed.length, what={volume:`volume ${done[0]?.volume_pct??''}%`,volume_up:'volume up',volume_down:'volume down',mute:'muted',unmute:'unmuted',pause:'paused',play:'playing',stop:'stopped',next:'skipped'}[act];
    return {ok,speakers:done,failed:failed.length?failed:undefined,summary:ok?`${done.map(d=>d.name).join(', ')}: ${what}${done.some(d=>d.note)?' ('+done.find(d=>d.note).note+')':''}`:'Failed: '+failed.map(f=>f.name+' ('+f.problem+')').join('; '),
      error:ok?undefined:(done.length?'Partly done. ':'')+'Home Assistant did not confirm: '+failed.map(f=>f.name+' ('+f.problem+')').join('; ')};
  };
  const scene=async a=>{
    const c=H.client(); if(!c) return NOSETUP;
    const pk=await H.pick(['scene'],a.name,''); if(!pk.ok) return {...pk,error:pk.error+' (Scenes must be enabled in Services first.)'}; if(!a.name) return {ok:false,error:'Which scene?',known:namesOf(pk.ents)};
    if(pk.ents.length>1) return {ok:false,error:'More than one scene matches. Which one?',known:namesOf(pk.ents)};
    const e=pk.ents[0], before=(await c.state(e.id)).state?.state, r=await c.service('scene','turn_on',{entity_id:e.id}); if(!r.ok) return r;
    let after=before; for(let i=0;i<3&&after===before;i++){ await (ctx.sleep||realSleep)(i?500:300); after=(await c.state(e.id)).state?.state; }
    const verified=after!==before; return {ok:true,scene:e.name,verified,glow:[255,220,140],power:'on',summary:verified?`Scene "${e.name}" activated`:`Scene "${e.name}" was accepted by Home Assistant (activation time did not change, so not independently confirmed)`};
  };
  // scripts (sensitive): like automations, the confirm step resolves the exact script, shows ITS name (tap-only) and remembers it;
  // run() refuses anything that was not the one the user approved
  const scriptApproved=new WeakMap(); // args object -> entity id shown in the question
  const scriptPick=async name=>{ const pk=await H.pick(['script'],name,'',{strict:true}); if(!pk.ok) return {...pk,error:pk.error+' (Scripts must be approved in Services first.)'};
    if(!name||pk.ents.length>1) return {ok:false,error:'Which script?',known:namesOf(pk.ents)}; return {ok:true,e:pk.ents[0]}; };
  const script=async a=>{
    const c=H.client(); if(!c) return NOSETUP;
    const p=await scriptPick(a.name); if(!p.ok) return p; const e=p.e;
    if(scriptApproved.get(a)!==e.id) return {ok:false,error:'This script was not approved by the user, so it was not run.'}; scriptApproved.delete(a);
    const r=await c.service('script','turn_on',{entity_id:e.id}); if(!r.ok) return r;
    return {ok:true,script:e.name,verified:false,summary:`Started script "${e.name}"`,note:'Home Assistant accepted the call. Scripts run in the background, so completion is not confirmed.'};
  };
  // automations: the confirm step resolves the exact automation and remembers it; run() refuses anything that was not the one the user approved
  const approved=new WeakMap(); // args object -> entity id shown in the question
  const autoPick=async name=>{ const pk=await H.pick(['automation'],name,'',{strict:true}); if(!pk.ok) return {...pk,error:pk.error+(pk.error.startsWith('No devices')?' (Automations must be enabled in Services first.)':'')};
    if(!name||pk.ents.length>1) return {ok:false,error:'Which automation?',known:namesOf(pk.ents)}; return {ok:true,e:pk.ents[0]}; };
  const automation=async a=>{
    const c=H.client(); if(!c) return NOSETUP;
    const p=await autoPick(a.name); if(!p.ok) return p; const e=p.e;
    if(approved.get(a)!==e.id) return {ok:false,error:'This automation was not approved by the user, so it was not run.'}; approved.delete(a);
    if(e.unavailable) return {ok:false,error:`"${e.name}" is unavailable in Home Assistant.`};
    const before=(await c.state(e.id)).state?.attributes?.last_triggered??null, r=await c.service('automation','trigger',{entity_id:e.id}); if(!r.ok) return r;
    let after=before; for(let i=0;i<3&&after===before;i++){ await (ctx.sleep||realSleep)(i?500:300); after=(await c.state(e.id)).state?.attributes?.last_triggered??null; }
    const verified=after!=null&&after!==before;
    return {ok:true,automation:e.name,verified,summary:verified?`Ran automation "${e.name}"`:`Home Assistant accepted "${e.name}" but its last-triggered time did not change, so it is not confirmed that it ran`,
      note:e.state==='off'?'This automation is turned off in Home Assistant.':undefined};
  };
  const allTargets=async(scope,fresh=true)=>{ const r=await H.entities(fresh); if(!r.ok) return r; const doms=scope==='everything'?['light',...POWER_DOMAINS]:['light']; return {ok:true,ents:r.ents.filter(e=>doms.includes(e.domain)).map(H.eff).filter(e=>e.enabled&&e.state==='on')}; };
  const allOff=async a=>{
    const c=H.client(); if(!c) return NOSETUP;
    const t=await allTargets(a.scope||'lights'); if(!t.ok) return t; if(!t.ents.length) return {ok:true,turned_off:[],summary:'Nothing was on'};
    const failed=[]; for(const d of ['light',...POWER_DOMAINS]){ const ids=t.ents.filter(e=>e.domain===d).map(e=>e.id); if(!ids.length) continue; const r=await c.service(d,'turn_off',{entity_id:ids}); if(!r.ok) ids.forEach(id=>failed.push({name:t.ents.find(e=>e.id===id).name,problem:r.error})); }
    const sent=t.ents.filter(e=>!failed.some(f=>f.name===e.name)), v=sent.length?await H.verify(c,sent.map(e=>e.id),Object.fromEntries(sent.map(e=>[e.id,{on:false}]))):{bad:{}};
    for(const e of sent) if(v.bad[e.id]) failed.push({name:e.name,problem:v.bad[e.id]});
    const ok=!failed.length; return {ok,turned_off:t.ents.filter(e=>!failed.some(f=>f.name===e.name)).map(e=>e.name),failed:failed.length?failed:undefined,power:'off',glow:null,summary:ok?`Turned off ${t.ents.length} device(s)`:'Some devices did not turn off: '+failed.map(f=>f.name).join(', '),error:ok?undefined:'Some devices did not turn off: '+failed.map(f=>f.name+' ('+f.problem+')').join('; ')};
  };
  // ---- sign-in ----
  const httpsOk=url=>{ try{ return !(globalThis.location?.protocol==='https:'&&/^http:\/\//i.test(url)&&!/^http:\/\/(localhost|127\.0\.0\.1)/i.test(url)); }catch{ return true; } };
  const MIXED='This page is https, so Chrome blocks an http:// Home Assistant URL. Use an https URL (Nabu Casa, Tailscale Serve, a reverse proxy…).';
  async function beginAuth(url=ctx.cfg.url){
    url=normUrl(url); if(!/^https?:\/\//i.test(url)) return {ok:false,error:'Enter your Home Assistant URL (https://…) first.'}; if(!httpsOk(url)) return {ok:false,error:MIXED};
    const clientId=appUrl(loc); if(!clientId) return {ok:false,error:"Can't tell this page's address, so Home Assistant sign-in can't start here. Use a long-lived token instead."};
    if(!session) return {ok:false,error:'This browser blocks session storage, so Home Assistant sign-in cannot work here. Use a long-lived token instead.'};
    const verifier=randomString(64), state='ha:'+randomString(24), challenge=await pkceChallenge(verifier);
    session.setItem(OAUTH_KEY,JSON.stringify({state,verifier,url,clientId,ts:T()}));
    nav(authorizeUrl({haUrl:url,clientId,state,challenge}));
    return {ok:false,redirecting:true,error:'Opening Home Assistant sign-in…'};
  }
  // called on startup when the page URL carries ?code=…&state=ha:…
  async function finishAuth(search,{hist=globalThis.history}={}){
    const q=new URLSearchParams(search||''), state=q.get('state')||''; if(!state.startsWith('ha:')) return {handled:false};
    try{ const u=new URL(loc.href); for(const k of ['code','state','error','error_description']) u.searchParams.delete(k); hist?.replaceState?.(hist.state,'',u.pathname+u.search+u.hash); }catch{} // the code is single-use; never leave it in the address bar
    let saved=null; try{ saved=JSON.parse(session?.getItem(OAUTH_KEY)||'null'); }catch{}
    // a link with someone else's state must not cancel a sign-in in progress, so the saved verifier is only consumed by its own state
    if(!saved||saved.state!==state) return {handled:true,ok:false,error:"Home Assistant sign-in couldn't be verified (it didn't start from this page). Tap Connect again."};
    try{ session?.removeItem(OAUTH_KEY); }catch{} // single use
    if(q.get('error')) return {handled:true,ok:false,error:q.get('error')==='access_denied'?'Home Assistant sign-in was cancelled.':'Home Assistant sign-in failed.'};
    if(T()-saved.ts>15*60000) return {handled:true,ok:false,error:'Home Assistant sign-in took too long. Tap Connect again.'};
    const code=q.get('code'); if(!code) return {handled:true,ok:false,error:'Home Assistant sign-in failed.'};
    const r=await fetcher(saved.url+'/auth/token',{method:'POST',headers:FORM,body:form({grant_type:'authorization_code',code,client_id:saved.clientId,code_verifier:saved.verifier})});
    if(!r.ok||!r.json?.access_token||!r.json?.refresh_token) return {handled:true,ok:false,error:r.status===0?"Couldn't reach Home Assistant to finish sign-in.":`Home Assistant sign-in failed (${clean(r.json?.error_description||r.json?.error||'HTTP '+r.status,80)}).`};
    ctx.secret.set('refresh',r.json.refresh_token); A.access=r.json.access_token; A.exp=T()+(+r.json.expires_in||1800)*1000;
    ctx.secret.del('token'); // the safer sign-in replaces a pasted long-lived token on this device (delete that token in your HA profile too)
    await ctx.setCfg({url:saved.url,clientId:saved.clientId,auth:'oauth',lastError:'',tokenHost:hostOf(saved.url)}); return {handled:true,ok:true};
  }
  async function revoke(c){ // HA: POST /auth/revoke (always 200); older versions used /auth/token action=revoke
    if(guard(c)) return {ok:true,skipped:true}; // URL moved to another host: erase locally only, never send the token there
    const rt=c.secret.get('refresh'), url=normUrl(c.cfg.url); if(!rt||!url) return {ok:true,skipped:true};
    let r=await fetcher(url+'/auth/revoke',{method:'POST',headers:FORM,body:form({token:rt})});
    if(r.status===404||r.status===405) r=await fetcher(url+'/auth/token',{method:'POST',headers:FORM,body:form({action:'revoke',token:rt})});
    return {ok:r.ok,status:r.status};
  }
  const tools=[
    {name:'lights_control',perm:'lights.control',description:'Control lights via Home Assistant: on/off/toggle, brightness, colour, warmth, presets (cozy, relax, focus, reading, movie, night, bright), or "change" brighter/dimmer for relative requests. target = room or light name, "all", or omit for the default room.',
      parameters:{type:'object',properties:{target:S('room, light name or "all"'),action:{type:'string',enum:['on','off','toggle']},brightness_pct:{type:'integer',description:'0-100'},change:{type:'string',enum:['brighter','dimmer']},color:S('colour name or #rrggbb'),warmth:S('warm|neutral|cool|daylight or a kelvin number'),preset:{type:'string',enum:Object.keys(PRESETS)}}},
      activity:a=>`💡 ${a.target||'lights'} → ${a.action||[a.color,a.preset,a.brightness_pct!=null&&a.brightness_pct+'%',a.change].filter(Boolean).join(' ')||'on'}`,run:lightsControl},
    {name:'lights_status',perm:'lights.read',description:'Which lights are on/off and their brightness. Use for "what lights are on?". only_on=true lists just the ones that are on.',
      parameters:{type:'object',properties:{target:S('room or light name (optional)'),only_on:{type:'boolean'}}},activity:()=>'💡 checking lights',run:lightsStatus},
    {name:'device_status',perm:'lights.read',description:'State of enabled Home Assistant devices (any kind): on/off, brightness, speaker volume and what it is playing, or unavailable.',
      parameters:{type:'object',properties:{target:S('device, room or speaker name (optional)')}},activity:a=>`🏠 status ${clean(a.target,30)||''}`.trim(),run:deviceStatus},
    {name:'device_power',perm:'lights.control',description:'Turn a switch, smart plug, fan or other non-light device you enabled on/off (e.g. Christmas lights on a plug).',
      parameters:{type:'object',properties:{target:S('device name'),action:{type:'string',enum:['on','off','toggle']}},required:['target','action']},activity:a=>`🔌 ${a.target} → ${a.action}`,run:devicePower},
    {name:'home_scene',perm:'scenes.run',description:'Activate a Home Assistant scene by name.',parameters:{type:'object',properties:{name:S('scene name')},required:['name']},activity:a=>`🎬 scene ${a.name}`,run:scene},
    {name:'home_script',perm:'scripts.run',description:'Run an approved Home Assistant script by name. Always asks the user first.',parameters:{type:'object',properties:{name:S('script name')},required:['name']},
      // tap-only (sensitive): the question names the script that will actually run, and only that one may run
      confirm:async a=>{ const p=await scriptPick(a.name); if(!p.ok) return false; scriptApproved.set(a,p.e.id); return `${TAP}Run the Home Assistant script "${p.e.name}"?`; },activity:a=>`⚙️ script ${a.name}`,run:script},
    {name:'home_all_off',perm:'lights.control',description:'Turn off everything that is on: scope "lights" (default) or "everything" (lights + enabled switches/fans). Asks the user first and lists what will go off.',
      parameters:{type:'object',properties:{scope:{type:'string',enum:['lights','everything']}}},
      confirm:async a=>{ const t=await allTargets(a.scope||'lights'); if(!t.ok||!t.ents.length) return false; return `Turn off ${t.ents.length} device(s)?\n${t.ents.map(e=>'• '+e.name).join('\n')}`; },activity:()=>'🌙 turning everything off',run:allOff},
    {name:'speaker_control',perm:'media.control',group:'speakers',description:'Google Nest/Cast or Alexa speaker via Home Assistant: volume (value 0-100), volume_up/down (value=step), mute, unmute, pause, play (resume), stop, next. Cannot choose songs or start Spotify.',
      parameters:{type:'object',properties:{target:S('speaker or room name'),action:{type:'string',enum:['volume','volume_up','volume_down','mute','unmute','pause','play','stop','next']},value:{type:'number',description:'volume 0-100 or step'}},required:['action']},
      confirm:a=>a.action==='volume'&&a.value>=90&&!tapped.has(a)?`Set ${a.target||'the speaker'} to ${Math.round(a.value)}% volume? That's very loud.`:false,
      activity:a=>`🔊 ${clean(a.target,30)||'speaker'} → ${a.action.replace('_',' ')}${a.value!=null?' '+a.value:''}`,run:speaker},
    {name:'automation_trigger',perm:'automations.run',group:'automations',description:'Run a Home Assistant automation the user enabled for LOOI. The user must tap to approve.',
      parameters:{type:'object',properties:{name:S('automation name')},required:['name']},
      // always asks (tap-only, also from the Home tab): an automation can do things LOOI itself is never allowed to touch
      confirm:async a=>{ const p=await autoPick(a.name); if(!p.ok) return false; approved.set(a,p.e.id); return `${TAP}Run the Home Assistant automation "${p.e.name}"?\nIt does whatever it was built to do in Home Assistant, which can include devices LOOI can't control itself.`; },
      activity:a=>`⚙️ automation ${clean(a.name,30)}`,run:automation},
  ];
  const origin=(()=>{ try{ return loc?.origin||''; }catch{ return ''; } })();
  const plugin={id:'homeassistant',name:'Home Assistant',icon:'🏠',description:'lights, switches, scenes, scripts, speakers, automations',
    groups:[{id:'homeassistant',desc:'lights, plugs, scenes, scripts, device status',hint:/\blights?\b|\blamps?\b|bright|dim(mer)?\b|darker|lighter|\bcozy\b|\bscene\b|christmas|plug|switch|\bfan\b|turn (on|off)|everything off|glow|\bhome\b|\broom\b|\bdevice status\b|still on\b|\b(is|are) (the |my )?[a-z ]{1,30} (on|off|playing|muted)\b|what'?s (playing|on) (on|in) (the |my )?[a-z ]{0,30}(speaker|nest|echo|alexa|google|chromecast)/i}, // speaker status questions need device_status (speaker_control can't read)
      {id:'speakers',desc:'Google/Alexa speakers via Home Assistant: volume, mute, pause',hint:/\bspeakers?\b|\bvolume\b|louder|quieter|softer|\b(un)?mute\b|\bnest\b|google (home|nest)|chromecast|\balexa\b|\becho\b|what'?s (playing|on) (on|in)\b/i},
      {id:'automations',desc:'run a Home Assistant automation',hint:/\bautomations?\b|\broutines?\b/i}],
    permissions:[{id:'lights.read',label:'See which lights and devices are on',risk:'read',default:true},{id:'lights.control',label:'Turn lights and enabled switches on/off, set brightness and colour',risk:'write',default:true},
      {id:'scenes.run',label:'Activate scenes you enabled',risk:'write',default:true},{id:'scripts.run',label:'Run scripts you approved (asks every time)',risk:'sensitive',default:false},
      {id:'media.control',label:'Control speakers you enabled (volume, mute, pause, skip)',risk:'write',default:false},{id:'automations.run',label:'Run automations you enabled (tap to approve every time)',risk:'sensitive',default:false}],
    fields:[{key:'url',label:'Home Assistant URL',type:'url',placeholder:'https://your-home.example.com',config:true,help:`https only, reachable from this phone (Nabu Casa, Tailscale Serve or a reverse proxy; don't assume :8123). Then tap Connect to sign in with your HA account: no token to copy. ${corsHelp(origin)}`},
      {key:'token',label:'Long-lived access token',type:'password',secret:true,help:'Optional, instead of signing in: HA profile → Security → Long-lived access tokens. Stays on this device only.'}],
    tools,
    init(c){ ctx=c; },
    status(c){ const m=mode(c);
      if(!m) return c.cfg.auth==='oauth'&&c.cfg.url?{state:'needs-signin',detail:'Home Assistant sign-in expired; tap Connect'}:{state:'disconnected',detail:'not set up'};
      if(!c.cfg.url) return {state:'disconnected',detail:'not set up'};
      return c.cfg.lastError?{state:'error',detail:c.cfg.lastError}:{state:'connected',detail:(c.cfg.summary||'')+(m==='oauth'?' · signed in':'')}; },
    async connect(c){
      const url=normUrl(c.cfg.url); if(!/^https?:\/\//i.test(url)) return {ok:false,error:'Enter the Home Assistant URL (https://…) first.'};
      if(!httpsOk(url)) return {ok:false,error:MIXED};
      guard(c); const m=mode(c); if(!m) return beginAuth(url); // nothing saved (or erased: URL moved to another host): HA's own sign-in
      const cl=H.client(); if(!cl) return beginAuth(url); const p=await cl.ping();
      if(!p.ok){ if(m==='oauth'&&!c.secret.has('refresh')) return beginAuth(url); // refresh token dead (revoked / 90 days unused): sign in again
        await c.setCfg({lastError:p.error}); return p; }
      const r=await H.entities(true); if(!r.ok){ await c.setCfg({lastError:r.error}); return r; }
      const lights=r.ents.filter(e=>e.domain==='light').length, spk=r.ents.filter(e=>e.domain==='media_player').length, summary=`${lights} lights, ${r.ents.length-lights} other devices found${spk?` (${spk} speakers)`:''}`;
      await c.setCfg({lastError:'',summary,url:cl.url,auth:m}); return {ok:true,detail:summary};
    },
    async disconnect(c){ H.cache={ents:[],at:0}; H.rooms={map:{},at:-Infinity}; let rv={ok:true,skipped:true}; try{ rv=await revoke(c); }catch{ rv={ok:false}; }
      c.secret.del('refresh'); A.access=null; A.exp=0;
      c.manager?.note?.({id:'homeassistant',tool:'revoke',text:rv.skipped?'Home Assistant: local token erased (delete long-lived tokens in your HA profile)':rv.ok?'Home Assistant: sign-in revoked at HA':'Home Assistant: could not reach HA to revoke; erased locally (remove LOOI under your HA profile → Security)',phase:'end',ok:rv.ok!==false});
      await c.setCfg({lastError:'',summary:'',auth:'',tokenHost:''}); },
    api:{
      async devices(){ const r=await H.entities(true); if(!r.ok) return r; return {ok:true,devices:r.ents.map(H.eff).sort((a,b)=>a.domain.localeCompare(b.domain)||a.name.localeCompare(b.name))}; },
      async setDevice(id,patch){ const d={...(ctx.cfg.devices||{})}; d[id]={...(d[id]||{}),...patch}; await ctx.setCfg({devices:d}); },
      async setDefaultRoom(r){ await ctx.setCfg({defaultRoom:r}); },
      async quick(id,on){ const c=H.client(); if(!c) return {ok:false,error:'Not connected'}; const dom=String(id).split('.')[0]; if(!['light',...POWER_DOMAINS].includes(dom)) return {ok:false,error:'not allowed'}; const r=await c.service(dom,on?'turn_on':'turn_off',{entity_id:id}); if(!r.ok) return r;
        const v=await H.verify(c,[id],{[id]:{on:!!on}}); return v.bad[id]?{ok:false,error:`Home Assistant did not confirm it (${v.bad[id]}).`}:{ok:true}; }, // ok only after read-back
      async lightsOn({fresh=true}={}){ const t=await allTargets('lights',fresh); return t.ok?t.ents.map(e=>e.name):[]; }, // fresh:false accepts the 60 s cache (passive checks)
      async allOff(){ return allOff({scope:'lights'}); },
      // Home tab
      async dashboard(force=false){
        const st=ctx.manager?.status?.('homeassistant')||{state:mode()?'connected':'disconnected'}; if(st.state!=='connected') return {ok:false,connected:false,state:st.state,detail:st.detail};
        const r=await H.entities(force||T()-H.cache.at>15000); if(!r.ok) return {ok:false,connected:true,error:r.error};
        const ents=r.ents.map(H.eff).filter(e=>e.enabled).map(e=>({...e,canDim:e.domain==='light'&&canDim(e),canColor:e.domain==='light'&&canColor(e),canKelvin:e.domain==='light'&&canKelvin(e)}));
        const order=['light',...POWER_DOMAINS,'media_player','scene','script','automation'], rooms=new Map();
        for(const e of ents.sort((a,b)=>order.indexOf(a.domain)-order.indexOf(b.domain)||a.name.localeCompare(b.name))){ const k=e.room||''; if(!rooms.has(k)) rooms.set(k,[]); rooms.get(k).push(e); }
        const list=[...rooms.entries()].sort((a,b)=>(!a[0])-(!b[0])||a[0].localeCompare(b[0])).map(([room,devices])=>({room,devices}));
        return {ok:true,connected:true,at:H.cache.at,rooms:list,hidden:r.ents.length-ents.length};
      },
      // every tap goes through the tool registry like the AI's calls: same validation, permission gate, log and state read-back
      async act(tool,args){ const tl=ctx.manager?.tools; if(!tl?.run) return {ok:false,error:'Not ready yet.'}; const a={...args}; tapped.add(a); return tl.run(tool,a,{source:'home-tab'}); },
      signIn:url=>beginAuth(url),beginAuth,finishAuth,mode:()=>mode(),url:()=>ctx.cfg.url||'',origin:()=>origin,
      swatches:[['warm',null],['white',COLORS.white],['red',COLORS.red],['orange',COLORS.orange],['yellow',COLORS.yellow],['green',COLORS.green],['blue',COLORS.blue],['purple',COLORS.purple],['pink',COLORS.pink]],
    }};
  return plugin;
}
// Setup facts shown on the Home tab (docs/research/RESEARCH.md): what HA can and cannot reach.
export const SETUP_TIPS=[
  'Sign in with your Home Assistant account (recommended): LOOI keeps only a renewable sign-in on this phone. A long-lived token pasted under Services works too.',
  'Your HA URL must be https and reachable from this phone: Nabu Casa, Tailscale Serve, or a reverse proxy with a real certificate. A plain http://192.168… address is blocked by Chrome on this https page.',
  'Sign-in works without changes in HA, but reading and switching devices needs this page allowed: in HA open Settings > System > Network > HTTP server > More options > CORS allowed origins, add {origin} (no trailing slash), then confirm within 5 minutes or HA undoes it. Older HA: cors_allowed_origins under http: in configuration.yaml.',
  'Google Nest / Home speakers and Chromecasts: HA\'s official Google Cast integration (local, same Wi-Fi) turns them into speakers LOOI can control.',
  'Amazon Echo: needs Alexa inside HA, either the official Alexa Devices integration or the unofficial HACS "Alexa Media Player" (Amazon can break it at any time). LOOI never asks for your Amazon or Google password.',
  'Lights that only live in the Alexa or Google Home app are invisible to HA. Add them with their brand\'s own HA integration (Hue, LIFX, TP-Link, Tuya…) or share them to HA via Matter.',
];
// boot calls this on startup when location.search has ?code=…&state=ha:…
export async function handleHaRedirect(F,{search=globalThis.location?.search,hist=globalThis.history,toast}={}){
  const q=new URLSearchParams(search||''); if(!String(q.get('state')||'').startsWith('ha:')) return {handled:false};
  const pm=F?.pm, api=pm?.get?.('homeassistant')?.api; const say=toast||(m=>{ try{ (F?.ui?.toast||F?.env?.toast)?.(m); }catch{} });
  if(!api?.finishAuth) return {handled:false,error:'homeassistant plugin not installed'};
  const r=await api.finishAuth(search,{hist}); if(!r.handled) return r;
  if(!r.ok){ say(r.error); return r; }
  const c=await pm.connect('homeassistant'); say(c.ok?'🏠 Home Assistant connected'+(c.detail?` (${c.detail})`:''):c.error); return {...r,ok:!!c.ok,connect:c};
}
// ---------- feature wiring ----------
// installHomeAssistant(F): registers the plugin, the Home tab and the "nobody around, lights still on" offer. Every part is fail-safe.
// opts: plugin options (fetcher, session, nav, loc), timers, every (ms between presence checks), awayMs, doc, tab:false
export function installHomeAssistant(F,opts={}){
  const {pm,env,arbiter}=F, now=F.now||(()=>Date.now()), timers=opts.timers||{set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t)}, doc=opts.doc??(typeof document!=='undefined'?document:null);
  const pl=createHomeAssistant({now,...opts}); pm.register(pl); const api=pl.api;
  if(opts.tab!==false&&F.ext) try{ installHomeTab(F,api,{tips:SETUP_TIPS,origin:api.origin()}); }catch(e){ console.warn('[home] tab',e); }
  // proactive: camera on, nobody seen for awayMs, lights on -> OFFER (a toast button is the approval). Never switches anything by itself.
  const W={seen:now(),cam:false,offered:false,recheckAt:0,timer:null,every:opts.every??60000,awayMs:opts.awayMs??30*60000};
  const KEY='ha:lights-nobody';
  async function check(){
    try{
      if(doc?.hidden){ W.cam=false; return null; } // nothing was watching while hidden: restart the count when visible again
      const cam=!!env?.camera?.();
      if(!cam||env?.personVisible?.()){ if(W.offered) try{ arbiter?.cancel?.(KEY); }catch{} W.seen=now(); W.cam=cam; W.offered=false; W.recheckAt=0; return null; }
      if(!W.cam){ W.cam=true; W.seen=now(); return null; } // camera just came on: start counting from now, not from before
      if(W.offered||now()-W.seen<W.awayMs||now()<W.recheckAt) return null;
      if(pm.precheck(pl,{perm:'lights.control'})) return null;
      // nothing on: look again in 10 min, not every minute (each look downloads all of /api/states)
      const names=await api.lightsOn({fresh:false}); if(!names.length){ W.recheckAt=now()+10*60000; return null; } W.offered=true;
      const toast=env?.toast||F.ui?.toast;
      toast?.(`💡 Nobody's been around for ${Math.round((now()-W.seen)/60000)} min and ${names.length} light(s) are on: ${names.slice(0,3).join(', ')}${names.length>3?'…':''}`,{label:'Turn off',fn:async()=>{
        const r=await api.allOff(); toast?.(r.ok?'Turned them off':(r.error||'Could not turn them off'));
        pm.note({id:'homeassistant',tool:'away_prompt.all_off',text:(r.ok?'✓ ':'✗ ')+'lights off while nobody was around (you tapped)',phase:'end',ok:r.ok}); }});
      return arbiter?.offer?.({cat:'social',key:KEY,importance:.4,text:'Nobody has been around for a while and some lights are still on. Tap the button if you want them off.',emotion:'curious',move:['light_flick','tilt'],cd:30*60000})||{action:'toast'};
    }catch(e){ console.warn('[home] away check',e); return null; }
  }
  // face reactions to speaker/automation results (lights already react in v5/reactions.js). New move ids fall back to v4 ones if not loaded yet;
  // a move refused for another reason (cooldown, busy) is simply skipped.
  const play=ids=>{ if(env?.mode?.()==='off') return null; for(const id of ids){ let r; try{ r=F.choreo?.play?.(id,{src:'ai',silent:!!env?.muted?.()}); }catch{ return null; } if(r?.ok) return id; if(r?.reason!=='unknown') return null; } return null; };
  const REACT={pause:['musicstop','agree'],stop:['musicstop','agree'],mute:['musicstop','agree'],play:['beatbob','groove'],next:['beatbob','groove'],unmute:['beatbob','agree'],volume_up:['beatbob','agree']};
  let off=null; try{ off=F.bus?.on?.('plugin:done',({plugin,tool,args,result}={})=>{ if(plugin!=='homeassistant'||!result||result.denied) return;
    if(tool==='speaker_control') play(result.ok?REACT[args?.action]||['agree']:['disappointed']); else if(tool==='automation_trigger') play(result.ok?['checkmark']:['disappointed']); })||null; }catch(e){ console.warn('[home] reactions',e); }
  const loop=async()=>{ W.timer=null; await check(); W.timer=timers.set(loop,W.every); };
  if(opts.watch!==false) W.timer=timers.set(loop,W.every);
  return {plugin:pl,api,check,handleRedirect:o=>handleHaRedirect(F,o),get away(){ return {...W}; },stop(){ if(W.timer!=null) timers.clear(W.timer); W.timer=null; try{ off?.(); }catch{} off=null; }};
}
