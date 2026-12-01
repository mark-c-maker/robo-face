// Review fixes for js/plugins/homeassistant.js:
//  1. home_script: tap-only confirmation that names the RESOLVED script, approval bound to that entity, strict name matching
//  2. HA refresh / long-lived tokens are bound to the host they were saved for and never sent to another host
//  3. the "nobody around" check backs off after finding no lights on (no full /api/states download every minute)
import test from 'node:test'; import assert from 'node:assert/strict';
import {rig5} from './rig5.js'; import {startMockHA,TOKEN} from './mockha.js';
import {createHomeAssistant,installHomeAssistant,handleHaRedirect,resolveTarget} from '../js/plugins/homeassistant.js';
import {http} from '../js/plugins/http.js'; import {TAP} from '../js/plugins/manager.js';

const LOC={origin:'https://me.github.io',pathname:'/robo-face/index.html',href:'https://me.github.io/robo-face/index.html'};
const fakeSession=()=>{ const m=new Map(); return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}; };
const hostOf=u=>new URL(u).host;
function recorder(){ const sent=[]; return {sent,fetcher:(u,o={})=>{ sent.push({u,o}); return http(u,o); }}; }
const leaks=(sent,base,secret)=>sent.filter(s=>s.u.startsWith(base)&&(JSON.stringify(s.o.headers||{}).includes(secret)||String(s.o.body||'').includes(secret)));

async function setup({token=true,...o}={}){
  const ha=await startMockHA(), r=await rig5(), rec=recorder(), session=fakeSession(), navs=[]; let t=1.7e12;
  const pl=createHomeAssistant({fetcher:rec.fetcher,session,nav:u=>navs.push(u),loc:LOC,now:()=>t,...o}); r.pm.register(pl);
  await r.pm.setConfig('homeassistant',{url:ha.url});
  if(token){ r.pm.secrets.set('homeassistant.token',TOKEN); const c=await r.pm.connect('homeassistant'); assert.equal(c.ok,true,JSON.stringify(c)); }
  return {ha,...r,pl,api:pl.api,rec,session,navs,adv:ms=>{ t+=ms; }};
}

test('fix 1: resolveTarget strict needs every significant word; non-strict behaviour unchanged',()=>{
  const E=(id,name)=>({id,name,room:'',alias:[],state:'off',modes:[]}), es=[E('script.open_garage','Open garage door'),E('script.goodnight','Good night')];
  assert.deepEqual(resolveTarget(es,'open curtains').ents.map(e=>e.id),['script.open_garage'],'old fuzzy match (lights etc.) still works');
  const s=resolveTarget(es,'open curtains','',{strict:true}); assert.equal(s.ok,false); assert.ok(s.known.includes('Open garage door'));
  assert.deepEqual(resolveTarget(es,'open the garage','',{strict:true}).ents.map(e=>e.id),['script.open_garage']);
  assert.deepEqual(resolveTarget(es,'good night','',{strict:true}).ents.map(e=>e.id),['script.goodnight']);
});

test('fix 1: home_script asks tap-only with the resolved name; a mismatched name never runs another script; a voice "yes" cannot approve',async()=>{
  const x=await setup(); x.ha.S.set('script.open_garage',{entity_id:'script.open_garage',state:'off',attributes:{friendly_name:'Open garage door'},_room:''});
  await x.pm.setPerm('homeassistant','scripts.run',true); await x.api.setDevice('script.goodnight',{enabled:true}); await x.api.setDevice('script.open_garage',{enabled:true});
  const scripts=()=>x.ha.calls.filter(c=>c.dom==='script');
  // the reported scenario: "open curtains" must not resolve to "Open garage door", and nothing is asked or sent
  let a=await x.tools.run('home_script',{name:'open curtains'}); assert.equal(a.ok,false); assert.match(a.error,/No enabled device matches/); assert.equal(x.asked.length,0); assert.equal(scripts().length,0);
  // the question is tap-only and names the script that will run (not the model's wording)
  a=await x.tools.run('home_script',{name:'the goodnight'}); assert.equal(a.ok,true,JSON.stringify(a)); assert.ok(x.asked[0].startsWith(TAP),'tap-only'); assert.match(x.asked[0],/script "Goodnight"\?/); assert.doesNotMatch(x.asked[0],/the goodnight/);
  assert.deepEqual(scripts().at(-1).data,{entity_id:'script.goodnight'});
  // boot.js gating: a TAP question can only be answered by a tap, so a voice "yes" is ignored -> denied, nothing sent
  const n=scripts().length; x.tools.confirmFn=async q=>q.startsWith(TAP)?false:true;
  a=await x.tools.run('home_script',{name:'open garage door'}); assert.equal(a.denied,true); assert.equal(scripts().length,n);
  await x.ha.stop();
});

