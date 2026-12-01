// v5 Home Assistant upgrade: OAuth sign-in, speakers, automations, device status, Home tab, "nobody around" lights offer.
// Mocked: Home Assistant (tests/mockha.js, a real local HTTP server speaking HA's REST + OAuth endpoints), the browser location/session,
// the arbiter, env and timers. These prove LOOI's logic, not the live HA (CORS, the real login page, Cast/Alexa behaviour are not exercised).
import test from 'node:test'; import assert from 'node:assert/strict'; import {JSDOM} from 'jsdom';
import {rig5} from './rig5.js'; import {startMockHA,TOKEN} from './mockha.js';
import {installHomeAssistant,createHomeAssistant,handleHaRedirect,authorizeUrl,appUrl,pkceChallenge,mediaCheck,HAClient,SETUP_TIPS} from '../js/plugins/homeassistant.js';
import {installHomeTab,stateText} from '../js/ui/home.js';
import {TAP} from '../js/plugins/manager.js';

const LOC={origin:'https://me.github.io',pathname:'/robo-face/index.html',href:'https://me.github.io/robo-face/index.html'}, APP='https://me.github.io/robo-face/';
const fakeSession=()=>{ const m=new Map(); return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m}; };
async function setup({oauth=false,token=true,extra=true,F:extraF={},...o}={}){
  const ha=await startMockHA({extra}), r=await rig5(), navs=[], offers=[], toasts=[], session=fakeSession(); let t=1.7e12;
  const env={camera:()=>false,personVisible:()=>false,toast:(m,a)=>toasts.push({m,a}),mode:()=>'awake',muted:()=>false};
  const arbiter={offer:x=>{ offers.push(x); return {action:'speak'}; },cancel:()=>0};
  const F={pm:r.pm,env,arbiter,now:()=>t,...extraF};
  const inst=installHomeAssistant(F,{session,nav:u=>navs.push(u),loc:LOC,watch:false,...o});
  await r.pm.setConfig('homeassistant',{url:ha.url});
  if(token&&!oauth){ r.pm.secrets.set('homeassistant.token',TOKEN); const c=await r.pm.connect('homeassistant'); assert.equal(c.ok,true,JSON.stringify(c)); }
  return {ha,r,F,env,inst,navs,offers,toasts,session,api:inst.api,pm:r.pm,tools:r.tools,asked:r.asked,adv:ms=>{ t+=ms; },get now(){ return t; }};
}
const run=(x,n,a)=>x.tools.run(n,a);
const enable=async(x,...ids)=>{ for(const id of ids) await x.api.setDevice(id,{enabled:true}); };
// full browser-style sign-in against the mock: Connect -> redirect -> HA login (mock grants a code) -> back with ?code&state
async function signIn(x){
  const c=await x.pm.connect('homeassistant'); assert.equal(c.redirecting,true); const u=new URL(x.navs.at(-1));
  x.ha.grant('code-1',u.searchParams.get('client_id'),u.searchParams.get('code_challenge'));
  const hist={state:null,replaced:[],replaceState(s,_,url){ this.replaced.push(url); }};
  const r=await handleHaRedirect(x.F,{search:`?code=code-1&state=${encodeURIComponent(u.searchParams.get('state'))}`,hist,toast:m=>x.toasts.push({m})});
  return {r,hist,u};
}

test('OAuth URL: client_id and redirect_uri are this page (index.html stripped), state starts ha:, PKCE S256 challenge matches the stored verifier',async()=>{
  assert.equal(appUrl(LOC),APP); assert.equal(appUrl({origin:'https://a.b',pathname:'/x/'}),'https://a.b/x/');
  const u=new URL(authorizeUrl({haUrl:'https://home.example.com/',clientId:APP,state:'ha:abc',challenge:'CH'}));
  assert.equal(u.origin+u.pathname,'https://home.example.com/auth/authorize'); assert.equal(u.searchParams.get('client_id'),APP); assert.equal(u.searchParams.get('redirect_uri'),APP);
  assert.equal(u.searchParams.get('response_type'),'code'); assert.equal(u.searchParams.get('code_challenge_method'),'S256');
  const x=await setup({oauth:true}); const c=await x.pm.connect('homeassistant'); assert.equal(c.ok,false); assert.equal(c.redirecting,true,'no credentials -> HA sign-in, no token needed');
  const nav=new URL(x.navs[0]); assert.equal(nav.origin,x.ha.url); assert.equal(nav.pathname,'/auth/authorize'); assert.match(nav.searchParams.get('state'),/^ha:[\w.~-]{24}$/);
  const saved=JSON.parse(x.session.getItem('looi5.ha.oauth')); assert.equal(saved.state,nav.searchParams.get('state')); assert.equal(saved.clientId,APP);
  assert.equal(await pkceChallenge(saved.verifier),nav.searchParams.get('code_challenge')); assert.ok(saved.verifier.length>=43);
  await x.pm.setConfig('homeassistant',{url:'ftp://nope'}); assert.equal((await x.api.signIn('ftp://nope')).ok,false);
  await x.ha.stop();
});

