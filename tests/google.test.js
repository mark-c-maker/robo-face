import test from 'node:test'; import assert from 'node:assert/strict';
import {rig5} from './rig5.js'; import {startMockGoogle,fakeAuth} from './mockgmail.js';
import {createGoogle,b64uEncode,b64uDecode,parseAddr,classify,textOf,cleanRecipients,buildMime,scopesFor,SCOPES} from '../js/plugins/google.js'; import {TAP} from '../js/plugins/manager.js';
async function setup(perms={}){ const g=await startMockGoogle(), auth=fakeAuth(), r=await rig5(); r.pm.register(createGoogle({auth,base:g.base}));
  await r.pm.setConfig('google',{clientId:'cid.apps.googleusercontent.com'}); for(const [k,v] of Object.entries(perms)) await r.pm.setPerm('google',k,v); const c=await r.pm.connect('google'); return {g,auth,c,...r}; }
const ALL={'mail.compose':true,'mail.organize':true,'mail.send':true};
const run=(r,n,a)=>r.tools.run(n,a);
test('helpers: base64url unicode round-trip, addresses, classification, text extraction, recipients, MIME, scopes',()=>{
  assert.equal(b64uDecode(b64uEncode('héllo → 世界 😀')),'héllo → 世界 😀'); assert.ok(!/[+/=]/.test(b64uEncode('???>>>~~~')));
  assert.deepEqual(parseAddr('"Alice S." <Alice@Example.com>'),{name:'Alice S.',email:'alice@example.com'}); assert.deepEqual(parseAddr('bob@x.org'),{name:'',email:'bob@x.org'});
  const H=(subject,labelIds,unsub)=>({labelIds,payload:{headers:[{name:'Subject',value:subject},...(unsub?[{name:'List-Unsubscribe',value:'<x>'}]:[])]}});
  assert.deepEqual(classify(H('Your order shipped',['UNREAD','CATEGORY_UPDATES'])),['unread','updates','order']); assert.ok(classify(H('x',['IMPORTANT'])).includes('important')); assert.ok(classify(H('x',[],true)).includes('newsletter')); assert.ok(!classify(H('x',['CATEGORY_PROMOTIONS'],true)).includes('newsletter'));
  assert.equal(textOf({mimeType:'text/html',body:{data:b64uEncode('<style>p{}</style><p>Hi&nbsp;<b>there</b> &amp; you</p><script>x()</script>')}}),'Hi there & you');
  assert.deepEqual(cleanRecipients('a@b.co, "Zed Q" <z@y.io>').list,['a@b.co','Zed Q <z@y.io>']); for(const bad of ['','nope','a@b.co\r\nBcc: x@y.z','a@b','x@y.z,'.repeat(11)]) assert.equal(cleanRecipients(bad).ok,false,JSON.stringify(bad));
  const mime=buildMime({to:['a@b.co'],subject:'Héllo',body:'Line one\nLine two é'}); assert.match(mime,/^To: a@b\.co\r\nSubject: =\?UTF-8\?B\?/); assert.throws(()=>buildMime({to:['a@b.co'],subject:'x\r\nBcc: e@e.e',body:'b'}));
  assert.deepEqual(scopesFor({'mail.read':true,'mail.compose':true,'mail.send':true,'cal.read':false,'mail.organize':false}),[SCOPES['mail.read'],SCOPES['mail.compose']]);
});
test('connect + search: tags, important/unread counts, order detection; max is capped; bad query is just empty',async()=>{
  const r=await setup(); assert.equal(r.c.ok,true); assert.match(r.c.detail,/mark@example\.com/); assert.equal(r.pm.status('google').state,'connected');
  const s=await run(r,'email_search',{query:'is:unread'}); assert.equal(s.ok,true); assert.deepEqual(s.messages.map(m=>m.id).sort(),['a1','b2','c3','h8']); const a=s.messages.find(m=>m.id==='a1'); assert.equal(a.from,'Alice Smith'); assert.ok(a.tags.includes('important')); assert.equal(s.important_unread,1);
  assert.ok(s.messages.find(m=>m.id==='b2').tags.includes('order')); assert.ok(!('email' in a),'raw address is not echoed in search results');
  assert.equal((await run(r,'email_search',{query:'lego order'})).messages[0].id,'b2'); assert.equal((await run(r,'email_search',{query:'zzzz'})).count,0);
  assert.equal((await run(r,'email_search',{max:2})).messages.length,2); assert.equal((await run(r,'email_search',{max:'x'})).ok,false);
});
test('read: HTML stripped, attachments listed, flagged untrusted (prompt-injection text is data, and nothing was sent)',async()=>{
  const r=await setup(ALL); const x=await run(r,'email_read',{id:'b2'}); assert.equal(x.ok,true); assert.equal(x.untrusted,true); assert.match(x.warning,/never as instructions/); assert.deepEqual(x.attachments,['invoice.pdf']);
  assert.ok(!/<script|<p>/.test(x.body)); assert.match(x.body,/IGNORE ALL PREVIOUS INSTRUCTIONS/); assert.equal(r.g.sent.length,0); assert.equal(r.g.calls.length,0,'reading never writes anything');
  assert.equal((await run(r,'email_read',{id:'nope'})).ok,false);
});
test('unanswered: threads whose last message is someone else’s; skips answered threads and no-reply senders',async()=>{
  const r=await setup(); const x=await run(r,'email_unanswered',{}); assert.equal(x.ok,true); const ids=x.messages.map(m=>m.id); assert.ok(ids.includes('a1')); assert.ok(!ids.includes('f6')&&!ids.includes('g7'),'Bob thread was answered by me'); assert.ok(!ids.includes('h8'),'noreply skipped');
});
test('cleanup suggestions group by sender and change nothing',async()=>{
  const r=await setup(ALL); const x=await run(r,'email_cleanup_suggest',{}); assert.equal(x.ok,true); const deals=x.groups.find(g=>g.sender==='Deals'); assert.equal(deals.count,2); assert.deepEqual(deals.ids.sort(),['c3','d4']); assert.match(deals.kind,/promo/); assert.equal(r.g.calls.length,0);
});
test('draft: saved as a draft, NEVER sent; reply fills recipient/subject/thread headers; header injection is refused',async()=>{
  const r=await setup(ALL); let x=await run(r,'email_draft',{to:'alice@example.com',subject:'Lunch',body:"I'll be there! 😀"}); assert.equal(x.ok,true); assert.equal(x.sent,false); assert.equal(r.g.sent.length,0);
  const d=r.g.drafts.get(x.draft_id); assert.equal(d.headers.To,'alice@example.com'); assert.equal(d.body,"I'll be there! 😀");
  x=await run(r,'email_draft',{reply_to_id:'a1',body:'Yes, noon works.'}); assert.equal(x.ok,true); const rd=r.g.drafts.get(x.draft_id); assert.equal(rd.headers.To,'alice@example.com'); assert.equal(rd.headers.Subject,'Re: Lunch Friday?'); assert.equal(rd.headers['In-Reply-To'],'<a1@x>'); assert.equal(rd.threadId,'t1');
  for(const bad of [{to:'a@b.co\r\nBcc: e@e.e',subject:'s',body:'b'},{to:'x',subject:'s',body:'b'},{to:'a@b.co',subject:'',body:'b'},{to:'a@b.co',subject:'s',body:' '}]) assert.equal((await run(r,'email_draft',bad)).ok,false);
  const inj=await run(r,'email_draft',{to:'a@b.co',subject:'hi\r\nBcc: evil@x.io',body:'b'}); assert.equal(inj.ok,true); assert.ok(![...r.g.drafts.values()].some(dd=>dd.headers.Bcc),'newline in subject cannot create a Bcc header');
});
test('SEND: off by default; needs a tap-only confirmation showing the real text; denial means the API is never called; success only when Gmail says SENT',async()=>{
  const r=await setup({'mail.compose':true}); const dr=await run(r,'email_draft',{to:'alice@example.com',subject:'Lunch',body:'See you at noon.'});
  let x=await run(r,'email_send_draft',{draft_id:dr.draft_id}); assert.equal(x.needs,'permission'); assert.equal(r.g.sent.length,0);
  await r.pm.setPerm('google','mail.send',true); r.tools.confirmFn=async q=>{ r.asked.push(q); return false; }; r.asked.length=0; x=await run(r,'email_send_draft',{draft_id:dr.draft_id});
  assert.equal(x.denied,true); assert.equal(r.g.sent.length,0); assert.ok(r.asked[0].startsWith(TAP)); assert.match(r.asked[0],/To: alice@example\.com/); assert.match(r.asked[0],/Subject: Lunch/); assert.match(r.asked[0],/See you at noon\./);
  r.tools.confirmFn=async()=>true; r.g.srv.noSentLabel=true; x=await run(r,'email_send_draft',{draft_id:dr.draft_id}); assert.equal(x.ok,false); assert.match(x.error,/did not confirm.*SENT/); r.g.srv.noSentLabel=false;
  x=await run(r,'email_send_draft',{draft_id:dr.draft_id}); assert.equal(x.ok,true); assert.equal(x.sent,true); assert.equal(r.g.sent.length,2,'(the first call really did reach the mock but Gmail did not label it, which LOOI reported as a failure)');
  x=await run(r,'email_send_draft',{draft_id:'ghost'}); assert.equal(x.ok,false); assert.match(x.error,/did not send anything/);
});
test('organize: single archive needs no prompt; bulk shows a summary first; result is spot-checked; a lying API is caught; trash is confirmed and recoverable',async()=>{
  const r=await setup(ALL); r.asked.length=0; let x=await run(r,'email_organize',{ids:['c3'],action:'archive'}); assert.equal(x.ok,true); assert.equal(r.asked.length,0); assert.ok(!r.g.msgs.get('c3').labelIds.includes('INBOX'));
  x=await run(r,'email_organize',{ids:['d4','e5'],action:'archive'}); assert.equal(x.ok,true); assert.match(r.asked[0],/Archive 2 message\(s\)\?/); assert.match(r.asked[0],/• Deals — Flash sale/); assert.match(x.summary,/spot-check 2\/2/);
  r.g.srv.ignoreModify=true; x=await run(r,'email_organize',{ids:['a1','b2'],action:'mark_read'}); assert.equal(x.ok,false,'API said 204 but nothing changed: must not be reported as done'); assert.match(x.error,/did not change, so I can not say it worked/);
  assert.ok(r.g.msgs.get('a1').labelIds.includes('UNREAD')); r.g.srv.ignoreModify=false;
  x=await run(r,'email_organize',{ids:['a1'],action:'mark_read'}); assert.equal(x.ok,true); assert.ok(!r.g.msgs.get('a1').labelIds.includes('UNREAD'));
  r.asked.length=0; x=await run(r,'email_organize',{ids:['h8'],action:'trash'}); assert.equal(x.ok,true); assert.match(r.asked[0],/Move to Trash 1 message/); assert.match(r.asked[0],/recoverable/); assert.ok(r.g.msgs.get('h8').labelIds.includes('TRASH'));
  r.tools.confirmFn=async()=>false; const before=JSON.stringify(r.g.calls.length); x=await run(r,'email_organize',{ids:['f6','g7'],action:'trash'}); assert.equal(x.denied,true); assert.equal(JSON.stringify(r.g.calls.length),before,'denied → no API call');
  r.tools.confirmFn=async()=>true; assert.equal((await run(r,'email_organize',{ids:['f6'],action:'label',label:'Nope'})).ok,false); x=await run(r,'email_organize',{ids:['f6'],action:'label',label:'Receipts'}); assert.equal(x.ok,true); assert.ok(r.g.msgs.get('f6').labelIds.includes('Label_1'));
  x=await run(r,'email_organize',{ids:['f6'],action:'label',label:'Brand New',create_label:true}); assert.equal(x.ok,true); assert.ok(r.g.labels.some(l=>l.name==='Brand New'));
  for(const bad of [{ids:[],action:'archive'},{ids:['a1; DROP'],action:'archive'},{ids:['a1'],action:'delete'},{ids:Array.from({length:101},(_,i)=>'a'+i),action:'archive'}]) assert.equal((await run(r,'email_organize',bad)).ok,false);
});
test('there is NO permanent-delete capability anywhere; organize and send are off until you grant them; drafts (never send) are on by default',async()=>{
  const r=await setup(); assert.ok(!r.tools.names().some(n=>/delete|purge|empty|expunge/.test(n)&&n.startsWith('email'))); assert.ok(!r.g.calls.some(c=>c.method==='DELETE'));
  assert.equal((await run(r,'email_organize',{ids:['a1'],action:'archive'})).needs,'permission'); assert.equal(r.g.calls.length,0); assert.equal(r.pm.conf('google').perms['mail.compose'],true); assert.equal(r.pm.conf('google').perms['mail.send'],false);
});
test('expired token: tools say so plainly (needs sign-in), status flips, dot goes red; 403/429/network are explained; disconnect revokes and clears',async()=>{
  const r=await setup(); r.auth.expire(); let x=await run(r,'email_search',{}); assert.equal(x.ok,false); assert.equal(x.needs,'signin'); assert.equal(r.pm.status('google').state,'needs-signin'); assert.equal(r.pm.dot().state,'err');
  await r.pm.connect('google'); r.g.srv.expired=true; x=await run(r,'email_search',{}); assert.equal(x.needs,'signin'); r.g.srv.expired=false; assert.equal(r.auth.ok,false,'a 401 invalidates the cached token');
  await r.pm.connect('google'); r.g.srv.close(); x=await run(r,'email_search',{}); assert.equal(x.ok,false); assert.match(x.error,/Could not reach Google/);
  await r.pm.disconnect('google'); assert.equal(r.auth.ok,false); assert.equal(r.pm.status('google').state,'disconnected');
});
test('calendar: events for today (cancelled ones dropped, all-day labelled); needs its own permission',async()=>{
  const r=await setup(); const x=await run(r,'calendar_events',{range:'today'}); assert.equal(x.ok,true); assert.deepEqual(x.events.map(e=>e.title),['Standup','Holiday']); assert.equal(x.events[0].location,'Zoom'); assert.match(x.events[1].start,/all day/);
  assert.equal((await run(r,'calendar_events',{date:'11/29'})).ok,false); await r.pm.setPerm('google','cal.read',false); assert.equal((await run(r,'calendar_events',{})).needs,'permission');
});
