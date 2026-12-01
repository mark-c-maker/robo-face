// Spotify (owner has Premium): play / pause / skip / volume / devices through the Web API, plus a now-playing poller that feeds the face.
// Auth = Authorization Code + PKCE, entirely in the browser (no client secret exists anywhere). The refresh token lives on this device only
// (ctx.secret); the access token (1 h) lives in memory only. Dev-Mode facts this file relies on are in docs/research/RESEARCH.md:
//  - refresh tokens die 6 months after the ORIGINAL sign-in (400 invalid_grant) and refreshing does not extend that → we record authAt ourselves
//  - a new refresh_token may come back on refresh → always overwrite, and refresh single-flight so two callers never race a rotated token
//  - api.spotify.com does not expose Retry-After to JS → our own backoff 2/4/8/16/30 s; a 429 with reason QUOTA_EXCEEDED pauses the poller for 15 min
//  - Spotify audio can never be analysed by a web page; "dancing to the beat" is the microphone beat detector (another feature)
// Every command is verified by reading /me/player back: ok:true only when the player really reflects the change.
import {bus as globalBus} from '../core/bus.js'; import {installMusicTab} from '../ui/music.js';
export const SCOPES={read:['user-read-playback-state','user-read-currently-playing'],control:['user-modify-playback-state'],library:['playlist-read-private','user-library-read']};
export const scopesFor=perms=>[...new Set(Object.entries(SCOPES).filter(([k])=>perms[k]).flatMap(([,v])=>v))];
const API='https://api.spotify.com/v1', ACC='https://accounts.spotify.com', PKCE_KEY='looi5.spotify.pkce', SIX_MONTHS=182*864e5, RENEW_AT=170*864e5, QUOTA_PAUSE=15*60000;
const NET="Couldn't reach Spotify. Check the internet connection.";
const SIGNIN='Spotify needs you to sign in again (menu → Services → Spotify → Connect).';
// ---------- pure helpers (tested) ----------
export const b64url=bytes=>{ let s=''; for(const b of bytes) s+=String.fromCharCode(b); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); };
export async function pkceChallenge(verifier){ return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))); }
// RFC 7636 unreserved alphabet; 64 chars is inside the 43-128 Spotify accepts
export function randomString(n=64,rand=a=>crypto.getRandomValues(a)){ const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~', b=rand(new Uint8Array(n)); let s=''; for(const x of b) s+=A[x%A.length]; return s; }
export const redirectUri=(loc=globalThis.location)=>loc?loc.origin+loc.pathname.replace(/index\.html$/,''):''; // '/x/' and '/x/index.html' must both match the ONE URI registered at Spotify
export const validClientId=id=>/^[0-9a-f]{32}$/i.test(String(id||'').trim());
export function authorizeUrl({clientId,redirect,challenge,state,scopes}){
  return ACC+'/authorize?'+new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:redirect,code_challenge_method:'S256',code_challenge:challenge,state,scope:scopes.join(' ')});
}
// album art: only https URLs reach an <img> (they come from the API, but we still refuse javascript:/data:/http:)
export function safeArt(images){ const list=(images||[]).filter(i=>{ try{ return new URL(i.url).protocol==='https:'; }catch{ return false; } }); if(!list.length) return null;
  return list.slice().sort((a,b)=>Math.abs((a.width||300)-300)-Math.abs((b.width||300)-300))[0].url; }