test('OAuth redirect: state is checked, code exchanged (form POST with verifier), only the refresh token is stored, code removed from the address bar, connect works',async()=>{
  const x=await setup({oauth:true}); x.pm.secrets.set('homeassistant.token',TOKEN);
  // not ours -> ignored entirely
  assert.equal((await handleHaRedirect(x.F,{search:'?code=1&state=spotify:abc'})).handled,false);
  const c=await x.pm.connect('homeassistant'); assert.equal(c.ok,true,'a token is present, so Connect uses it'); assert.equal(x.navs.length,0); // token path still works
  x.pm.secrets.del('homeassistant.token'); await x.pm.connect('homeassistant'); const u=new URL(x.navs.at(-1)), st=u.searchParams.get('state');
  // forged / stale state -> refused, no token request, and it does not cancel the real sign-in in progress
  let r=await handleHaRedirect(x.F,{search:'?code=zzz&state=ha:forged',hist:{replaceState(){}},toast(){}}); assert.equal(r.ok,false); assert.match(r.error,/couldn't be verified/); assert.equal(x.ha.auth.length,0);
  assert.equal(JSON.parse(x.session.getItem('looi5.ha.oauth')).state,st);
  x.pm.secrets.set('homeassistant.token','old-long-lived'); // pasted earlier; the sign-in should replace it
  x.ha.grant('code-1',u.searchParams.get('client_id'),u.searchParams.get('code_challenge'));
  const hist={state:null,replaced:[],replaceState(s,_,url){ this.replaced.push(url); }};
  const ok=await handleHaRedirect(x.F,{search:`?code=code-1&state=${encodeURIComponent(st)}`,hist,toast:m=>x.toasts.push({m})});
  assert.equal(ok.ok,true,JSON.stringify(ok)); assert.deepEqual(hist.replaced,['/robo-face/index.html'],'code and state are stripped from the URL');
  const ex=x.ha.auth.find(a=>a.form.grant_type==='authorization_code'); assert.equal(ex.type,'application/x-www-form-urlencoded'); assert.equal(ex.form.client_id,APP); assert.ok(ex.form.code_verifier);
  assert.ok(x.pm.secrets.get('homeassistant.refresh').startsWith('ref-')); assert.equal(x.pm.secrets.has('homeassistant.token'),false,'the sign-in replaces a pasted token');
  assert.ok(!JSON.stringify(x.pm.conf('homeassistant')).includes('acc-'),'the access token is never persisted');
  assert.equal(x.pm.status('homeassistant').state,'connected'); assert.match(x.pm.status('homeassistant').detail,/signed in/); assert.match(x.toasts.at(-1).m,/connected/);
  const l=await run(x,'lights_control',{target:'desk',action:'off'}); assert.equal(l.ok,true,JSON.stringify(l)); assert.equal(x.ha.S.get('light.desk').state,'off');
  // replay of the same code (single use) fails
  r=await handleHaRedirect(x.F,{search:'?code=code-1&state='+encodeURIComponent(u.searchParams.get('state')),hist:{replaceState(){}},toast(){}}); assert.equal(r.ok,false);
  await x.ha.stop();
});

test('OAuth refresh: expired access token (time) and a 401 both renew with the refresh token; a revoked refresh token means sign in again',async()=>{
  const x=await setup({oauth:true}); await signIn(x); const grants=()=>x.ha.auth.filter(a=>a.form.grant_type==='refresh_token').length;
  x.adv(31*60000); assert.equal((await run(x,'lights_status',{})).ok,true); assert.equal(grants(),1,'expired by time -> refreshed before the call');
  for(const t of [...x.ha.tokens]) if(t.startsWith('acc-')) x.ha.expire(t); // HA forgot the access token early
  assert.equal((await run(x,'lights_status',{})).ok,true); assert.equal(grants(),2,'401 -> one refresh and retry');
  assert.equal(x.ha.auth.filter(a=>a.form.grant_type==='refresh_token').at(-1).form.client_id,APP,'same client_id as at sign-in');
  x.ha.refresh.clear(); for(const t of [...x.ha.tokens]) if(t.startsWith('acc-')) x.ha.expire(t); // revoked in HA (or 90 days unused)
  const r=await run(x,'lights_status',{}); assert.equal(r.ok,false); assert.equal(x.pm.secrets.has('homeassistant.refresh'),false);
  assert.equal(x.pm.status('homeassistant').state,'needs-signin'); const again=await x.pm.connect('homeassistant'); assert.equal(again.redirecting,true,'Connect starts a fresh sign-in');
  await x.ha.stop();
});

test('disconnect revokes the refresh token at HA and erases it; falls back to the older /auth/token action=revoke; long-lived token mode just erases',async()=>{
  let x=await setup({oauth:true}); await signIn(x); const rt=x.pm.secrets.get('homeassistant.refresh');
  await x.pm.disconnect('homeassistant'); const rv=x.ha.auth.find(a=>a.path==='/auth/revoke'); assert.equal(rv.form.token,rt); assert.equal(x.ha.refresh.has(rt),false,'HA forgot the sign-in');
  assert.equal(x.pm.secrets.has('homeassistant.refresh'),false); assert.equal(x.pm.status('homeassistant').state,'disconnected'); assert.ok(x.pm.acts.some(a=>/revoked at HA/.test(a.text)));
  await x.ha.stop();
  x=await setup({oauth:true}); await signIn(x); x.ha.srv.oldRevoke=true; const rt2=x.pm.secrets.get('homeassistant.refresh'); await x.pm.disconnect('homeassistant');
  const old=x.ha.auth.find(a=>a.path==='/auth/token'&&a.form.action==='revoke'); assert.equal(old.form.token,rt2); assert.equal(x.ha.refresh.has(rt2),false); await x.ha.stop();
  x=await setup(); await x.pm.disconnect('homeassistant'); assert.equal(x.ha.auth.length,0,'nothing to revoke for a long-lived token'); assert.equal(x.pm.secrets.has('homeassistant.token'),false);
  assert.ok(x.pm.acts.some(a=>/delete long-lived tokens in your HA profile/.test(a.text))); await x.ha.stop();
});

test('speakers: need enabling + the media.control permission (off by default); volume is verified by read-back; a speaker that ignores the command is FAILED',async()=>{
  const x=await setup(); assert.equal(x.pm.conf('homeassistant').perms['media.control'],false);
  let s=await run(x,'speaker_control',{target:'kitchen',action:'volume',value:45}); assert.equal(s.needs,'permission');
  await x.pm.setPerm('homeassistant','media.control',true); s=await run(x,'speaker_control',{target:'kitchen',action:'volume',value:45}); assert.equal(s.ok,false); assert.match(s.error,/enabled/);
  await enable(x,'media_player.kitchen','media_player.bedroom_echo','media_player.den_nest');
  s=await run(x,'speaker_control',{target:'kitchen speaker',action:'volume',value:45}); assert.equal(s.ok,true,JSON.stringify(s)); assert.equal(x.ha.S.get('media_player.kitchen').attributes.volume_level,.45); assert.equal(s.speakers[0].volume_pct,45);
  assert.deepEqual(x.ha.calls.at(-1),{dom:'media_player',svc:'volume_set',data:{entity_id:'media_player.kitchen',volume_level:.45}});
  s=await run(x,'speaker_control',{target:'kitchen',action:'volume_up'}); assert.equal(s.ok,true); assert.equal(s.speakers[0].volume_pct,55);
  s=await run(x,'speaker_control',{target:'bedroom echo',action:'volume',value:20}); assert.equal(s.ok,false,'HA accepted it but the volume never changed'); assert.match(s.failed[0].problem,/volume is 50% not 20%/); assert.match(s.error,/did not confirm.*Bedroom Echo/);
  const n=x.ha.calls.length; s=await run(x,'speaker_control',{target:'den nest',action:'pause'}); assert.equal(s.ok,false); assert.match(s.error,/unavailable/); assert.equal(x.ha.calls.length,n,'nothing sent to an unavailable speaker');
  s=await run(x,'speaker_control',{target:'kitchen',action:'mute'}); assert.equal(s.ok,true); assert.equal(x.ha.S.get('media_player.kitchen').attributes.is_volume_muted,true);
  s=await run(x,'speaker_control',{target:'kitchen',action:'unmute'}); assert.equal(s.ok,true);
  s=await run(x,'speaker_control',{target:'kitchen',action:'next'}); assert.equal(s.ok,true); assert.equal(s.speakers[0].playing,'Song B');
  s=await run(x,'speaker_control',{target:'kitchen',action:'pause'}); assert.equal(s.ok,true); assert.equal(x.ha.S.get('media_player.kitchen').state,'paused');
  s=await run(x,'speaker_control',{target:'kitchen',action:'pause'}); assert.equal(s.ok,false); assert.match(s.error,/nothing is playing/);
  s=await run(x,'speaker_control',{target:'kitchen',action:'play'}); assert.equal(s.ok,true); assert.equal(x.ha.S.get('media_player.kitchen').state,'playing');
  s=await run(x,'speaker_control',{target:'bedroom echo',action:'play'}); assert.equal(s.ok,false,'nothing to resume -> not claimed'); assert.match(s.failed[0].problem,/is idle/);
  s=await run(x,'speaker_control',{action:'pause'}); assert.equal(s.ok,false); assert.match(s.error,/Which speaker/);
  assert.equal((await run(x,'speaker_control',{target:'kitchen',action:'volume',value:'loud'})).ok,false,'schema rejects a string');
  // loud: the AI must ask; a tap on the Home tab slider is already the user's own action
  x.asked.length=0; x.tools.confirmFn=async q=>{ x.asked.push(q); return false; };
  s=await run(x,'speaker_control',{target:'kitchen',action:'volume',value:95}); assert.equal(s.denied,true); assert.match(x.asked[0],/very loud/);
  s=await x.api.act('speaker_control',{target:'media_player.kitchen',action:'volume',value:95}); assert.equal(s.ok,true); assert.equal(x.asked.length,1);
  assert.ok((await x.r.actionlog.recent()).some(e=>e.tool==='speaker_control'&&e.source==='home-tab'),'tab taps are in the action log');
  // only whitelisted media/automation services can ever be sent
  const cl=new HAClient({url:x.ha.url,token:TOKEN}); assert.match((await cl.service('media_player','play_media',{})).error,/not allowed/); assert.match((await cl.service('automation','turn_off',{})).error,/not allowed/);
  await x.ha.stop();
});

test('mediaCheck(): volume, mute, state and track change expectations',()=>{
  const st=(state,a={})=>({state,attributes:a});
  assert.equal(mediaCheck(st('playing',{volume_level:.4}),{vol:40}),null); assert.match(mediaCheck(st('playing',{volume_level:.5}),{vol:20}),/50% not 20%/);
  assert.match(mediaCheck(st('off'),{vol:20}),/did not report/); assert.match(mediaCheck(st('unavailable'),{}),/unavailable/); assert.match(mediaCheck(null,{}),/no state/);
  assert.equal(mediaCheck(st('paused'),{states:['paused','idle']}),null); assert.match(mediaCheck(st('playing'),{states:['paused']}),/is playing/);
  assert.match(mediaCheck(st('playing',{media_content_id:'a'}),{changedFrom:'a'}),/did not change/); assert.match(mediaCheck(st('playing',{is_volume_muted:false}),{muted:true}),/not muted/);
});

test('device_status: any enabled device incl. speaker volume and what is playing; unavailable devices are reported as unavailable',async()=>{
  const x=await setup(); await enable(x,'media_player.kitchen','light.porch','switch.xmas');
  let s=await run(x,'device_status',{}); assert.equal(s.ok,true); const by=n=>s.devices.find(d=>d.name===n);
  assert.equal(by('Porch Light').state,'unavailable'); assert.match(s.summary,/1 unavailable/); assert.equal(by('Kitchen Speaker').volume_pct,30); assert.deepEqual(by('Kitchen Speaker').playing,{title:'Song A',artist:'Band',app:'Spotify'});
  assert.equal(by('Desk Lights').brightness_pct,50); assert.equal(by('Christmas Tree').state,'off'); assert.ok(!s.devices.some(d=>/Front Door|Garage|Bedroom Echo/.test(d.name)),'locks never, disabled devices not listed');
  s=await run(x,'device_status',{target:'porch'}); assert.equal(s.devices.length,1); assert.equal(s.devices[0].state,'unavailable');
  const l=await run(x,'lights_control',{target:'porch',action:'on'}); assert.equal(l.ok,false); assert.match(l.error,/unavailable/);
  assert.equal((await run(x,'device_status',{target:'garage door'})).ok,false); await x.ha.stop();
});

test('automations: need enabling + permission (off by default), a TAP-only confirmation every time; denial sends nothing; run() refuses anything not approved',async()=>{
  const x=await setup(); assert.equal(x.pm.conf('homeassistant').perms['automations.run'],false);
  let a=await run(x,'automation_trigger',{name:'morning routine'}); assert.equal(a.needs,'permission');
  await x.pm.setPerm('homeassistant','automations.run',true); a=await run(x,'automation_trigger',{name:'morning routine'}); assert.equal(a.ok,false); assert.match(a.error,/Automations must be enabled/);
  await enable(x,'automation.morning'); x.asked.length=0; x.tools.confirmFn=async q=>{ x.asked.push(q); return false; };
  a=await run(x,'automation_trigger',{name:'morning routine'}); assert.equal(a.denied,true); assert.ok(x.asked[0].startsWith(TAP),'tap-only, voice "yes" cannot approve'); assert.match(x.asked[0],/"Morning Routine"/);
  assert.ok(!x.ha.calls.some(c=>c.dom==='automation'),'denied -> never sent');
  x.tools.confirmFn=async q=>{ x.asked.push(q); return true; };
  a=await run(x,'automation_trigger',{name:'morning routine'}); assert.equal(a.ok,true,JSON.stringify(a)); assert.equal(a.verified,true); assert.deepEqual(x.ha.calls.at(-1),{dom:'automation',svc:'trigger',data:{entity_id:'automation.morning'}});
  a=await x.api.act('automation_trigger',{name:'automation.morning'}); assert.equal(a.ok,true); assert.equal(x.asked.length,3,'the Home tab asks too');
  x.ha.srv.ignoreTrigger=true; a=await run(x,'automation_trigger',{name:'morning routine'}); assert.equal(a.ok,true); assert.equal(a.verified,false); assert.match(a.summary,/not confirmed/);
  const raw=x.inst.plugin.tools.find(t=>t.name==='automation_trigger'); const n=x.ha.calls.length; a=await raw.run({name:'morning routine'}); assert.equal(a.ok,false); assert.match(a.error,/not approved/); assert.equal(x.ha.calls.length,n);
  await x.ha.stop();
});

test('router: speaker and automation tools only load when the message is about them',async()=>{
  const x=await setup({token:false}); const names=t=>[...x.r.router.select(t).names];
  assert.ok(names('turn the kitchen speaker down').includes('speaker_control')); assert.ok(names('mute the nest').includes('speaker_control')); assert.ok(names('pause alexa').includes('speaker_control'));
  assert.ok(!names('turn on the bedroom lights').includes('speaker_control')); assert.ok(names('turn on the bedroom lights').includes('lights_control'));
  assert.ok(names('run my morning automation').includes('automation_trigger')); assert.ok(!names('hello there').includes('automation_trigger'));
  assert.ok(names('is the christmas tree still on?').includes('device_status'));
  const d=x.inst.plugin.tools.find(t=>t.name==='speaker_control').description; assert.ok(d.length<230); assert.match(d,/Cannot choose songs or start Spotify/);
  assert.ok(x.r.router.promptLine().length<700); await x.ha.stop();
});

test('nobody seen for 30 min with the camera on and lights on -> an OFFER (arbiter social .4 + Turn off button); nothing switches without the tap',async()=>{
  let cam=true, person=false; const x=await setup({F:{}}); x.env.camera=()=>cam; x.env.personVisible=()=>person;
  assert.equal(await x.inst.check(),null,'first look: camera just came on, start counting'); x.adv(29*60000); assert.equal(await x.inst.check(),null);
  x.adv(2*60000); const r=await x.inst.check(); assert.equal(r.action,'speak'); const o=x.offers[0]; assert.equal(o.cat,'social'); assert.equal(o.importance,.4); assert.match(o.text,/lights are still on/);
  assert.equal(x.ha.S.get('light.desk').state,'on','offer only'); assert.ok(!x.ha.calls.length); const t=x.toasts.at(-1); assert.match(t.m,/Nobody's been around for 31 min and 2 light/); assert.equal(t.a.label,'Turn off');
  x.adv(5*60000); assert.equal(await x.inst.check(),null,'once per absence'); assert.equal(x.offers.length,1);
  await t.a.fn(); assert.equal(x.ha.S.get('light.desk').state,'off'); assert.equal(x.ha.S.get('light.bedroom_ceiling').state,'off'); assert.match(x.toasts.at(-1).m,/Turned them off/);
  person=true; await x.inst.check(); person=false; x.ha.S.get('light.desk').state='on'; x.adv(31*60000); assert.ok(await x.inst.check(),'someone came back, then left again -> may offer again');
  cam=false; x.adv(60*60000); const n=x.offers.length; assert.equal(await x.inst.check(),null); cam=true; await x.inst.check(); x.adv(10*60000); assert.equal(await x.inst.check(),null,'camera time only'); assert.equal(x.offers.length,n);
  await x.pm.setPerm('homeassistant','lights.control',false); x.adv(40*60000); assert.equal(await x.inst.check(),null,'needs the permission'); await x.ha.stop();
});

test('presence watcher uses one slow timer, skips while hidden, and stops',async()=>{
  const q=[]; const timers={set:(f,ms)=>{ q.push({f,ms}); return q.length; },clear:id=>{ q[id-1].dead=true; }}; const doc={hidden:true};
  const x=await setup({watch:true,timers,doc,every:60000}); x.env.camera=()=>true; assert.equal(q.length,1); assert.equal(q[0].ms,60000);
  await q[0].f(); assert.equal(q.length,2,'re-armed'); assert.equal(x.inst.away.cam,false,'hidden page -> no work');
  x.inst.stop(); assert.equal(q[1].dead,true); await x.ha.stop();
});

// ---------- Home tab (jsdom) ----------
const dom=new JSDOM('<!doctype html><body></body>'), document=dom.window.document;
const h=(tag,props={},...kids)=>{ const e=document.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); } for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c))); return e; };
const mount=async R=>{ const box=document.createElement('div'); box.append(...[].concat(await R.home()).flat(Infinity).filter(Boolean)); return box; };
const tick=()=>new Promise(r=>setTimeout(r,5));