test('fix 1: run() refuses a script that was not the one approved (no confirm, or args changed after approval)',async()=>{
  const x=await setup(); x.ha.S.set('script.open_garage',{entity_id:'script.open_garage',state:'off',attributes:{friendly_name:'Open garage door'},_room:''});
  await x.pm.setPerm('homeassistant','scripts.run',true); await x.api.setDevice('script.goodnight',{enabled:true}); await x.api.setDevice('script.open_garage',{enabled:true});
  const raw=x.pl.tools.find(t=>t.name==='home_script');
  let r=await raw.run({name:'goodnight'}); assert.equal(r.ok,false); assert.match(r.error,/not approved/);
  const a={name:'goodnight'}; const q=await raw.confirm(a); assert.match(q,/"Goodnight"/); a.name='open garage door';
  r=await raw.run(a); assert.equal(r.ok,false); assert.match(r.error,/not approved/);
  const b={name:'goodnight'}; await raw.confirm(b); r=await raw.run(b); assert.equal(r.ok,true); r=await raw.run(b); assert.match(r.error,/not approved/,'one approval = one run');
  assert.deepEqual(x.ha.calls.filter(c=>c.dom==='script').map(c=>c.data.entity_id),['script.goodnight']);
  await x.ha.stop();
});

test('fix 2: a long-lived token is bound to its host; after the URL moves to another host it is erased and never sent there',async()=>{
  const x=await setup(), other=await startMockHA();
  assert.equal(x.pm.conf('homeassistant').config.tokenHost,hostOf(x.ha.url),'bound on first use');
  await x.pm.setConfig('homeassistant',{url:x.ha.url+'/'}); assert.equal((await x.tools.run('lights_status',{})).ok,true,'same host (trailing slash) keeps working');
  x.rec.sent.length=0; await x.pm.setConfig('homeassistant',{url:other.url});
  const a=await x.tools.run('lights_status',{}); assert.equal(a.ok,false);
  assert.deepEqual(leaks(x.rec.sent,other.url,TOKEN),[],'token never sent to the new host'); assert.equal(x.rec.sent.length,0);
  assert.equal(x.pm.secrets.has('homeassistant.token'),false); assert.equal(x.pm.conf('homeassistant').config.tokenHost,'');
  // a token pasted for the new host binds to it and works
  x.pm.secrets.set('homeassistant.token',TOKEN); const c=await x.pm.connect('homeassistant'); assert.equal(c.ok,true,JSON.stringify(c)); assert.equal(x.pm.conf('homeassistant').config.tokenHost,hostOf(other.url));
  await x.ha.stop(); await other.stop();
});

