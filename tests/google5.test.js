import test from 'node:test'; import assert from 'node:assert/strict';
import {GoogleAuth,createGoogle,SCOPES} from '../js/plugins/google.js'; import {rig5} from './rig5.js'; import {startMockGoogle,GTOK} from './mockgmail.js'; import {Plugins} from '../js/plugins/manager.js'; import {Tools} from '../js/brain/tools.js'; import {Router} from '../js/plugins/router.js';
// a fake Google Identity Services: records what LOOI asked for and grants what the test says
function fakeGIS(grant){ const calls=[]; globalThis.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:(p={})=>{ calls.push({o,p}); setTimeout(()=>o.callback({access_token:GTOK,expires_in:3600,scope:(grant??o.scope)}),0); }}),revoke:(t,cb)=>cb()}}}; return calls; }
test('GoogleAuth: the ~1 h sign-in survives a reload (restore), expires on time, and a dropped token clears the saved copy',()=>{
  let t=1e6; const a=new GoogleAuth({now:()=>t}); a.tok='abc'; a.exp=t+3600e3; a.granted=new Set([SCOPES['mail.read']]); const saved=a.dump();
  const b=new GoogleAuth({now:()=>t}); assert.equal(b.restore(saved),true); assert.equal(b.token(),'abc'); assert.ok(b.has([SCOPES['mail.read']]));
  t+=3601e3; assert.equal(new GoogleAuth({now:()=>t}).restore(saved),false,'an expired copy is ignored'); assert.equal(b.valid(),false);
  let changed=0; b.onChange=()=>changed++; b.expire(); assert.equal(changed,1); assert.equal(b.dump(),null); assert.equal(new GoogleAuth().restore('not json'),false);
});
test('connect: first time asks normally; next time for the same permissions it is quiet (no consent screen) with the account pre-filled; unticked permissions are reported',async()=>{
  const g=await startMockGoogle(), r=await rig5(); r.pm.register(createGoogle({base:g.base})); await r.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'});
  let calls=fakeGIS(); let c=await r.pm.connect('google'); assert.equal(c.ok,true,c.error); assert.deepEqual(calls[0].p,{},'first sign-in: normal consent'); assert.equal(calls[0].o.include_granted_scopes,true);
  assert.ok(calls[0].o.scope.includes(SCOPES['mail.compose']),'drafts permission is requested by default');
  assert.ok(r.pm.secrets.get('google.session'),'sign-in saved for reloads');
  calls=fakeGIS(); c=await r.pm.connect('google'); assert.deepEqual(calls[0].p,{prompt:''},'same permissions again: quiet'); assert.equal(calls[0].o.login_hint,'mark@example.com');
  await r.pm.setPerm('google','mail.organize',true); calls=fakeGIS(`${SCOPES['mail.read']} ${SCOPES['calendar.readonly']||SCOPES['cal.read']}`); c=await r.pm.connect('google');
  assert.deepEqual(calls[0].p,{},'a new permission shows Google\'s consent screen'); assert.equal(c.ok,true); assert.match(c.detail,/not allowed in Google's screen: .*organize Gmail/);
  await r.pm.disconnect('google'); assert.equal(r.pm.secrets.get('google.session'),null,'Disconnect erases the saved sign-in'); delete globalThis.google; await g.close?.();
});
test('reload: a still-valid saved sign-in means Google is connected straight away (no tap needed)',async()=>{
  const g=await startMockGoogle(), r=await rig5(); fakeGIS(); const g1=createGoogle({base:g.base}); r.pm.register(g1); await r.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'}); await r.pm.connect('google');
  const saved=r.pm.secrets.get('google.session'); assert.ok(saved);
  const pm2=new Plugins({tools:new Tools(null),router:new Router(),store:r.store,secrets:r.pm.secrets}); await pm2.load(); pm2.register(createGoogle({base:g.base})); assert.equal(pm2.status('google').state,'connected','restored after reload');
  delete globalThis.google; await g.close?.();
});

test('phone sign-in: a false "window closed" does NOT cancel; the real answer still wins; Cancel works; a real block fails fast',async()=>{
  const mk=(seq)=>{ globalThis.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>{ for(const [ms,f] of seq) setTimeout(()=>f(o),ms); }})}}}; };
  const a=new GoogleAuth(); let pend=[]; a.onPending=v=>pend.push(v);
  mk([[0,o=>o.error_callback({type:'popup_closed'})],[30,o=>o.callback({access_token:'T',expires_in:3600,scope:SCOPES['mail.read']})]]);
  const g=await a.request('cid',[SCOPES['mail.read']],{waitMs:5000}); assert.ok(g.has(SCOPES['mail.read'])); assert.equal(a.token(),'T'); assert.deepEqual(pend,[true,false]); assert.equal(a.pending,null);
  mk([[0,o=>o.error_callback({type:'popup_closed'})]]); const p=a.request('cid',[SCOPES['mail.read']],{waitMs:5000}); await new Promise(r=>setTimeout(r,10)); assert.ok(a.pending,'still waiting'); a.pending.cancel(); await assert.rejects(p,e=>e.cancelled===true);
  mk([[0,o=>o.error_callback({type:'popup_closed'})]]); await assert.rejects(a.request('cid',[SCOPES['mail.read']],{waitMs:20}),/No answer from Google/);
  mk([[0,o=>o.error_callback({type:'popup_failed_to_open'})]]); await assert.rejects(a.request('cid',[SCOPES['mail.read']]),/Allow pop-ups/);
  mk([[0,o=>o.callback({error:'access_denied'})]]); await assert.rejects(a.request('cid',[SCOPES['mail.read']]),/Test user/);
  delete globalThis.google;
});
test('signed in but Gmail API switched off: stays connected and says exactly how to fix it',async()=>{
  const g=await startMockGoogle(), r=await rig5(); r.pm.register(createGoogle({base:g.base})); await r.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'});
  globalThis.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:GTOK,expires_in:3600,scope:o.scope}),0)}),revoke:(t,cb)=>cb()}}};
  const fetcher=async u=>u.includes('/profile')?{ok:false,status:403,json:null,text:'{"error":{"status":"PERMISSION_DENIED","details":[{"reason":"SERVICE_DISABLED"}]}}'}:{ok:true,status:200,json:{},text:'{}'};
  const r2=await rig5(); r2.pm.register(createGoogle({base:g.base,fetcher})); await r2.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'});
  const c=await r2.pm.connect('google'); assert.equal(c.ok,true,'still signed in'); assert.equal(r2.pm.status('google').state,'connected'); assert.match(c.warn,/Gmail API is switched off.*Enable/);
  delete globalThis.google; await g.close?.();
});
test('drafts: the result says exactly how the owner can send it (never an invented button); a saved draft gets a real "Send…" button that still needs the tap-only Yes',async()=>{
  const g=await startMockGoogle(), r=await rig5(); globalThis.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:GTOK,expires_in:3600,scope:o.scope}),0)}),revoke:(t,cb)=>cb()}}};
  r.pm.register(createGoogle({base:g.base})); await r.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'}); assert.equal((await r.pm.connect('google')).ok,true);
  let d=await r.tools.run('email_draft',{to:'a@b.co',subject:'Trash day',body:'Take the trash out'}); assert.equal(d.ok,true); assert.match(d.how_to_send,/Gmail app \(Drafts.*Send drafts/s,'send permission off: says how to turn it on or use Gmail');
  await r.pm.setPerm('google','mail.send',true); d=await r.tools.run('email_draft',{to:'a@b.co',subject:'Trash day',body:'Take the trash out'}); assert.match(d.how_to_send,/"Send…" button.*tap Yes/s);
  const {wireReactions}=await import('../js/v5/reactions.js'); const {bus}=await import('../js/core/bus.js'); const toasts=[];
  const env={mode:()=>'awake',muted:()=>true,idle:()=>true,speaking:()=>false,toast:(m,a)=>toasts.push({m,a}),say(){},askEvent:async()=>'quiet'};
  const R=wireReactions({bus,choreo:{play:()=>({ok:true}),idle:true},pm:r.pm,env,proactive:{decide:()=>({action:'drop'})},mood:{},face:{gaze(){}},tools:r.tools});
  bus.emit('plugin:done',{plugin:'google',tool:'email_draft',args:{},result:d}); const t=toasts.at(-1); assert.match(t.m,/Draft saved: "Trash day".*Not sent yet/); assert.equal(t.a.label,'Send…');
  r.tools.confirmFn=async q=>{ assert.match(q,/Take the trash out/,'the Yes/No shows the real text'); return false; }; await t.a.fn(); assert.equal(toasts.at(-1).m,'Not sent.','tapping No sends nothing');
  r.tools.confirmFn=async()=>true; await t.a.fn(); assert.match(toasts.at(-1).m,/✓ Sent "Trash day"/);
  await r.pm.setPerm('google','mail.send',false); d=await r.tools.run('email_draft',{to:'a@b.co',subject:'Later',body:'x'}); bus.emit('plugin:done',{plugin:'google',tool:'email_draft',args:{},result:d}); await toasts.at(-1).a.fn(); assert.match(toasts.at(-1).m,/Sending is switched off.*Send drafts/);
  R.stop(); delete globalThis.google; await g.close?.();
});