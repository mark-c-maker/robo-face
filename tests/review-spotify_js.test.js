// Review fixes for js/plugins/spotify.js: foreign-state link must not cancel a sign-in, no invented 50% volume, musicPlaying cleared when polling
// stops for good, and the arbiter sees musicPlaying before music:track handlers run (real Arbiter wired into installSpotify).
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<!doctype html><body></body>',{url:'https://me.github.io/robo-face/'}); Object.assign(globalThis,{document:dom.window.document,window:dom.window}); try{ Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true}); }catch{}
const {rig5}=await import('./rig5.js'), {startMockSpotify,CLIENT}=await import('./mockspotify.js'), {bus}=await import('../js/core/bus.js');
const {createSpotify,handleSpotifyRedirect,installSpotify}=await import('../js/plugins/spotify.js'), {Arbiter}=await import('../js/persona/arbiter.js');
const fakeTimers=()=>{ const q=new Map(); let id=0; return {q,set:(f,ms)=>{ q.set(++id,{f,ms}); return id; },clear:i=>q.delete(i),get next(){ return [...q.values()][0]?.ms; },
  async fire(){ const e=[...q][0]; if(!e) return null; q.delete(e[0]); await e[1].f(); return e[1].ms; }}; };
const fakeDoc=()=>({hidden:false,l:[],addEventListener(t,f){ this.l.push(f); },removeEventListener(t,f){ this.l=this.l.filter(x=>x!==f); },set(v){ this.hidden=v; this.l.forEach(f=>f()); }});
const memSession=()=>{ const m=new Map(); return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m}; };
const LOC={origin:'https://me.github.io',pathname:'/robo-face/',href:'https://me.github.io/robo-face/'};
const tick=()=>new Promise(r=>setTimeout(r,5));
async function setup({signedIn=true,arbiter=null}={}){
  const s=await startMockSpotify(), r=await rig5(); let t=1_800_000_000_000; const clock={now:()=>t,adv:ms=>{ t+=ms; }};
  const timers=fakeTimers(), doc=fakeDoc(), session=memSession(), navs=[];
  const pl=createSpotify({api:s.api,accounts:s.accounts,now:clock.now,session,nav:u=>navs.push(u),loc:{...LOC},timers,doc,bus,arbiter,toast(){}});
  r.pm.register(pl); await r.pm.setConfig('spotify',{clientId:CLIENT});
  if(signedIn){ s.refresh.add('rt0'); r.pm.secrets.set('spotify.refresh','rt0'); r.pm.secrets.set('spotify.authAt',String(t)); await r.pm.connect('spotify'); }
  await tick(); return {s,r,pm:r.pm,pl,api:pl.api,clock,timers,doc,session,navs,run:(n,a={})=>r.tools.run(n,a)};
}