export function normPlayer(j){
  if(!j||typeof j!=='object') return {playing:false,empty:true,id:null,uri:null,track:null,artist:null,album:null,art:null,progressMs:null,durationMs:null,device:null,context:null,shuffle:false,repeat:'off'};
  const it=j.item||null, ep=j.currently_playing_type==='episode'||it?.type==='episode', d=j.device;
  return {playing:!!j.is_playing,empty:!it,id:it?.id||null,uri:it?.uri||null,linked:it?.linked_from?.uri||null,track:it?.name||null,
    artist:ep?(it?.show?.name||null):((it?.artists||[]).map(a=>a.name).filter(Boolean).join(', ')||null),album:ep?null:(it?.album?.name||null),art:safeArt(ep?it?.images:it?.album?.images),
    progressMs:j.progress_ms??null,durationMs:it?.duration_ms??null,context:j.context?.uri||null,shuffle:!!j.shuffle_state,repeat:j.repeat_state||'off',
    device:d?{id:d.id,name:d.name,type:d.type,volume:d.volume_percent??null,supportsVolume:d.supports_volume!==false,restricted:!!d.is_restricted}:null};
}
// Spotify still reports some playlists in the legacy form spotify:user:<owner>:playlist:<id>; both name the same playlist
export const sameContext=(a,b)=>{ const n=u=>String(u||'').replace(/^spotify:user:[^:]+:playlist:/,'spotify:playlist:'); return !!a&&!!b&&n(a)===n(b); };
const normDevice=d=>({id:d.id,name:d.name,type:d.type,active:!!d.is_active,volume:d.volume_percent??null,restricted:!!d.is_restricted,supportsVolume:d.supports_volume!==false});
// fuzzy name matching for "the speaker in my room", "kitchen", "my workout playlist"
const STOP=new Set(['the','my','a','an','in','on','to','at','of','for','play','music','device','please','this','that','our','some','playlist','playlists','songs','song','list','mix']);
const TYPEW={speaker:'speaker',speakers:'speaker',echo:'speaker',alexa:'speaker',phone:'smartphone',mobile:'smartphone',cell:'smartphone',tv:'tv',television:'tv',computer:'computer',laptop:'computer',pc:'computer',desktop:'computer',tablet:'tablet',car:'automobile',console:'gameconsole',xbox:'gameconsole',playstation:'gameconsole'};
export const words=s=>String(s||'').toLowerCase().replace(/['’]s\b/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(' ').filter(Boolean);
const lev1=(a,b)=>{ if(Math.abs(a.length-b.length)>1) return false; let i=0,j=0,e=0; while(i<a.length&&j<b.length){ if(a[i]===b[j]){ i++; j++; continue; } if(++e>1) return false; if(a.length>b.length) i++; else if(b.length>a.length) j++; else { i++; j++; } } return e+(a.length-i)+(b.length-j)<=1; };
export function fuzzyPick(query,items,{name=x=>x.name,type=x=>x.type,min=5}={}){
  const q=words(query).join(' '); if(!q) return {item:null,why:'none'};
  const exact=items.find(it=>it.id===query); if(exact) return {item:exact,score:200};
  const qw=words(query).filter(w=>!STOP.has(w));
  const sc=items.map(it=>{ const nw=words(name(it)), n=nw.join(' '), t=String(type(it)||'').toLowerCase(); let s=0;
    if(n===q) s=100; else if(n.length>=3&&q.length>=3&&(n.includes(q)||q.includes(n))) s=60;
    for(const w of qw){ if(nw.includes(w)) s+=12; else if(w.length>=3&&nw.some(x=>x.startsWith(w)||w.startsWith(x)&&x.length>=4||(w.length>=4&&x.length>=4&&lev1(x,w)))) s+=7; else if(TYPEW[w]&&TYPEW[w]===t) s+=5; }
    return {it,s}; }).filter(x=>x.s>=min).sort((a,b)=>b.s-a.s);
  if(!sc.length) return {item:null,why:'none'};
  const top=sc.filter(x=>x.s===sc[0].s); if(top.length>1) return {item:null,why:'ambiguous',options:top.map(x=>x.it)};
  return {item:sc[0].it,score:sc[0].s};
}
const clean=(s,n=100)=>String(s||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const mmss=ms=>ms==null?'':`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
const describe=st=>!st||st.empty?'Nothing is playing on Spotify right now.':`${st.playing?'Playing':'Paused'}: "${st.track}"${st.artist?' by '+st.artist:''}${st.device?' on '+st.device.name:''}${st.durationMs?` (${mmss(st.progressMs)} of ${mmss(st.durationMs)})`:''}.`;
const brief=st=>st&&!st.empty?{track:st.track,artist:st.artist,album:st.album,playing:st.playing,device:st.device?.name||null}:null;
// Spotify error bodies are {error:{status,message,reason}}; the 2026 quota 429 is top-level {status,message,reason}
export function explain(r){
  const e=r.json?.error&&typeof r.json.error==='object'?r.json.error:(r.json||{}), reason=e.reason||'', msg=clean(e.message,120);
  if(r.status===0) return {error:NET,reason:'NETWORK'};
  if(r.status===401) return {error:SIGNIN,reason:'SIGNIN'};
  if(r.status===403&&reason==='PREMIUM_REQUIRED') return {error:'Spotify says this needs Premium (player control only works on Premium accounts, and the app owner needs Premium too).',reason};
  if(r.status===403&&/scope/i.test(msg)) return {error:"LOOI's Spotify sign-in doesn't include that permission. Tap Reconnect under Services → Spotify.",reason:'SCOPE'};
  if(r.status===403) return {error:`Spotify refused that${msg?' ('+msg+')':''}.`,reason:reason||'FORBIDDEN'};
  if(r.status===404&&(reason==='NO_ACTIVE_DEVICE'||/active device/i.test(msg))) return {error:'No Spotify device is active. Open Spotify on your phone, computer or speaker first, then ask again.',reason:'NO_ACTIVE_DEVICE'};
  if(r.status===404) return {error:`Spotify couldn't find that${msg?' ('+msg+')':''}.`,reason:reason||'NOT_FOUND'};
  if(r.status===429&&reason==='QUOTA_EXCEEDED') return {error:"Spotify's usage quota for this developer account is used up. Try again later.",reason};
  if(r.status===429) return {error:'Spotify is rate-limiting LOOI. Try again in a little while.',reason:'RATE_LIMIT'};
  return {error:`Spotify had a problem (HTTP ${r.status}).`,reason:reason||'HTTP'};
}
// ---------- the plugin ----------
export function createSpotify({fetcher=(...a)=>globalThis.fetch(...a),api=API,accounts=ACC,now=()=>Date.now(),bus=globalBus,arbiter=null,timeout=10000,
  session=(()=>{ try{ return globalThis.sessionStorage||null; }catch{ return null; } })(),nav=u=>globalThis.location.assign(u),loc=globalThis.location,
  timers={set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t)},doc=globalThis.document,toast=()=>{}}={}){
  let ctx=null; const A={access:null,exp:0,scope:'',inflight:null,dead:null,me:null}, G={n:0,until:0,quotaUntil:0}, P={timer:null,busy:false,empty:0,last:null,lastId:null,watch:new Set()};
  const cid=()=>String(ctx?.cfg.clientId||'').trim();
  const timed=async(url,init)=>{ const ac=new AbortController(), t=setTimeout(()=>ac.abort(),timeout);
    try{ const r=await fetcher(url,{...init,signal:ac.signal}), text=await r.text(); let j=null; try{ j=text?JSON.parse(text):null; }catch{}
      return {ok:r.ok,status:r.status,json:j,retryAfter:+(r.headers?.get?.('Retry-After'))||0}; }
    catch{ return {ok:false,status:0,json:null}; } finally{ clearTimeout(t); } };
  const form=(o)=>({method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(o).toString()});
  const setTokens=j=>{ A.access=j.access_token; A.exp=now()+Math.max(60,+j.expires_in||3600)*1000; if(j.scope) A.scope=j.scope; if(j.refresh_token) ctx.secret.set('refresh',j.refresh_token); A.dead=null; };
  const clearTokens=()=>{ A.access=null; A.exp=0; A.scope=''; A.me=null; ctx?.secret.del('refresh'); ctx?.secret.del('authAt'); };
  function refresh(){
    if(A.inflight) return A.inflight; // single flight: a rotated refresh token must never be used twice
    return A.inflight=(async()=>{
      const rt=ctx.secret.get('refresh'); if(!rt||!cid()) return {ok:false,signin:true,error:SIGNIN};
      const r=await timed(accounts+'/api/token',form({grant_type:'refresh_token',refresh_token:rt,client_id:cid()}));
      if(r.ok&&r.json?.access_token){ setTokens(r.json); return {ok:true}; }
      if(r.status===400&&r.json?.error==='invalid_grant'){ clearTokens(); A.dead='expired'; bus.emit('plugin:changed',{id:'spotify'}); return {ok:false,signin:true,error:'Spotify sign-in has expired (Spotify ends sign-ins after 6 months). Tap Connect under Services → Spotify.'}; }
      return {ok:false,error:r.status===0?NET:`Spotify sign-in refresh failed (HTTP ${r.status}).`};
    })().finally(()=>{ A.inflight=null; });
  }
  async function token(force=false){ if(!force&&A.access&&now()<A.exp-60000) return {ok:true}; A.access=null; return refresh(); }
  // one Web API call: refresh before expiry and once on 401, back off on 429. bg=true marks poller traffic (skipped while quota-paused).
  async function call(method,path,{query,json,bg=false}={}){
    const t=now(); if(t<G.until) return {ok:false,status:429,reason:'RATE_LIMIT',error:`Spotify is rate-limiting LOOI; try again in ${Math.ceil((G.until-t)/1000)} s.`};
    if(bg&&t<G.quotaUntil) return {ok:false,status:429,reason:'QUOTA_EXCEEDED',skipped:true,error:explain({status:429,json:{reason:'QUOTA_EXCEEDED'}}).error};
    let tk=await token(); if(!tk.ok) return {ok:false,status:tk.signin?401:0,reason:tk.signin?'SIGNIN':'NETWORK',error:tk.error};
    const qs=query?'?'+new URLSearchParams(Object.entries(query).filter(([,v])=>v!=null)):'', go=()=>timed(api+path+qs,{method,headers:{Authorization:'Bearer '+A.access,...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(json):undefined});
    let r=await go();
    if(r.status===401){ tk=await token(true); if(!tk.ok) return {ok:false,status:401,reason:'SIGNIN',error:tk.error}; r=await go(); if(r.status===401){ A.access=null; A.dead='signin'; } }
    if(r.status===429){ const x=explain(r); if(x.reason==='QUOTA_EXCEEDED') G.quotaUntil=now()+QUOTA_PAUSE; else { G.n++; G.until=now()+(r.retryAfter?r.retryAfter*1000:Math.min(30,2**G.n)*1000); } return {ok:false,status:429,...x}; }
    if(r.ok){ G.n=0; return {ok:true,status:r.status,json:r.json}; }
    return {ok:false,status:r.status,...explain(r)};
  }
  // ---- player state (every real response also feeds the bus) ----
  const fail=r=>({ok:false,error:r.error,reason:r.reason});
  async function player(){ const r=await call('GET','/me/player',{query:{additional_types:'episode'}}); if(!r.ok) return r; const st=normPlayer(r.status===204?null:r.json); emitState(st); return {ok:true,state:st}; }
  async function devices(){ const r=await call('GET','/me/player/devices'); if(!r.ok) return r; return {ok:true,devices:(r.json?.devices||[]).map(normDevice)}; }
  async function verify(check){ let st=null; for(let i=0;i<5;i++){ if(i) await ctx.sleep(300+300*i); const r=await player(); if(r.ok){ st=r.state; if(check(st)) return {ok:true,state:st}; } } return {ok:false,state:st}; }
  const noDevice=async r=>{ const d=await devices(); return {ok:false,error:r.error,reason:r.reason,devices:d.ok?d.devices.map(x=>x.name):[]}; }; // spec: 404 NO_ACTIVE_DEVICE → explain AND list devices
  const unverified=(what,st)=>({ok:false,error:`Spotify accepted the request but the player doesn't show ${what}. ${describe(st)}`,now:brief(st)});
  async function findDevice(name){
    const d=await devices(); if(!d.ok) return d; const live=d.devices;
    if(!live.length) return {ok:false,error:'Spotify lists no devices. Open Spotify on your phone, computer or speaker first (Google Nest / Cast speakers only appear while already casting).',devices:[]};
    const m=fuzzyPick(name,live), names=live.map(x=>x.name);
    if(m.why==='ambiguous') return {ok:false,error:`Which one: ${m.options.map(x=>x.name).join(' or ')}?`,devices:names};
    if(!m.item) return {ok:false,error:`I can't find a Spotify device like "${clean(name,60)}". Available: ${names.join(', ')}.`,devices:names};
    if(m.item.restricted) return {ok:false,error:`Spotify doesn't allow remote control of ${m.item.name}.`,devices:names};
    return {ok:true,device:m.item};
  }
  // ---- tools ----
  async function play(a){
    const q=clean(a.query), kind=a.kind||(q?(/\bplaylist\b/i.test(q)?'playlist':/\b(liked|saved) songs\b/i.test(q)?'liked':'track'):null);
    let dev=null; if(a.device){ const f=await findDevice(a.device); if(!f.ok) return f; dev=f.device; }
    let body, want, label;
    if(kind==='liked'){ if(!ctx.granted('library')) return {ok:false,error:'LOOI may not read your Spotify library. Turn on "Read your playlists and liked songs" under Services → Spotify.'};
      const r=await call('GET','/me/tracks',{query:{limit:50}}); if(!r.ok) return fail(r); const uris=(r.json?.items||[]).map(x=>x?.track?.uri).filter(Boolean); if(!uris.length) return {ok:false,error:'Your Liked Songs list is empty.'};
      body={uris}; label='your Liked Songs'; want=st=>st.playing&&uris.includes(st.uri); }
    else if(q&&(kind==='playlist'||kind==='mood')){
      let pick=null;
      if(ctx.granted('library')){ const r=await call('GET','/me/playlists',{query:{limit:50}}); if(r.ok){ const m=fuzzyPick(q,(r.json?.items||[]).filter(Boolean),{type:()=>''}); pick=m.item||m.options?.[0]||null; } }
      if(!pick){ const r=await call('GET','/search',{query:{q,type:'playlist',limit:10}}); if(!r.ok) return fail(r);
        const items=(r.json?.playlists?.items||[]).filter(x=>x&&x.uri); pick=items.find(x=>x.owner?.id!=='spotify')||items[0]||null; } // Spotify-owned editorial lists are often blocked for Dev-Mode apps
      if(!pick) return {ok:false,error:`I couldn't find a playlist for "${q}".`};
      body={context_uri:pick.uri}; label=`the playlist "${pick.name}"`; want=st=>st.playing&&sameContext(st.context,pick.uri); }
    else if(q){ const type=['album','artist'].includes(kind)?kind:'track', r=await call('GET','/search',{query:{q,type,limit:5}}); if(!r.ok) return fail(r);
      const it=(r.json?.[type+'s']?.items||[]).find(x=>x&&x.uri); if(!it) return {ok:false,error:`Spotify found no ${type} for "${q}".`};
      if(type==='track'){ body={uris:[it.uri]}; label=`"${it.name}" by ${(it.artists||[]).map(x=>x.name).join(', ')}`; want=st=>st.playing&&(st.uri===it.uri||st.linked===it.uri); }
      else { body={context_uri:it.uri}; label=`${type} "${it.name}"`; want=st=>st.playing&&st.context===it.uri; } }
    else { body=undefined; label='your music'; want=st=>st.playing; } // plain "play music" = resume
    const send=id=>call('PUT','/me/player/play',{query:{device_id:id},json:body});
    let r=await send(dev?.id);
    if(!r.ok&&r.reason==='NO_ACTIVE_DEVICE'&&!dev){ // nothing active and no device named: never guess between speakers/TVs
      const d=await devices(); if(!d.ok) return fail(d); const c=d.devices.filter(x=>!x.restricted), act=c.filter(x=>x.active);
      dev=c.length===1?c[0]:act.length===1?act[0]:null; // only an unambiguous choice: the single available device, or the single active one
      if(!dev){ if(!c.length) return {ok:false,error:r.error,reason:'NO_ACTIVE_DEVICE',devices:d.devices.map(x=>x.name)};
        return {ok:false,reason:'WHICH_DEVICE',error:`Which device? Open Spotify on your phone or pick one: ${c.map(x=>x.name).join(', ')}.`,devices:c.map(x=>x.name)}; }
      r=await send(dev.id); }
    if(!r.ok) return r.reason==='NO_ACTIVE_DEVICE'?noDevice(r):fail(r);
    const v=await verify(st=>want(st)&&(!dev||st.device?.id===dev.id));
    if(!v.ok) return unverified(`${label} playing${dev?' on '+dev.name:''}`,v.state);
    return {ok:true,now:brief(v.state),summary:`Playing ${label}${v.state.device?' on '+v.state.device.name:''}`};
  }
  async function control(a){
    const act=a.action, pr=await player(); if(!pr.ok) return pr.reason==='NO_ACTIVE_DEVICE'?noDevice(pr):fail(pr); const st=pr.state;
    if(st.empty&&!['resume','volume','volume_up','volume_down'].includes(act)) return {ok:false,error:'Nothing is playing on Spotify right now.'};
    let r, check, what;
    if(act==='pause'){ if(!st.playing) return {ok:true,now:brief(st),summary:'Spotify was already paused'}; r=await call('PUT','/me/player/pause'); check=s=>!s.playing; what='paused'; }
    else if(act==='resume'){ r=await call('PUT','/me/player/play'); check=s=>s.playing; what='playing'; }
    else if(act==='next'){ r=await call('POST','/me/player/next'); check=s=>!s.empty&&s.id!==st.id; what='a new track'; }
    else if(act==='previous'){ r=await call('POST','/me/player/previous'); check=s=>!s.empty&&(s.id!==st.id||(s.progressMs??1e9)<Math.min(5000,st.progressMs??0)); what='the previous track'; }
    else if(act.startsWith('volume')){
      if(!st.device) return {ok:false,error:'No Spotify device is active. Open Spotify on a device first.'};
      if(!st.device.supportsVolume) return {ok:false,error:`Spotify can't change the volume on ${st.device.name}.`};
      if(act!=='volume'&&st.device.volume==null) return {ok:false,error:`${st.device.name} isn't reporting its volume, so I can't step it up or down reliably. Tell me a level from 0 to 100 instead.`};
      const step=Math.max(1,Math.min(100,Math.round(+a.value||10))), cur=st.device.volume;
      const vol=act==='volume'?Math.round(+a.value):act==='volume_up'?cur+step:cur-step; if(!Number.isFinite(vol)) return {ok:false,error:'Say a volume from 0 to 100.'};
      const v=Math.max(0,Math.min(100,vol)); r=await call('PUT','/me/player/volume',{query:{volume_percent:v,device_id:st.device.id}}); check=s=>s.device&&Math.abs((s.device.volume??-99)-v)<=1; what=`volume ${v}%`; }
    else if(act==='shuffle'){ const on=a.value==null?!st.shuffle:!/^(off|false|0|no)$/i.test(String(a.value)); r=await call('PUT','/me/player/shuffle',{query:{state:on}}); check=s=>s.shuffle===on; what=`shuffle ${on?'on':'off'}`; }
    else if(act==='repeat'){ const m=String(a.value??(st.repeat==='off'?'context':'off')).toLowerCase(), mode=m==='track'||m==='one'||m==='song'?'track':/^(off|false|0|no|none)$/.test(m)?'off':'context';
      r=await call('PUT','/me/player/repeat',{query:{state:mode}}); check=s=>s.repeat===mode; what=`repeat ${mode}`; }
    else return {ok:false,error:'unknown action'};
    if(!r.ok) return r.reason==='NO_ACTIVE_DEVICE'?noDevice(r):fail(r);
    const v=await verify(check); if(!v.ok) return unverified(what,v.state);
    return {ok:true,now:brief(v.state),summary:act.startsWith('volume')?`Volume ${v.state.device.volume}% on ${v.state.device.name}`:act==='next'||act==='previous'?describe(v.state):`Spotify: ${what}`};
  }
  async function selectDevice(a){
    const f=await findDevice(a.device); if(!f.ok) return f; const dev=f.device;
    const r=await call('PUT','/me/player',{json:{device_ids:[dev.id],...(a.play!=null?{play:!!a.play}:{})}}); if(!r.ok) return fail(r);
    const v=await verify(st=>st.device?.id===dev.id&&(a.play!==true||st.playing)); if(!v.ok) return unverified(`${dev.name} as the playing device`,v.state);
    return {ok:true,device:dev.name,now:brief(v.state),summary:`Spotify moved to ${dev.name}`};
  }
  // ---- poller: 10 s normally, 5 s while the Music tab watches, 30 s after 3 empty polls; stops when the page is hidden ----
  function emitState(st){
    const p={playing:st.playing,id:st.id,track:st.track,artist:st.artist,album:st.album,art:st.art,progressMs:st.progressMs,durationMs:st.durationMs,device:st.device?.name||null,source:'spotify',ts:now()}, prev=P.last;
    P.last={...st,ts:p.ts};
    try{ arbiter?.set?.('musicPlaying',st.playing); }catch{} // before the events: their handlers (track comment) must see the true music context
    bus.emit('music:state',p);
    if(st.playing&&!prev?.playing) bus.emit('music:start',p); if(!st.playing&&prev?.playing){ P.lastId=null; bus.emit('music:stop',p); } // after a stop, the same track starting again is a new music:track
    if(st.playing&&st.id&&st.id!==P.lastId){ P.lastId=st.id; bus.emit('music:track',p); }
  }
  const visible=()=>!doc||!doc.hidden;
  const hasAuth=()=>!!A.access||!!ctx?.secret.has('refresh');
  // A.dead==='signin' (401 even after a fresh refresh) must stop the poller: otherwise tick's plugin:changed → sync → schedule(0) loops with no delay (review fix)
  const live=()=>!!ctx&&!!ctx.manager?.conf?.('spotify')?.enabled&&ctx.granted('read')&&hasAuth()&&A.dead!=='signin';
  const wanted=()=>live()&&visible();
  const fast=()=>{ for(const f of P.watch){ let v=false; try{ v=f(); }catch{} if(v) return true; P.watch.delete(f); } return false; }; // a watcher answering false is closed: forget it
  const delay=()=>{ const t=now(); if(t<G.quotaUntil) return G.quotaUntil-t; if(t<G.until) return G.until-t; return fast()?5000:P.empty>=3?30000:10000; };
  function stopPoll(){ if(P.timer!=null) timers.clear(P.timer); P.timer=null; }
  function schedule(ms){ stopPoll(); P.timer=timers.set(tick,ms); }
  // exception-safe: whatever throws inside (odd JSON, a bug), the poller reschedules itself (except on 401 = needs sign-in)
  async function tick(){ P.timer=null; let go=false; try{ go=wanted()&&!P.busy; }catch{} if(!go) return; P.busy=true; let r=null;
    try{ r=await call('GET','/me/player',{query:{additional_types:'episode'},bg:true});
      if(r.ok){ const st=normPlayer(r.status===204?null:r.json); emitState(st); P.empty=st.playing?0:P.empty+1; }
    }catch(e){ try{ console.warn('[spotify] poll failed:',e?.message||e); }catch{} }
    finally{ P.busy=false;
      if(r?.status===401){ try{ bus.emit('plugin:changed',{id:'spotify'}); }catch{} } // needs sign-in: stop until Connect
      else { let again=false; try{ again=wanted(); }catch{} if(again&&P.timer==null) schedule(delay()); } } }
  // polling stopped for good (read permission off, sign-in dead/expired, plugin disabled; NOT just a hidden page): what we last saw is no longer
  // known, so the arbiter must not keep treating music as playing (it would hush LOOI until a reload)
  function sync(){ if(!wanted()){ stopPoll(); let gone=false; try{ gone=!live(); }catch{}
      if(gone&&P.last){ const was=P.last.playing; P.last=null; P.lastId=null; try{ arbiter?.set?.('musicPlaying',false); }catch{}
        if(was) try{ bus.emit('music:stop',{playing:false,source:'spotify',ts:now()}); }catch{} }
      return; }
    if(P.timer==null&&!P.busy) schedule(0); }
  const onVisible=()=>{ if(doc.hidden) stopPoll(); else sync(); };
  if(doc?.addEventListener) doc.addEventListener('visibilitychange',onVisible);
  const offChanged=bus.on('plugin:changed',e=>{ if(e?.id==='spotify') sync(); });
  // detach everything this plugin hooked up (poll timer, page-visibility and plugin:changed listeners); tools keep working on demand
  function stop(){ stopPoll(); try{ doc?.removeEventListener?.('visibilitychange',onVisible); }catch{} try{ offChanged?.(); }catch{} P.watch.clear(); P.lastId=null; }
  // ---- sign-in ----
  async function beginAuth(){
    const verifier=randomString(64), state='spotify:'+randomString(24), redirect=redirectUri(loc), challenge=await pkceChallenge(verifier);
    if(!session) return {ok:false,error:'This browser blocks session storage, so Spotify sign-in cannot work here.'};
    session.setItem(PKCE_KEY,JSON.stringify({state,verifier,redirect,ts:now()}));
    nav(authorizeUrl({clientId:cid(),redirect,challenge,state,scopes:scopesFor(ctx.perms)}));
    return {ok:false,redirecting:true,error:'Opening Spotify sign-in…'};
  }
  // called on startup when the page URL carries ?code=…&state=spotify:…
  async function finishAuth(search,{hist=globalThis.history}={}){
    const q=new URLSearchParams(search||''), state=q.get('state')||''; if(!state.startsWith('spotify:')) return {handled:false};
    try{ const u=new URL(loc.href); for(const k of ['code','state','error']) u.searchParams.delete(k); hist?.replaceState?.(hist.state,'',u.pathname+u.search+u.hash); }catch{} // the code is single-use; never leave it in the address bar
    // a link carrying someone else's state must not cancel a sign-in in progress: compare first, consume the record only on a match (as homeassistant.js)
    let saved=null; try{ saved=JSON.parse(session?.getItem(PKCE_KEY)||'null'); }catch{}
    if(!saved||saved.state!==state) return {handled:true,ok:false,error:"Spotify sign-in couldn't be verified (it didn't start from this page). Tap Connect again."};
    try{ session?.removeItem(PKCE_KEY); }catch{} // single use
    if(q.get('error')) return {handled:true,ok:false,error:q.get('error')==='access_denied'?'Spotify sign-in was cancelled.':'Spotify sign-in failed.'};
    if(now()-saved.ts>15*60000) return {handled:true,ok:false,error:'Spotify sign-in took too long. Tap Connect again.'};
    const code=q.get('code'); if(!code) return {handled:true,ok:false,error:'Spotify sign-in failed.'};
    const r=await timed(accounts+'/api/token',form({grant_type:'authorization_code',code,redirect_uri:saved.redirect,client_id:cid(),code_verifier:saved.verifier}));
    if(!r.ok||!r.json?.access_token) return {handled:true,ok:false,error:r.status===0?NET:`Spotify sign-in failed (${clean(r.json?.error_description||r.json?.error||'HTTP '+r.status,80)}).`};
    setTokens(r.json); ctx.secret.set('authAt',String(now()));
    return {handled:true,ok:true};
  }
  async function connect(c){
    ctx=c; if(!validClientId(cid())) return {ok:false,error:'Paste your Spotify Client ID first (32 letters/digits from developer.spotify.com/dashboard). The Music tab shows the steps.'};
    const authAt=+c.secret.get('authAt')||0;
    if(hasAuth()&&!(authAt&&now()-authAt>RENEW_AT)){ // still inside the 6-month window: just check the token works
      const r=await call('GET','/me'); if(r.ok){ A.me=clean(r.json?.display_name||r.json?.id,60); sync(); return {ok:true,detail:A.me?'signed in as '+A.me:'signed in'}; }
      if(r.reason!=='SIGNIN') return {ok:false,error:r.error}; }
    return beginAuth();
  }
  function status(c){
    if(!validClientId(c.cfg.clientId)) return {state:'disconnected',detail:'needs your Client ID'};
    if(!hasAuth()) return {state:'needs-signin',detail:A.dead==='expired'?'sign-in expired after 6 months; tap Connect':'tap Connect to sign in'};
    if(A.dead==='signin') return {state:'needs-signin',detail:'Spotify rejected the sign-in; tap Connect'};
    if(now()<G.quotaUntil) return {state:'connected',detail:'Spotify quota reached; live updates paused, try later'};
    const authAt=+c.secret.get('authAt')||0, left=authAt?Math.ceil((authAt+SIX_MONTHS-now())/864e5):null;
    if(left!=null&&left<=14) return {state:'connected',detail:`sign-in ends in ${Math.max(0,left)} day(s); tap Reconnect to renew`};
    const want=scopesFor(c.perms), have=new Set(A.scope.split(' ').filter(Boolean)); if(A.scope&&want.some(s=>!have.has(s))) return {state:'connected',detail:'tap Reconnect to apply permission changes'};
    return {state:'connected',detail:A.me?'signed in as '+A.me:''};
  }
  const P0={type:'object',properties:{}};
  return {id:'spotify',name:'Spotify',icon:'🎵',description:'play and control Spotify (Premium) on your phone or speakers',
    hint:/\b(music|songs?|spotify|play(ing|list)?|pause|resume|unpause|skip|next|previous|track|album|artist|band|volume|louder|quieter|softer|turn (it )?(up|down)|shuffle|repeat|tunes?|speaker|what'?s (this|playing|on)|who (sings|is singing)|liked songs|jam|banger|playlist)\b/i,
    permissions:[{id:'read',label:"See what's playing and your devices",risk:'read',default:true},{id:'control',label:'Control playback (play, pause, skip, volume, switch device)',risk:'write',default:true},{id:'library',label:'Read your playlists and liked songs',risk:'read',default:true}],
    fields:[{key:'clientId',label:'Client ID (from developer.spotify.com/dashboard)',type:'text',config:true,placeholder:'32 letters and digits',help:`Redirect URI to paste into the Spotify app settings, exactly: ${redirectUri(loc)} · Disconnect erases the sign-in from this phone; to remove LOOI's access completely visit spotify.com/account/apps.`}],
    tools:[
      {name:'music_play',description:'Play music on Spotify. No query = resume. kind mood = search playlists by vibe ("relaxing"); the user\'s own playlists are checked first.',perm:'control',
        parameters:{type:'object',properties:{query:{type:'string',description:'song, artist, album, playlist name or mood'},kind:{type:'string',enum:['track','playlist','album','artist','liked','mood']},device:{type:'string',description:'device name, optional'}}},
        activity:a=>`🎵 play ${clean(a.query,40)||(a.kind==='liked'?'liked songs':'music')}`,run:play},
      {name:'music_control',description:'Spotify playback: pause, resume, next, previous, volume (value 0-100), volume_up/down (value=step), shuffle/repeat (value on/off, repeat track).',perm:'control',
        parameters:{type:'object',properties:{action:{type:'string',enum:['pause','resume','next','previous','volume','volume_up','volume_down','shuffle','repeat']},value:{anyOf:[{type:'number'},{type:'string'}],description:'number or on/off/track'}},required:['action']},
        confirm:a=>a.action==='volume'&&+a.value>=90?`Set Spotify volume to ${Math.round(+a.value)}%? That's very loud.`:false,activity:a=>`🎵 ${a.action.replace('_',' ')}`,run:control},
      {name:'music_now',description:"What's playing on Spotify now.",perm:'read',parameters:P0,activity:()=>"🎵 what's playing",
        run:async()=>{ const r=await player(); if(!r.ok) return fail(r); return {ok:true,now:brief(r.state),progress:r.state.empty?null:`${mmss(r.state.progressMs)} of ${mmss(r.state.durationMs)}`,shuffle:r.state.shuffle,repeat:r.state.repeat,summary:describe(r.state)}; }},
      {name:'music_devices',description:'List Spotify devices (phones, speakers, computers).',perm:'read',parameters:P0,activity:()=>'🎵 devices',
        run:async()=>{ const r=await devices(); if(!r.ok) return fail(r); return {ok:true,devices:r.devices.map(d=>({name:d.name,type:d.type,active:d.active,volume:d.volume,controllable:!d.restricted})),note:r.devices.length?undefined:'No devices: Spotify must be open on a phone, computer or speaker. Nest/Cast speakers appear only while casting.',summary:`${r.devices.length} Spotify device(s)`}; }},
      {name:'music_device_select',description:'Move Spotify playback to a device by name ("kitchen speaker").',perm:'control',
        parameters:{type:'object',properties:{device:{type:'string'},play:{type:'boolean',description:'start playing there'}},required:['device']},activity:a=>`🎵 → ${clean(a.device,30)}`,run:selectDevice},
    ],
    init(c){ ctx=c; queueMicrotask?.(sync); },
    connect, status,
    async disconnect(c){ ctx=c; stopPoll(); clearTokens(); A.dead=null; P.last=null; P.lastId=null; try{ arbiter?.set?.('musicPlaying',false); }catch{}
      toast("Spotify disconnected and erased from this phone. To remove LOOI's access completely: spotify.com/account/apps"); },
    api:{player,devices,play,control,selectDevice,finishAuth,beginAuth,redirectUri:()=>redirectUri(loc),get last(){ return P.last; },
      watch(fn){ P.watch.add(fn); sync(); if(P.timer!=null&&!P.busy&&fn()) schedule(0); return ()=>P.watch.delete(fn); }, // the Music tab asks for 5 s updates while it is open
      sync,stopPoll,stop,pollNow:()=>{ if(wanted()&&!P.busy) schedule(0); },get polling(){ return P.timer!=null||P.busy; },
      hasAuth,get gate(){ return {...G}; },revokeHelp:"To remove LOOI's access completely, open spotify.com/account/apps and remove the app."}};
}
// boot calls this on startup (after installSpotify). Accepts F (uses F.pm) or the plugin api itself.
export async function handleSpotifyRedirect(F,{search=globalThis.location?.search,hist=globalThis.history,toast}={}){
  const q=new URLSearchParams(search||''); if(!String(q.get('state')||'').startsWith('spotify:')) return {handled:false};
  const pm=F?.pm, api=pm?.get?.('spotify')?.api||F?.api||F; const say=toast||(m=>F?.ui?.toast?.(m));
  if(!api?.finishAuth) return {handled:false,error:'spotify plugin not installed'};
  const r=await api.finishAuth(search,{hist}); if(!r.handled) return r;
  if(!r.ok){ say(r.error); return r; }
  const c=pm?await pm.connect('spotify'):{ok:true}; say(c.ok?'🎵 Spotify connected'+(c.detail?` (${c.detail})`:''):c.error); return {...r,ok:!!c.ok,connect:c};
}
// ---------- feature wiring ----------
// Personality: occasional one-line comment on a new track (via the arbiter, never directly), a 'songlove' move for favourite artists,
// and small moves when the user's own request succeeded (those are answers to the user, like reactions.js does for lights).
export function installSpotify(F,opts={}){
  const {pm,bus=globalBus,arbiter,choreo,env,profile}=F, rng=opts.rng||Math.random;
  const pl=createSpotify({bus,arbiter,now:F.now||(()=>Date.now()),toast:m=>F.ui?.toast?.(m),...opts});
  pm.register(pl); const api=pl.api, offs=[];
  const play=id=>{ try{ if(env?.mode?.()==='off') return false; return !!choreo?.play?.(id,{src:'ai',silent:!!env?.muted?.()})?.ok; }catch{ return false; } };
  const safe=s=>String(s||'').replace(/[\[\]"\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80); // a song title must not be able to fake [event]/[quiet] tags
  offs.push(bus.on('music:track',p=>{ try{
    if(!p?.track) return; const artist=safe(p.artist), title=safe(p.track);
    try{ profile?.note?.('music',{artist:p.artist,track:p.track}); }catch{}
    let fav=false; try{ fav=!!profile?.isFavoriteArtist?.(p.artist); }catch{}
    if(!arbiter?.offer) return;
    if(fav) arbiter.offer({cat:'music',key:'music:fav:'+artist.toLowerCase(),importance:.4,move:'songlove',cd:30*60000});
    // music is playing whenever a track starts, so under the arbiter's music rule this is an emote (a small groove), never words over the song;
    // a favourite already gets 'songlove' above, so no second move then
    if(fav||rng()<.35) arbiter.offer({cat:'music',key:'music:comment',importance:.3,cd:15*60000,...(fav?{}:{move:['beatbob','sway']}),ask:`[event: now playing "${title}"${artist?' by '+artist:''}] (one short friendly line about it, or reply exactly [quiet])`,label:`now playing ${title}`});
  }catch(e){ console.warn('[spotify] track reaction',e); } }));
  offs.push(bus.on('music:stop',()=>{ try{ arbiter?.offer?.({cat:'music',key:'music:stop',importance:.2,move:'musicstop',cd:10*60000}); }catch{} }));
  offs.push(bus.on('plugin:done',({plugin,tool,args,result})=>{ if(plugin!=='spotify') return;
    if(result?.ok===false){ if(tool==='music_play'||tool==='music_control') play('disappointed'); return; }
    if(tool==='music_play'||(tool==='music_control'&&['resume','next','previous'].includes(args?.action))) play('beatbob')||play('sway');
    else if(tool==='music_control'&&args?.action==='pause') play('musicstop'); }));
  let tab=null; try{ if(F.ext&&opts.tab!==false) tab=installMusicTab(F,api); }catch(e){ console.warn('[spotify] music tab not installed:',e); }
  return {plugin:pl,api,tab,stop(){ offs.forEach(f=>f()); api.stop(); }};
}
