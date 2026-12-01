import http from 'node:http'; import {createHash} from 'node:crypto';
// Fake Spotify accounts + Web API with real, mutable player state. It proves OUR logic (PKCE, refresh, error mapping, verification), not the live service.
// Knobs: s.noop (accepts commands, changes nothing), s.fail.push({status,body,path?}) (next matching API call fails), s.premium=false, s.expireAccess(),
//        s.rotate (refresh returns a new refresh token and kills the old one), s.down (connection refused-like: socket destroyed),
//        s.delay (ms before every answer: a slow network), s.legacyContext (GET /me/player reports playlists as spotify:user:<owner>:playlist:<id>).
const art=id=>[{url:`https://i.scdn.co/image/${id}640`,width:640},{url:`https://i.scdn.co/image/${id}300`,width:300},{url:`https://i.scdn.co/image/${id}64`,width:64}];
const T=(id,name,artist,album,ms=200000)=>({id,name,uri:'spotify:track:'+id,type:'track',duration_ms:ms,artists:[{name:artist}],album:{name:album,images:art(id)}});
export const TRACKS=[T('t1','Fly Eagles Fly','Philadelphia Eagles Band','Fight Songs'),T('t2','Bohemian Rhapsody','Queen','A Night at the Opera',354000),T('t3','Clair de Lune','Debussy','Suite bergamasque'),
  T('t4','Eye of the Tiger','Survivor','Eye of the Tiger'),T('t5','Stronger','Kanye West','Graduation'),T('t6','<img src=x onerror=alert(1)>','<b>Evil</b> Band','<script>x()</script>'),T('t7','Weightless','Marconi Union','Weightless')];