test('sign-in: a link with a foreign spotify: state (code or error) does not consume the PKCE record; the real redirect still succeeds',async()=>{
  const x=await setup({signedIn:false}); await x.pm.connect('spotify'); const hist={replaceState(){}}, KEY='looi5.spotify.pkce';
  const saved=JSON.parse(x.session.getItem(KEY)), challenge=new URL(x.navs[0]).searchParams.get('code_challenge');
  let r=await handleSpotifyRedirect({pm:x.pm},{search:'?state=spotify:x&code=y',hist,toast(){}}); assert.equal(r.handled,true); assert.equal(r.ok,false); assert.match(r.error,/couldn't be verified/);
  r=await handleSpotifyRedirect({pm:x.pm},{search:'?state=spotify:x&error=access_denied',hist,toast(){}}); assert.match(r.error,/couldn't be verified/,'a forged cancel is not reported as a cancel');
  assert.equal(x.s.tokenCalls.length,0); assert.deepEqual(JSON.parse(x.session.getItem(KEY)),saved,'sign-in in progress survives');
  x.s.addCode('CODE1',{challenge,redirect:'https://me.github.io/robo-face/'});
  r=await handleSpotifyRedirect({pm:x.pm},{search:`?code=CODE1&state=${encodeURIComponent(saved.state)}`,hist,toast(){}}); assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(x.session.getItem(KEY),null,'consumed on the matching redirect');
  r=await handleSpotifyRedirect({pm:x.pm},{search:`?code=CODE1&state=${encodeURIComponent(saved.state)}`,hist,toast(){}}); assert.equal(r.ok,false,'replay refused: single use');
  await x.s.stop();
});

test('volume_up/down refuse when the device reports no volume (no invented 50%); an absolute level still works',async()=>{
  const x=await setup(); assert.equal((await x.run('music_play',{query:'bohemian',device:'phone'})).ok,true);
  x.s.devices[0].volume_percent=null; const puts=()=>x.s.calls.filter(c=>c.path==='/me/player/volume').length, n=puts();
  for(const action of ['volume_up','volume_down']){ const r=await x.run('music_control',{action}); assert.equal(r.ok,false,action); assert.match(r.error,/Pixel 8 isn't reporting its volume.*0 to 100/,action); }
  assert.equal(puts(),n,'no volume request sent'); assert.equal(x.s.devices[0].volume_percent,null);
  const r=await x.run('music_control',{action:'volume',value:30}); assert.equal(r.ok,true,r.error); assert.equal(x.s.devices[0].volume_percent,30);
  assert.equal((await x.run('music_control',{action:'volume_up'})).ok,true); assert.equal(x.s.devices[0].volume_percent,40,'known volume → steps normally');
  await x.s.stop();
});

test('musicPlaying is cleared when polling stops for good (read permission off, 401 after refresh), but not while the page is merely hidden',async()=>{
  const flags=[], arbiter={set:(k,v)=>flags.push([k,v])}, stops=[], off=bus.on('music:stop',p=>stops.push(p));
  const x=await setup({arbiter}); await x.timers.fire(); x.s.setPlaying('spotify:track:t2'); await x.timers.fire(); assert.deepEqual(flags.at(-1),['musicPlaying',true]);
  x.doc.set(true); assert.equal(x.timers.q.size,0); assert.deepEqual(flags.at(-1),['musicPlaying',true],'hidden page: state kept'); assert.ok(x.api.last); x.doc.set(false); await x.timers.fire();
  const ns=stops.length; await x.pm.setPerm('spotify','read',false); assert.equal(x.timers.q.size,0); assert.deepEqual(flags.at(-1),['musicPlaying',false]);
  assert.equal(stops.length,ns+1); assert.equal(stops.at(-1).source,'spotify'); assert.equal(x.api.last,null);
  await x.pm.setPerm('spotify','read',true); await x.timers.fire(); assert.deepEqual(flags.at(-1),['musicPlaying',true],'back on → polled again');
  x.s.fail.push({status:401,body:{}},{status:401,body:{}}); await x.timers.fire(); assert.equal(x.timers.q.size,0); assert.deepEqual(flags.at(-1),['musicPlaying',false],'dead sign-in clears the flag');
  off(); await x.s.stop();
});

test('installSpotify + real Arbiter: musicPlaying is set before music:track, so the first-track comment never talks over the song (emote instead)',async()=>{
  const s=await startMockSpotify(), r=await rig5(), said=[], played=[];
  const env={mode:()=>'awake',busy:()=>false,speaking:()=>false,muted:()=>false,wake(){},say(t){ said.push(t); return Promise.resolve(); },askEvent(a){ said.push(a); return Promise.resolve('spoke'); }};
  const choreo={play(id){ played.push(id); return {ok:['beatbob','songlove','musicstop'].includes(id),reason:'unknown'}; }};
  const arbiter=new Arbiter({proactive:{decide:()=>({action:'speak',reason:'ok'})},env,choreo,now:()=>Date.now(),timers:{set:()=>0,clear(){}},doc:null});
  const timers=fakeTimers(), F={pm:r.pm,bus,arbiter,choreo,env,profile:{isFavoriteArtist:()=>false,note(){}},ui:{toast(){}},now:()=>Date.now()};
  const X=installSpotify(F,{api:s.api,accounts:s.accounts,timers,doc:fakeDoc(),session:memSession(),loc:{...LOC},nav(){},rng:()=>0});
  await r.pm.setConfig('spotify',{clientId:CLIENT}); s.refresh.add('rt0'); r.pm.secrets.set('spotify.refresh','rt0'); r.pm.secrets.set('spotify.authAt',String(Date.now()));
  assert.equal((await r.pm.connect('spotify')).ok,true); await tick(); await timers.fire();
  s.setPlaying('spotify:track:t2'); await timers.fire();
  assert.equal(arbiter.context.musicPlaying,true); assert.deepEqual(said,[],'no spoken comment over the music');
  const c=arbiter.log.filter(l=>l.key==='music:comment'); assert.equal(c.length,1); assert.equal(c[0].action,'emote'); assert.equal(c[0].reason,'music'); assert.ok(played.includes('beatbob'));
  X.stop(); await s.stop();
});