test('Home tab: rooms, controls per device type, unavailable greyed (not hidden), untrusted names as text; toggle/slider/swatch/scene/speaker go through api.act',async()=>{
  const acts=[]; const dev=(o)=>({room:'',state:'off',unavailable:false,modes:[],...o});
  const api={act:async(t,a)=>{ acts.push([t,a]); return {ok:true,summary:'done'}; },swatches:[['warm',null],['red',[255,0,0]]],url:()=>'',signIn:async()=>({ok:false,error:'x'}),
    dashboard:async()=>({ok:true,connected:true,at:Date.now(),hidden:3,rooms:[
      {room:'Bedroom',devices:[dev({id:'light.a',domain:'light',name:'<img src=x onerror="window.pwned=1">',state:'on',pct:40,canDim:true,canColor:true,canKelvin:true}),dev({id:'media_player.k',domain:'media_player',name:'Echo',state:'playing',vol:30,muted:false,title:'<b>Song</b>',artist:'Band'})]},
      {room:'Outside',devices:[dev({id:'light.p',domain:'light',name:'Porch Light',state:'unavailable',unavailable:true,canDim:true})]},
      {room:'',devices:[dev({id:'switch.x',domain:'switch',name:'Tree'}),dev({id:'scene.c',domain:'scene',name:'Cozy',state:'2026'}),dev({id:'automation.m',domain:'automation',name:'Morning',state:'on'})]}]})};
  const R={}, TABS=[['chat','Chat']]; let renders=0; const toasts=[];
  const ext={R,TABS,h,render:()=>{ renders++; },toast:m=>toasts.push(m)}; installHomeTab({ext},api,{}); installHomeTab({ext},api,{}); assert.deepEqual(TABS.map(t=>t[0]),['chat','home']);
  const box=await mount(R); assert.deepEqual([...box.querySelectorAll('.hm-room h4')].map(e=>e.textContent),['Bedroom','Outside','Other']);
  assert.equal(box.querySelectorAll('img,b,script').length,0); assert.ok(box.textContent.includes('<img src=x')); assert.ok(box.textContent.includes('<b>Song</b>')); assert.equal(dom.window.pwned,undefined);
  const porch=box.querySelector('[data-id="light.p"]'); assert.ok(porch.classList.contains('unavailable')); assert.match(porch.textContent,/unavailable/); assert.equal(porch.querySelectorAll('button,input').length,0);
  assert.match(box.textContent,/Updated/); assert.match(box.textContent,/3 more in Services/);
  const L=box.querySelector('[data-id="light.a"]'); L.querySelector('button.tog').click(); await tick(); assert.deepEqual(acts.at(-1),['lights_control',{target:'light.a',action:'off'}]); assert.equal(renders,1); assert.equal(toasts.at(-1),'done');
  const s=L.querySelector('input[type=range]'); assert.equal(s.value,'40'); s.value='75'; s.dispatchEvent(new dom.window.Event('change')); await tick(); assert.deepEqual(acts.at(-1),['lights_control',{target:'light.a',brightness_pct:75}]);
  const sw=[...L.querySelectorAll('.sw')]; assert.equal(sw.length,2); assert.match(sw[1].getAttribute('style'),/rgb\(255,0,0\)/); sw[0].click(); await tick(); assert.deepEqual(acts.at(-1),['lights_control',{target:'light.a',warmth:'warm'}]);
  sw[1].click(); await tick(); assert.deepEqual(acts.at(-1),['lights_control',{target:'light.a',color:'red'}]);
  box.querySelector('[data-id="switch.x"] button').click(); await tick(); assert.deepEqual(acts.at(-1),['device_power',{target:'switch.x',action:'on'}]);
  box.querySelector('[data-id="scene.c"] button').click(); await tick(); assert.deepEqual(acts.at(-1),['home_scene',{name:'scene.c'}]);
  box.querySelector('[data-id="automation.m"] button').click(); await tick(); assert.deepEqual(acts.at(-1),['automation_trigger',{name:'automation.m'}]);
  const sp=box.querySelector('[data-id="media_player.k"]'); sp.querySelector('button').click(); await tick(); assert.deepEqual(acts.at(-1),['speaker_control',{target:'media_player.k',action:'pause'}]);
  const v=sp.querySelector('input[type=range]'); v.value='20'; v.dispatchEvent(new dom.window.Event('change')); await tick(); assert.deepEqual(acts.at(-1),['speaker_control',{target:'media_player.k',action:'volume',value:20}]);
  for(const b of box.querySelectorAll('button')) assert.ok(b.getAttribute('aria-label'),'every button has a label');
  assert.equal(stateText({domain:'light',state:'on',pct:40}),'on · 40%'); assert.equal(stateText({domain:'media_player',state:'playing',vol:30,muted:true}),'playing · vol 30% · muted');
});

