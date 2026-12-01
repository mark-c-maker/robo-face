import http from 'node:http'; import {createHash} from 'node:crypto';
// A small fake Home Assistant that speaks the same REST endpoints LOOI uses. Lights really change state (except the "stuck" one).
// v5: OAuth (/auth/token code + refresh grants with PKCE S256, /auth/revoke and the older /auth/token action=revoke) and, with {extra:true},
// speakers (one that ignores commands, one unavailable), an automation and an unavailable light.
export const TOKEN='test-token';
const b64url=b=>b.toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function startMockHA(opts={}){
  const S=new Map(), calls=[], auth=[], tokens=new Set([TOKEN]), refresh=new Map(), codes=new Map(); let n=0;
  const L=(id,name,modes,o={})=>S.set(id,{entity_id:id,state:o.state||'off',attributes:{friendly_name:name,supported_color_modes:modes,...(o.on?{brightness:o.b||255}:{})},_room:o.room||''});
  L('light.bedroom_ceiling','Bedroom Ceiling',['color_temp','hs'],{room:'Bedroom',state:'on',on:1,b:255});
  L('light.bedroom_lamp','Bedroom Lamp',['brightness'],{room:'Bedroom'});
  L('light.desk','Desk Lights',['rgb'],{room:'Office',state:'on',on:1,b:128});
  L('light.stuck','Stuck Light',['brightness'],{room:'Hall'});
  L('light.hall_plain','Hall Plain',['onoff'],{room:'Hall'});
  L('switch.xmas','Christmas Tree',[],{});
  S.set('scene.cozy',{entity_id:'scene.cozy',state:'2026-01-01T00:00:00+00:00',attributes:{friendly_name:'Cozy Evening'},_room:''});
  S.set('script.goodnight',{entity_id:'script.goodnight',state:'off',attributes:{friendly_name:'Goodnight'},_room:''});
  S.set('lock.front_door',{entity_id:'lock.front_door',state:'locked',attributes:{friendly_name:'Front Door'},_room:''});
  S.set('cover.garage',{entity_id:'cover.garage',state:'closed',attributes:{friendly_name:'Garage Door'},_room:''});
  if(opts.extra){
    const FULL=1|4|8|32|1024|4096|16384;
    S.set('media_player.kitchen',{entity_id:'media_player.kitchen',state:'playing',attributes:{friendly_name:'Kitchen Speaker',volume_level:.3,is_volume_muted:false,media_title:'Song A',media_artist:'Band',media_content_id:'track-1',app_name:'Spotify',supported_features:FULL},_room:'Kitchen'});
    S.set('media_player.bedroom_echo',{entity_id:'media_player.bedroom_echo',state:'idle',attributes:{friendly_name:'Bedroom Echo',volume_level:.5,is_volume_muted:false,supported_features:FULL},_room:'Bedroom',_stuck:true});
    S.set('media_player.den_nest',{entity_id:'media_player.den_nest',state:'unavailable',attributes:{friendly_name:'Den Nest',restored:true,supported_features:FULL},_room:'Den'});
    S.set('automation.morning',{entity_id:'automation.morning',state:'on',attributes:{friendly_name:'Morning Routine',last_triggered:null},_room:''});
    S.set('light.porch',{entity_id:'light.porch',state:'unavailable',attributes:{friendly_name:'Porch Light',supported_color_modes:['brightness']},_room:'Outside'});
  }
  const pub=s=>{ const {_room,_stuck,...r}=s; return r; };
  const revoke=t=>{ const x=refresh.get(t); if(x){ x.access.forEach(a=>tokens.delete(a)); refresh.delete(t); } };
  const srv=http.createServer((req,res)=>{
    let body=''; req.on('data',d=>body+=d); req.on('end',()=>{
      const send=(code,obj,text)=>{ res.writeHead(code,{'Content-Type':text?'text/plain':'application/json'}); res.end(text??JSON.stringify(obj)); };
      const u=req.url;
      if(u.startsWith('/auth/')){ // HA's OAuth endpoints: no Authorization header, form-encoded
        const f=Object.fromEntries(new URLSearchParams(body)); auth.push({path:u,form:f,type:req.headers['content-type']});
        if(u==='/auth/revoke'&&!srv.oldRevoke){ revoke(f.token); return send(200,{}); }
        if(u!=='/auth/token') return send(404,{message:'no route'});
        if(f.action==='revoke'){ revoke(f.token); return send(200,{}); }
        if(f.grant_type==='authorization_code'){ const c=codes.get(f.code); codes.delete(f.code);
          if(!c||c.client_id!==f.client_id) return send(400,{error:'invalid_request',error_description:'Invalid code'});
          if(c.challenge&&b64url(createHash('sha256').update(f.code_verifier||'').digest())!==c.challenge) return send(400,{error:'invalid_request',error_description:'Invalid code verifier'});
          const a='acc-'+(++n), r='ref-'+n; tokens.add(a); refresh.set(r,{client_id:f.client_id,access:new Set([a])});
          return send(200,{access_token:a,expires_in:1800,refresh_token:r,token_type:'Bearer'}); }
        if(f.grant_type==='refresh_token'){ const x=refresh.get(f.refresh_token); if(!x||x.client_id!==f.client_id) return send(400,{error:'invalid_grant'});
          const a='acc-'+(++n); tokens.add(a); x.access.add(a); return send(200,{access_token:a,expires_in:1800,token_type:'Bearer'}); }
        return send(400,{error:'unsupported_grant_type'});
      }
      if(!tokens.has(String(req.headers.authorization||'').replace(/^Bearer /,''))) return send(401,{message:'Unauthorized'});
      const j=body?JSON.parse(body):{};
      if(u==='/api/') return send(200,{message:'API running.'});
      if(u==='/api/states') return send(200,[...S.values()].map(pub));
      let m; if(m=u.match(/^\/api\/states\/(.+)$/)){ const s=S.get(decodeURIComponent(m[1])); return s?send(200,pub(s)):send(404,{message:'not found'}); }
      if(u==='/api/template'){ if(srv.nonAdmin) return send(401,{message:'Unauthorized'}); srv.templates=(srv.templates||0)+1; } // admin-only in real HA
      if(u==='/api/template') return send(200,null,[...S.values()].map(s=>s.entity_id+'|'+(s._room||'None')).join('\n')+'\n');
      if(m=u.match(/^\/api\/services\/(\w+)\/(\w+)$/)){
        const [,dom,svc]=m; calls.push({dom,svc,data:j}); if(srv.failServices) return send(500,{message:'boom'});
        const ids=[].concat(j.entity_id||[]);
        for(const id of ids){ const s=S.get(id); if(!s||id==='light.stuck'||s._stuck||s.state==='unavailable') continue; const a=s.attributes;
          if(dom==='media_player'){ if(svc==='volume_set') a.volume_level=j.volume_level; else if(svc==='volume_mute') a.is_volume_muted=!!j.is_volume_muted;
            else if(svc==='media_pause') s.state='paused'; else if(svc==='media_play'){ if(a.media_title) s.state='playing'; } else if(svc==='media_stop') s.state='idle';
            else if(svc==='media_next_track'){ a.media_title='Song B'; a.media_content_id='track-2'; } continue; }
          if(dom==='automation'&&svc==='trigger'){ if(!srv.ignoreTrigger) a.last_triggered=new Date(Date.now()+calls.length).toISOString(); continue; }
          if(dom==='scene'&&svc==='turn_on'){ s.state=new Date().toISOString(); continue; }
          if(svc==='turn_off'){ s.state='off'; delete s.attributes.brightness; continue; }
          if(svc==='turn_on'){ s.state='on';
            if(j.brightness_pct!=null) a.brightness=Math.round(j.brightness_pct*2.55); else if(j.brightness_step_pct!=null) a.brightness=Math.max(1,Math.min(255,Math.round((a.brightness??128)+j.brightness_step_pct*2.55))); else a.brightness??=255;
            if(j.rgb_color) a.rgb_color=j.rgb_color; } }
        return send(200,[]);
      }
      send(404,{message:'no route'});
    });
  });
  srv.unref(); return new Promise(res=>srv.listen(0,'127.0.0.1',()=>res({url:`http://127.0.0.1:${srv.address().port}`,calls,auth,tokens,refresh,S,srv,
    grant:(code,client_id,challenge)=>codes.set(code,{client_id,challenge}), // what HA's login page does: remember which client + PKCE challenge a code belongs to
    expire:t=>tokens.delete(t),
    close:()=>srv.close(),stop:()=>new Promise(r=>srv.close(r))})));
}
