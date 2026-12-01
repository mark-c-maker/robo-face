import test from 'node:test'; import assert from 'node:assert/strict';
import {rig5} from './rig5.js'; import {startMockGoogle,fakeAuth} from './mockgmail.js';
import {createGoogle} from '../js/plugins/google.js';
async function setup(){ const g=await startMockGoogle(), auth=fakeAuth(), r=await rig5(); r.pm.register(createGoogle({auth,base:g.base}));
  await r.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'}); for(const k of ['mail.compose','mail.organize','mail.send']) await r.pm.setPerm('google',k,true); await r.pm.connect('google'); return {g,auth,...r}; }
const run=(r,a)=>r.tools.run('email_organize',a);
// Make the mock answer 429 to GET /messages/{id} (the spot-check reads) while a flag is set.
function rateLimitReads(srv){ const orig=srv.listeners('request'); srv.removeAllListeners('request'); const st={on:false};
  srv.on('request',(req,res)=>{ if(st.on&&req.method==='GET'&&/\/messages\/\w+(\?|$)/.test(req.url)){ res.writeHead(429,{'Content-Type':'application/json'}); return res.end(JSON.stringify({error:{message:'Rate limit'}})); } for(const f of orig) f.call(srv,req,res); });
  return st; }
test('organize: when no spot-check can be read back (429 after batchModify), the result does not claim it was confirmed',async()=>{
  const r=await setup(); const st=rateLimitReads(r.g.srv); r.tools.confirmFn=async()=>true;
  st.on=true; const x=await run(r,{ids:['d4','e5'],action:'archive'}); st.on=false;
  assert.ok(r.g.calls.some(c=>c.path==='/messages/batchModify'),'the write really was sent');
  assert.ok(!/confirmed/i.test(x.summary||''),'summary must not say "confirmed": '+x.summary);
  assert.equal(x.verified,false); assert.equal(x.verified_sample,'0/0'); assert.match(x.summary,/could not read any back/); assert.match(x.summary,/Check Gmail/);
  const ok=await run(r,{ids:['a1','b2'],action:'mark_read'}); assert.equal(ok.ok,true); assert.equal(ok.verified,true); assert.match(ok.summary,/spot-check 2\/2 confirmed/);
});