test('Home tab: not connected shows sign-in + setup tips (CORS origin, Google Cast, Alexa, app-only lights); end to end with the real plugin a slider changes the light in HA',async()=>{
  const R={}, TABS=[]; const signed=[];
  const fake={dashboard:async()=>({ok:false,connected:false,state:'disconnected'}),url:()=>'https://home.example.com',signIn:async u=>{ signed.push(u); return {ok:false,redirecting:true}; }};
  installHomeTab({ext:{R,TABS,h,render(){}}},fake,{tips:SETUP_TIPS,origin:'https://me.github.io'}); let box=await mount(R);
  assert.match(box.textContent,/not connected/); assert.match(box.textContent,/More options > CORS allowed origins, add https:\/\/me\.github\.io/); assert.match(box.textContent,/Google Cast/); assert.match(box.textContent,/Alexa Media Player/); assert.match(box.textContent,/only live in the Alexa or Google Home app/);
  box.querySelector('button.primary').click(); await tick(); assert.deepEqual(signed,['https://home.example.com']);
  // real plugin + mock HA
  const x=await setup(); const R2={}; installHomeTab({ext:{R:R2,TABS:[],h,render(){},toast(){}}},x.api,{}); box=await mount(R2);
  assert.ok([...box.querySelectorAll('.hm-room h4')].map(e=>e.textContent).includes('Office')); const desk=box.querySelector('[data-id="light.desk"]');
  const s=desk.querySelector('input[type=range]'); s.value='30'; s.dispatchEvent(new dom.window.Event('change')); const logged=async()=>(await x.r.actionlog.recent()).some(e=>e.tool==='lights_control'&&e.source==='home-tab'&&e.status==='ok');
  for(let i=0;i<100&&!(await logged());i++) await tick(); // the log entry is written after the state read-back finishes
  assert.equal(x.ha.S.get('light.desk').attributes.brightness,77,'30% reached Home Assistant'); assert.ok((await x.r.actionlog.recent()).some(e=>e.tool==='lights_control'&&e.source==='home-tab'&&e.status==='ok'));
  await x.ha.stop();
});

