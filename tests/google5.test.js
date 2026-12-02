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