export const CLIENT='0123456789abcdef0123456789abcdef';
export function startMockSpotify(){
  const byUri=new Map(TRACKS.map(t=>[t.uri,t]));
  const s={access:new Set(),refresh:new Set(),codes:new Map(),calls:[],tokenCalls:[],fail:[],noop:false,premium:true,rotate:true,down:false,delay:0,legacyContext:false,n:0,
    devices:[{id:'d-phone',name:'Pixel 8',type:'Smartphone',volume_percent:60},{id:'d-echo',name:"Mark's Room Echo",type:'Speaker',volume_percent:40},{id:'d-tv',name:'Living Room TV',type:'TV',volume_percent:20},
      {id:'d-kitchen',name:'Kitchen',type:'Speaker',volume_percent:50},{id:'d-car',name:'Car',type:'Automobile',volume_percent:30,is_restricted:true}],
    active:null,playing:false,queue:[],qi:0,context:null,progress:0,shuffle:false,repeat:'off',
    myPlaylists:[{id:'pw',name:'Workout Mix',uri:'spotify:playlist:pw',owner:{id:'mark'},tracks:['t4','t5']},{id:'ps',name:'Sunday Morning',uri:'spotify:playlist:ps',owner:{id:'mark'},tracks:['t3']}],
    publicPlaylists:[{id:'pr1',name:'Relaxing Piano',uri:'spotify:playlist:pr1',owner:{id:'spotify'},tracks:['t3']},{id:'pr2',name:'relaxing acoustic evening',uri:'spotify:playlist:pr2',owner:{id:'someone'},tracks:['t7','t3']},{id:'pu',name:'Upbeat Hits',uri:'spotify:playlist:pu',owner:{id:'dj'},tracks:['t5','t4']}],
    albums:[{id:'a1',name:'A Night at the Opera',uri:'spotify:album:a1',tracks:['t2']}],artists:[{id:'ar1',name:'Queen',uri:'spotify:artist:ar1',tracks:['t2']}],
    liked:['spotify:track:t2','spotify:track:t7'],
    expireAccess(){ s.access.clear(); },
    addCode(code,{challenge,redirect,client_id=CLIENT}){ s.codes.set(code,{challenge,redirect,client_id}); },
    get item(){ return s.active&&s.queue.length?byUri.get(s.queue[s.qi])||null:null; },
    setPlaying(uri,dev='d-phone'){ s.active=dev; s.queue=[uri]; s.qi=0; s.playing=true; s.progress=30000; s.context=null; }};
  const issue=()=>{ const n=++s.n, at='at'+n, rt='rt'+n; s.access.add(at); s.refresh.add(rt); return {at,rt}; };
  const later=f=>s.delay?setTimeout(f,s.delay):f();
  const srv=http.createServer((req,res)=>{ let body=''; req.on('data',d=>body+=d); req.on('end',()=>later(()=>{
    if(s.down){ req.socket.destroy(); return; }
    const send=(code,obj)=>{ res.writeHead(code,{'Content-Type':'application/json'}); res.end(code===204||obj===undefined?'':JSON.stringify(obj)); };
    const u=new URL(req.url,'http://x'), q=Object.fromEntries(u.searchParams), p=u.pathname;
    if(p==='/api/token'){ const f=Object.fromEntries(new URLSearchParams(body)); s.tokenCalls.push(f); if(req.headers['content-type']!=='application/x-www-form-urlencoded') return send(400,{error:'invalid_request'});
      if(f.grant_type==='authorization_code'){ const c=s.codes.get(f.code); s.codes.delete(f.code);
        if(!c||c.client_id!==f.client_id||c.redirect!==f.redirect_uri) return send(400,{error:'invalid_grant',error_description:'Invalid authorization code'});
        if(createHash('sha256').update(f.code_verifier||'').digest('base64url')!==c.challenge) return send(400,{error:'invalid_grant',error_description:'code_verifier was incorrect'});
        const {at,rt}=issue(); return send(200,{access_token:at,token_type:'Bearer',expires_in:3600,refresh_token:rt,scope:'user-read-playback-state user-read-currently-playing user-modify-playback-state playlist-read-private user-library-read'}); }
      if(f.grant_type==='refresh_token'){ if(f.client_id!==CLIENT||!s.refresh.has(f.refresh_token)) return send(400,{error:'invalid_grant',error_description:'Refresh token revoked'});
        const n=++s.n, at='at'+n; s.access.add(at); if(s.rotate){ s.refresh.delete(f.refresh_token); s.refresh.add('rt'+n); return send(200,{access_token:at,expires_in:3600,refresh_token:'rt'+n}); } return send(200,{access_token:at,expires_in:3600}); }
      return send(400,{error:'unsupported_grant_type'}); }
    const tok=(req.headers.authorization||'').replace(/^Bearer /,'');
    if(!s.access.has(tok)) return send(401,{error:{status:401,message:'The access token expired'}});
    const path=p.replace(/^\/v1/,''); s.calls.push({method:req.method,path,query:q,body:body?JSON.parse(body):null});
    const fi=s.fail.findIndex(x=>!x.path||x.path===path); if(fi>=0){ const x=s.fail.splice(fi,1)[0]; return send(x.status,x.body); }
    const dev=id=>s.devices.find(d=>d.id===id), mut=req.method!=='GET';
    if(mut&&path.startsWith('/me/player')&&!s.premium) return send(403,{error:{status:403,message:'Player command failed: Premium required',reason:'PREMIUM_REQUIRED'}});
    const noDev=()=>send(404,{error:{status:404,message:'Player command failed: No active device found',reason:'NO_ACTIVE_DEVICE'}});
    if(path==='/me') return send(200,{id:'mark',display_name:'Mark'});
    if(path==='/me/player'&&req.method==='GET'){ if(!s.active) return send(204); const d=dev(s.active), it=s.item;
      return send(200,{device:{...d,is_active:true,is_restricted:!!d.is_restricted,supports_volume:true},is_playing:s.playing,item:it,progress_ms:s.progress,context:s.context?{uri:s.legacyContext?s.context.replace(/^spotify:playlist:/,'spotify:user:mark:playlist:'):s.context}:null,shuffle_state:s.shuffle,repeat_state:s.repeat,currently_playing_type:'track'}); }
    if(path==='/me/player/devices') return send(200,{devices:s.devices.map(d=>({...d,is_active:d.id===s.active,is_restricted:!!d.is_restricted,supports_volume:true}))});
    if(path==='/me/player/play'){ const id=q.device_id||s.active; if(!id) return noDev(); if(dev(id)?.is_restricted) return send(403,{error:{status:403,message:'Restricted device'}}); if(s.noop) return send(204);
      const j=body?JSON.parse(body):null;
      if(j?.context_uri){ const c=[...s.myPlaylists,...s.publicPlaylists,...s.albums,...s.artists].find(x=>x.uri===j.context_uri); if(!c) return send(404,{error:{status:404,message:'Context not found'}}); s.queue=c.tracks.map(t=>'spotify:track:'+t); s.qi=0; s.context=c.uri; s.progress=0; }
      else if(j?.uris){ s.queue=j.uris; s.qi=0; s.context=null; s.progress=0; }
      else if(!s.queue.length) return send(404,{error:{status:404,message:'Nothing to resume'}});
      s.active=id; s.playing=true; return send(204); }
    if(path==='/me/player/pause'){ if(!s.active) return noDev(); if(!s.noop) s.playing=false; return send(204); }
    if(path==='/me/player/next'||path==='/me/player/previous'){ if(!s.active) return noDev(); if(!s.noop){ s.qi=Math.max(0,Math.min(s.queue.length-1,s.qi+(path.endsWith('next')?1:-1))); s.progress=0; } return send(204); }
    if(path==='/me/player/volume'){ const d=dev(q.device_id||s.active); if(!d) return noDev(); if(!s.noop) d.volume_percent=+q.volume_percent; return send(204); }
    if(path==='/me/player/shuffle'){ if(!s.active) return noDev(); if(!s.noop) s.shuffle=q.state==='true'; return send(204); }
    if(path==='/me/player/repeat'){ if(!s.active) return noDev(); if(!s.noop) s.repeat=q.state; return send(204); }
    if(path==='/me/player'&&req.method==='PUT'){ const j=JSON.parse(body||'{}'); if(!Array.isArray(j.device_ids)||j.device_ids.length!==1) return send(400,{error:{status:400,message:'exactly one device id'}}); const d=dev(j.device_ids[0]); if(!d) return send(404,{error:{status:404,message:'Device not found'}});
      if(!s.noop){ s.active=d.id; if(j.play===true) s.playing=true; } return send(204); }
    if(path==='/me/tracks') return send(200,{items:s.liked.slice(0,+q.limit||20).map(uri=>({track:byUri.get(uri)}))});
    if(path==='/me/playlists') return send(200,{items:[...s.myPlaylists,null].map(x=>x&&{id:x.id,name:x.name,uri:x.uri,owner:x.owner})});
    if(path==='/search'){ if(+q.limit>10) return send(400,{error:{status:400,message:'Invalid limit'}}); const w=String(q.q||'').toLowerCase().split(/\s+/).filter(Boolean), hit=n=>w.some(x=>n.toLowerCase().includes(x));
      if(q.type==='track') return send(200,{tracks:{items:TRACKS.filter(t=>hit(t.name+' '+t.artists[0].name)).slice(0,+q.limit||5)}});
      if(q.type==='playlist') return send(200,{playlists:{items:[null,...[...s.publicPlaylists].filter(x=>hit(x.name))].slice(0,+q.limit||5).map(x=>x&&{id:x.id,name:x.name,uri:x.uri,owner:x.owner})}});
      if(q.type==='album') return send(200,{albums:{items:s.albums.filter(x=>hit(x.name))}}); if(q.type==='artist') return send(200,{artists:{items:s.artists.filter(x=>hit(x.name))}}); }
    send(404,{error:{status:404,message:'no route '+path}});
  })); });
  srv.unref(); return new Promise(r=>srv.listen(0,'127.0.0.1',()=>{ const url=`http://127.0.0.1:${srv.address().port}`; s.url=url; s.api=url+'/v1'; s.accounts=url; s.stop=()=>new Promise(k=>{ srv.closeAllConnections?.(); srv.close(()=>k()); }); r(s); }));
}