test('createHomeAssistant still works standalone (v4/v5 boot path) and lists speakers in the connect summary',async()=>{
  const ha=await startMockHA({extra:true}), r=await rig5(); r.pm.register(createHomeAssistant()); r.pm.secrets.set('homeassistant.token',TOKEN); await r.pm.setConfig('homeassistant',{url:ha.url});
  const c=await r.pm.connect('homeassistant'); assert.equal(c.ok,true); assert.match(c.detail,/3 speakers/); await ha.stop();
});

// ---------- rooms for non-admin HA users (WebSocket registries) + reactions ----------
// A fake browser WebSocket speaking HA's WS protocol: auth_required -> auth -> auth_ok, then one result per registry list.
const fakeWS=({areas=[],devices=[],entities=[],authOk=true,silent=false}={})=>{ const opened=[];
  class W{ constructor(u){ this.url=u; this.sent=[]; opened.push(this); if(!silent) this.r({type:'auth_required'}); }
    r(o){ setTimeout(()=>this.onmessage?.({data:JSON.stringify(o)}),0); }
    send(s){ const m=JSON.parse(s); this.sent.push(m); if(m.type==='auth') this.r({type:authOk?'auth_ok':'auth_invalid'});
      else this.r({id:m.id,type:'result',success:true,result:{'config/area_registry/list':areas,'config/device_registry/list':devices,'config/entity_registry/list':entities}[m.type]}); }
    close(){ this.closed=true; } }
  return {W,opened}; };