async function signIn(x){
  const c=await x.pm.connect('homeassistant'); assert.equal(c.redirecting,true); const u=new URL(x.navs.at(-1));
  x.ha.grant('code-1',u.searchParams.get('client_id'),u.searchParams.get('code_challenge'));
  const r=await handleHaRedirect({pm:x.pm},{search:`?code=code-1&state=${encodeURIComponent(u.searchParams.get('state'))}`,hist:{replaceState(){}},toast(){}}); assert.equal(r.ok,true,JSON.stringify(r));
}
test('fix 2: OAuth refresh token is bound to the signed-in host: no renew, no Bearer and no revoke ever go to a different host',async()=>{
  const x=await setup({token:false}), other=await startMockHA(); await signIn(x);
  const rt=x.pm.secrets.get('homeassistant.refresh'); assert.ok(rt); assert.equal(x.pm.conf('homeassistant').config.tokenHost,hostOf(x.ha.url));
  await x.pm.setConfig('homeassistant',{url:other.url}); x.rec.sent.length=0; x.adv(2*3600e3); // access token expired: a renew would POST the refresh token
  const a=await x.tools.run('lights_status',{}); assert.equal(a.ok,false);
  assert.deepEqual(leaks(x.rec.sent,other.url,rt),[]); assert.equal(other.auth.length,0); assert.equal(x.rec.sent.length,0,'nothing sent anywhere');
  assert.equal(x.pm.secrets.has('homeassistant.refresh'),false); assert.notEqual(x.pm.status('homeassistant').state,'connected');
  // Connect now starts a fresh sign-in at the new host (sends no secret)
  const c=await x.pm.connect('homeassistant'); assert.equal(c.redirecting,true); assert.equal(new URL(x.navs.at(-1)).host,hostOf(other.url));
  await x.ha.stop(); await other.stop();
});
test('fix 2: Disconnect after the URL moved to another host erases locally and sends no revoke there',async()=>{
  const x=await setup({token:false}), other=await startMockHA(); await signIn(x); const rt=x.pm.secrets.get('homeassistant.refresh');
  await x.pm.setConfig('homeassistant',{url:other.url}); x.rec.sent.length=0;
  await x.pm.disconnect('homeassistant'); assert.equal(other.auth.length,0); assert.deepEqual(leaks(x.rec.sent,other.url,rt),[]); assert.equal(x.rec.sent.length,0);
  assert.equal(x.pm.secrets.has('homeassistant.refresh'),false); assert.equal(x.pm.conf('homeassistant').config.tokenHost,'');
  // same host: Disconnect still revokes at HA as before
  const y=await setup({token:false}); await signIn(y); const rt2=y.pm.secrets.get('homeassistant.refresh'); await y.pm.disconnect('homeassistant');
  assert.equal(y.ha.auth.find(a=>a.path==='/auth/revoke')?.form.token,rt2);
  await x.ha.stop(); await other.stop(); await y.ha.stop();
});

test('fix 3: nobody around and no lights on -> the full state download backs off to every 10 min; resets when someone is seen',async()=>{
  const ha=await startMockHA(), r=await rig5(), rec=recorder(); let t=1.7e12, cam=true, person=false;
  const env={camera:()=>cam,personVisible:()=>person,toast(){},mode:()=>'awake',muted:()=>false}, offers=[];
  const inst=installHomeAssistant({pm:r.pm,env,arbiter:{offer:o=>{ offers.push(o); return {action:'speak'}; },cancel:()=>0},now:()=>t},{fetcher:rec.fetcher,loc:LOC,watch:false,tab:false});
  await r.pm.setConfig('homeassistant',{url:ha.url}); r.pm.secrets.set('homeassistant.token',TOKEN); assert.equal((await r.pm.connect('homeassistant')).ok,true);
  for(const s of ha.S.values()) if(s.entity_id.startsWith('light.')&&s.state==='on') s.state='off';
  const loads=()=>rec.sent.filter(s=>new URL(s.u).pathname==='/api/states').length;
  await inst.check(); t+=31*60000; let n=loads(); assert.equal(await inst.check(),null); assert.equal(loads(),n+1,'one look');
  for(let i=0;i<9;i++){ t+=60000; assert.equal(await inst.check(),null); } assert.equal(loads(),n+1,'no download every minute while nothing is on');
  ha.S.get('light.desk').state='on'; t+=60000; assert.ok(await inst.check(),'looks again after 10 min and offers'); assert.equal(loads(),n+2); assert.equal(offers.length,1);
  person=true; await inst.check(); assert.equal(inst.away.recheckAt,0,'someone seen: back-off reset'); await ha.stop();
});