const REG={areas:[{area_id:'office',name:'Office'},{area_id:'bed',name:'Bedroom'},{area_id:'x',name:'<i>Den</i>'}],devices:[{id:'d1',area_id:'bed'}],
  entities:[{entity_id:'light.desk',area_id:'office'},{entity_id:'light.bedroom_lamp',area_id:null,device_id:'d1'},{entity_id:'switch.xmas',area_id:'x'},{entity_id:'lock.front_door',area_id:'office'}]};

test('wsRooms(): areas from the registries (entity area beats device area), only reachable domains; auth failure, timeout and plain ws:// are refused',async()=>{
  const {wsRooms}=await import('../js/plugins/homeassistant.js');
  let f=fakeWS(REG), r=await wsRooms('https://home.example.com/',TOKEN,{WS:f.W});
  assert.equal(r.ok,true); assert.deepEqual(r.rooms,{'light.desk':'Office','light.bedroom_lamp':'Bedroom','switch.xmas':'<i>Den</i>'}); assert.equal(f.opened[0].url,'wss://home.example.com/api/websocket');
  assert.deepEqual(f.opened[0].sent[0],{type:'auth',access_token:TOKEN}); assert.equal(f.opened[0].closed,true,'socket closed after use');
  f=fakeWS({...REG,authOk:false}); r=await wsRooms('https://h.example',TOKEN,{WS:f.W}); assert.equal(r.ok,false); assert.equal(r.error,'auth');
  let fire; f=fakeWS({silent:true}); const p=wsRooms('https://h.example',TOKEN,{WS:f.W,timers:{set:fn=>{ fire=fn; return 1; },clear(){}}}); fire(); assert.equal((await p).error,'timeout');
  f=fakeWS(REG); r=await wsRooms('http://192.168.1.5:8123',TOKEN,{WS:f.W}); assert.equal(r.ok,false); assert.equal(f.opened.length,0,'never ws:// to a LAN address from an https page');
});

test('non-admin HA user: /api/template 401 does not burn a token refresh; rooms come from the WebSocket registries, cached for 10 min',async()=>{
  const f=fakeWS(REG), x=await setup({oauth:true,WS:f.W}); x.ha.srv.nonAdmin=true; await signIn(x);
  const grants=()=>x.ha.auth.filter(a=>a.form.grant_type==='refresh_token').length;
  assert.equal(grants(),0,'a 401 from the admin-only template endpoint is not treated as an expired sign-in'); assert.equal(x.pm.status('homeassistant').state,'connected');
  assert.equal(f.opened.length,1); assert.match(f.opened[0].sent[0].access_token,/^acc-/,'the in-memory OAuth access token is used');
  const d=await x.api.devices(); assert.equal(d.devices.find(e=>e.id==='light.desk').room,'Office'); assert.equal(d.devices.find(e=>e.id==='light.bedroom_lamp').room,'Bedroom');
  await run(x,'lights_status',{}); await x.api.dashboard(true); assert.equal(f.opened.length,1,'rooms cached');
  x.adv(11*60000); await x.api.devices(); assert.equal(f.opened.length,2,'looked up again after 10 min');
  const off=await run(x,'lights_control',{target:'office',action:'off'}); assert.equal(off.ok,true,JSON.stringify(off)); assert.equal(x.ha.S.get('light.desk').state,'off');
  await x.ha.stop();
});

test('admin HA user: rooms via one template call, then cached (no request per tool call)',async()=>{
  const x=await setup(); const n=x.ha.srv.templates; await run(x,'lights_status',{}); await run(x,'device_status',{}); assert.equal(x.ha.srv.templates,n); await x.ha.stop();
});

test('face reactions: speaker and automation results play moves (new ids fall back to v4 ones); denied or other plugins do nothing',async()=>{
  const subs=[], played=[], known=new Set(['agree','groove','checkmark','disappointed','musicstop']);
  const bus={on:(t,fn)=>{ subs.push({t,fn}); return ()=>{ subs.splice(subs.findIndex(s=>s.fn===fn),1); }; }}, emit=d=>subs.filter(s=>s.t==='plugin:done').forEach(s=>s.fn(d));
  const choreo={play:(id,o)=>{ played.push(id); return known.has(id)?{ok:true}:{ok:false,reason:'unknown'}; }};
  const x=await setup({F:{bus,choreo}});
  emit({plugin:'homeassistant',tool:'speaker_control',args:{action:'play'},result:{ok:true}}); assert.deepEqual(played,['beatbob','groove'],'beatbob not loaded yet -> groove');
  played.length=0; emit({plugin:'homeassistant',tool:'speaker_control',args:{action:'pause'},result:{ok:true}}); assert.deepEqual(played,['musicstop']);
  played.length=0; emit({plugin:'homeassistant',tool:'speaker_control',args:{action:'volume'},result:{ok:false}}); assert.deepEqual(played,['disappointed']);
  played.length=0; emit({plugin:'homeassistant',tool:'automation_trigger',args:{},result:{ok:true}}); assert.deepEqual(played,['checkmark']);
  played.length=0; emit({plugin:'homeassistant',tool:'automation_trigger',args:{},result:{ok:false,denied:true}}); emit({plugin:'spotify',tool:'speaker_control',args:{action:'play'},result:{ok:true}}); assert.deepEqual(played,[]);
  known.delete('musicstop'); known.add('x'); const cd={play:id=>{ played.push(id); return {ok:false,reason:'cooldown'}; }}; x.F.choreo=cd; // cooldown: no fallback spam
  emit({plugin:'homeassistant',tool:'speaker_control',args:{action:'stop'},result:{ok:true}}); assert.deepEqual(played,['musicstop']);
  x.inst.stop(); assert.equal(subs.length,0,'stop() unsubscribes'); await x.ha.stop();
});

test('review fixes: Services quick buttons are verified by read-back; speaker status questions load device_status; a hidden page restarts the away count; failed room lookups back off',async()=>{
  let x=await setup();
  assert.equal((await x.api.quick('switch.xmas',true)).ok,true); assert.equal(x.ha.S.get('switch.xmas').state,'on');
  const q=await x.api.quick('light.stuck',true); assert.equal(q.ok,false,'HA accepted but the light stayed off -> not ok'); assert.match(q.error,/did not confirm/);
  assert.ok([...x.r.router.select("what's playing on the kitchen speaker?").names].includes('device_status')); assert.ok([...x.r.router.select('is the bedroom echo muted').names].includes('device_status'));
  await x.ha.stop();
  const doc={hidden:false}; x=await setup({doc}); x.env.camera=()=>true;
  await x.inst.check(); x.adv(29*60000); doc.hidden=true; await x.inst.check(); x.adv(10*60000); doc.hidden=false;
  assert.equal(await x.inst.check(),null,'back from hidden: count restarts'); x.adv(5*60000); assert.equal(await x.inst.check(),null); assert.equal(x.offers.length,0);
  x.adv(26*60000); assert.ok(await x.inst.check()); assert.equal(x.offers.length,1); await x.ha.stop();
  let opened=0; class WS{ constructor(){ opened++; setTimeout(()=>this.onerror?.(),0); } send(){} close(){} }
  x=await setup({WS}); x.ha.srv.nonAdmin=true; x.adv(11*60000);
  await run(x,'lights_status',{}); assert.equal(opened,1); await run(x,'lights_status',{}); await run(x,'device_status',{}); assert.equal(opened,1,'no lookup per tool call after a failure');
  x.adv(2*60000); await run(x,'lights_status',{}); assert.equal(opened,2,'retried after a minute'); await x.ha.stop();
});
