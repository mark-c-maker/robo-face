// Eyes / Chat screen modes (js/v5/modes.js + js/ui/chatview.js). jsdom; the convo log, face, choreo and arbiter are fakes.
// These prove the view logic (persistence, events, rendering, sending, safety), not real phone layout or the on-screen keyboard.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {Bus} from '../js/core/bus.js';
import {installModes,KEY} from '../js/v5/modes.js';
import {createChatView} from '../js/ui/chatview.js';

const tick=()=>new Promise(r=>setTimeout(r,5));
function mkStorage(init={}){ const m=new Map(Object.entries(init)); return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m}; }
function rig({stored,entries=[],choreoOk=true}={}){
  const dom=new JSDOM('<!doctype html><head></head><body><canvas id="face"></canvas><div id="caption"></div><div id="status">Tap Start</div><div id="bar"><button id="talk">Start</button></div></body>',{url:'https://looi.example/',pretendToBeVisual:true});
  const doc=dom.window.document, win=dom.window, bus=new Bus(), storage=mkStorage(stored?{[KEY]:stored}:{});
  let id=entries.length; const log=[...entries];
  const convo={all:async()=>[...log],add(role,text,meta={}){ const e={id:++id,ts:Date.now(),role,text,...meta}; log.push(e); bus.emit('convo:add',e); return e; }};
  const resizes=[]; const face={cv:doc.getElementById('face'),ctx:{setTransform(){}},W:0,H:0,resize(){ resizes.push('orig'); }};
  const plays=[], arb=[], typedTexts=[];
  const F={bus,face,convo,typed:t=>typedTexts.push(t),choreo:{play:(m,o)=>{ plays.push([m,o]); return choreoOk?{ok:true}:{ok:false,reason:'unknown'}; }},arbiter:{set:(k,v)=>arb.push([k,v])},env:{muted:()=>true}};
  const events=[]; bus.on('view:change',e=>events.push(e));
  const api=installModes(F,{doc,win,storage});
  return {dom,doc,win,bus,storage,convo,face,resizes,plays,arb,typedTexts,events,api,F};
}
const msgs=d=>[...d.querySelectorAll('#chatview .cv-msg')].map(m=>m.className.replace('cv-msg ','')+':'+m.querySelector('.cv-body').textContent);

test('toggle: starts in eyes, switches to chat and back, persists to localStorage, emits view:change, tells the arbiter, plays the transition move',async()=>{
  const x=rig(); const body=x.doc.body, [eyesB,chatB]=x.doc.querySelectorAll('#viewtog button');
  assert.equal(x.api.view,'eyes'); assert.ok(!body.classList.contains('view-chat')); assert.equal(eyesB.getAttribute('aria-pressed'),'true'); assert.deepEqual(x.arb,[['view','eyes']]); assert.equal(x.events.length,0,'install does not announce a change');
  chatB.click(); await tick();
  assert.equal(x.api.view,'chat'); assert.ok(body.classList.contains('view-chat')); assert.equal(chatB.getAttribute('aria-pressed'),'true');
  assert.equal(x.storage.getItem(KEY),'chat'); assert.deepEqual(x.events,[{view:'chat'}]); assert.deepEqual(x.arb.at(-1),['view','chat']);
  assert.equal(x.plays[0][0],'to_chat'); assert.equal(x.plays[0][1].silent,true,'muted → move plays silently');
  assert.equal(x.api.chat.el.hidden,false); assert.ok(x.doc.getElementById('chatview').isConnected); assert.ok(x.api.chat.head.contains(x.api.el),'toggle docks into the chat header');
  chatB.click(); assert.equal(x.events.length,1,'pressing the active segment is a no-op');
  x.api.toggle(); assert.equal(x.api.el.parentNode,x.doc.body,'toggle floats again in eyes view'); assert.equal(x.api.view,'eyes'); assert.equal(x.storage.getItem(KEY),'eyes'); assert.deepEqual(x.events.at(-1),{view:'eyes'}); assert.equal(x.plays.at(-1)[0],'to_eyes'); assert.equal(x.api.chat.el.hidden,true);
  assert.deepEqual(x.api.set('bogus'),{ok:false,error:'unknown view'}); assert.equal(x.api.view,'eyes');
});

test('restores the saved view on load without replaying a move; tolerates a missing move id and broken storage',async()=>{
  const x=rig({stored:'chat',choreoOk:false}); await tick();
  assert.equal(x.api.view,'chat'); assert.ok(x.doc.body.classList.contains('view-chat')); assert.equal(x.plays.length,0); assert.deepEqual(x.arb,[['view','chat']]);
  assert.deepEqual(x.api.toggle(),{ok:true,view:'eyes',changed:true},'a missing to_eyes move (ok:false) does not block the switch');
  const y=rig({stored:'sideways'}); assert.equal(y.api.view,'eyes','unknown stored value falls back to eyes');
  const dom=new JSDOM('<body></body>'), bus=new Bus(), bad={getItem(){ throw new Error('denied'); },setItem(){ throw new Error('denied'); }};
  const z=installModes({bus,convo:{all:async()=>[]},typed(){}},{doc:dom.window.document,win:dom.window,storage:bad}); assert.equal(z.view,'eyes'); assert.equal(z.set('chat').ok,true,'storage failure never breaks switching');
});

test('chat view renders history from convo (skipping internal event rows) and live convo:add entries, marking proactive lines',async()=>{
  const x=rig({entries:[{id:1,ts:1,role:'user',text:'hi'},{id:2,ts:2,role:'assistant',text:'Hello there!'},{id:3,ts:3,role:'event',text:'internal'}]});
  x.api.set('chat'); await tick();
  assert.deepEqual(msgs(x.doc),['user:hi','assistant:Hello there!']);
  x.convo.add('assistant','Your printer finished.',{via:'event'}); x.convo.add('assistant','Hello there!'); // a second, different entry with equal text still renders (distinct id)
  assert.deepEqual(msgs(x.doc).slice(2),['assistant event:Your printer finished.','assistant:Hello there!']);
  assert.match(x.doc.querySelector('.cv-msg.event .cv-who').textContent,/on its own/);
  x.bus.emit('convo:add',{id:4,ts:4,role:'assistant',text:'Your printer finished.'}); assert.equal(msgs(x.doc).length,4,'duplicate ids are ignored');
  // live entries also arrive while in eyes view, so the list is current when you switch
  x.api.set('eyes'); x.convo.add('user','typed from the sheet'); x.api.set('chat'); await tick();
  assert.equal(msgs(x.doc).at(-1),'user:typed from the sheet');
});

test('send: Enter and the Send button call typed() with trimmed text and clear the input; empty or blank input is ignored; reply replaces the sending placeholder',async()=>{
  const x=rig(); x.api.set('chat'); await tick(); const {input,button}=x.api.chat;
  input.value='   '; input.dispatchEvent(new x.win.KeyboardEvent('keydown',{key:'Enter',bubbles:true})); button.click();
  assert.deepEqual(x.typedTexts,[]); assert.equal(msgs(x.doc).length,0); assert.ok(x.doc.querySelector('.cv-empty'),'empty state shown');
  input.value='  what time is it?  '; input.dispatchEvent(new x.win.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert.deepEqual(x.typedTexts,['what time is it?']); assert.equal(input.value,''); assert.deepEqual(msgs(x.doc),['user pending:what time is it?']); assert.ok(!x.doc.querySelector('.cv-empty'));
  input.value='and the weather'; button.click(); assert.deepEqual(x.typedTexts,['what time is it?','and the weather']); assert.equal(input.value,'');
  // the Brain commits user+assistant to the convo log after replying: the placeholder becomes the real entry, the reply goes above the still-pending one
  x.convo.add('user','what time is it?'); x.convo.add('assistant','[happy] It is 3 pm.');
  assert.deepEqual(msgs(x.doc),['user:what time is it?','assistant:[happy] It is 3 pm.','user pending:and the weather']);
  assert.deepEqual(x.api.chat.pending,['and the weather']);
  x.api.destroy(); // clears the pending 'no reply' timer
});

test('a message that never gets a reply is marked, not silently dropped',async()=>{
  const dom=new JSDOM('<body><div id="status"></div></body>'), doc=dom.window.document, bus=new Bus(), timers=[];
  const cv=createChatView({doc,win:dom.window,bus,convo:{all:async()=>[]},typed(){},timers:{set:(f,ms)=>{ timers.push([f,ms]); return timers.length; },clear(){}}});
  doc.body.append(cv.el); cv.input.value='hello?'; cv.submit(); assert.equal(timers.length,1); timers[0][0]();
  assert.ok(cv.el.querySelector('.cv-msg.failed')); assert.match(cv.el.querySelector('.cv-who').textContent,/no reply/);
  cv.destroy(); assert.ok(!cv.el.isConnected);
});

test('switching back and forth keeps the messages and the pending send; face is re-measured in chat view',async()=>{
  const x=rig({entries:[{id:1,ts:1,role:'user',text:'one'},{id:2,ts:2,role:'assistant',text:'two'}]});
  x.api.set('chat'); await tick(); x.api.chat.input.value='three'; x.api.chat.submit();
  for(let i=0;i<4;i++){ x.api.toggle(); await tick(); }
  assert.equal(x.api.view,'chat'); assert.deepEqual(msgs(x.doc),['user:one','assistant:two','user pending:three']);
  assert.equal(x.doc.querySelectorAll('#chatview').length,1); assert.equal(x.doc.querySelectorAll('#viewtog').length,1);
  // jsdom has no layout (0×0 rect) → the patched resize falls back to v4's; with a real rect it sizes the canvas to the band
  const before=x.resizes.length; x.face.resize(); assert.equal(x.resizes.length,before+1,'falls back to original resize without layout');
  x.face.cv.getBoundingClientRect=()=>({width:400,height:200}); x.win.devicePixelRatio=2; const n=x.resizes.length; x.face.resize();
  assert.equal(x.resizes.length,n,'chat view does not call the full-window resize'); assert.deepEqual([x.face.W,x.face.H,x.face.cv.width,x.face.cv.height],[400,200,800,400]);
  x.api.set('eyes'); const m=x.resizes.length; x.face.resize(); assert.equal(x.resizes.length,m+1,'eyes view uses v4 full-window sizing');
  x.api.destroy(); assert.ok(!x.doc.getElementById('chatview')); assert.ok(!x.doc.getElementById('viewtog')); x.face.resize(); assert.equal(x.resizes.at(-1),'orig');
});

test('XSS-looking messages are rendered as text, never parsed as HTML',async()=>{
  const evil='<img src=x onerror="window.pwned=1"><script>window.pwned=2</script><b>bold</b>';
  const x=rig({entries:[{id:1,ts:1,role:'assistant',text:evil}]}); x.api.set('chat'); await tick();
  x.convo.add('user',evil); x.api.chat.input.value=evil; x.api.chat.submit();
  const list=x.doc.querySelector('#chatview .cv-list');
  assert.equal(list.querySelectorAll('img,script,b').length,0); assert.equal(x.win.pwned,undefined);
  assert.equal(list.querySelectorAll('.cv-body')[0].textContent,evil); assert.equal(list.querySelectorAll('.cv-body').length,3);
  x.api.destroy();
});

test('activity line mirrors #status and brain:tool; spoken lines outside the log appear as a "said" bubble unless the log has them',async()=>{
  const x=rig(); x.api.set('chat'); await tick(); const act=x.api.chat.activity, st=x.doc.getElementById('status'), cap=x.doc.getElementById('caption');
  assert.equal(act.textContent,'Tap Start'); assert.ok(!act.classList.contains('busy'));
  st.textContent='Thinking…'; await tick(); assert.equal(act.textContent,'Thinking…'); assert.ok(act.classList.contains('busy'));
  x.bus.emit('brain:tool',{name:'weather_get'}); assert.equal(act.textContent,'Working on it… (weather get)'); assert.ok(act.classList.contains('busy'));
  st.textContent='Listening…'; await tick(); assert.ok(!act.classList.contains('busy'));
  // a normal reply: caption shows it, then convo:add arrives → no extra bubble
  cap.textContent='It is sunny.'; await tick(); x.convo.add('assistant','[happy] It is sunny.'); await new Promise(r=>setTimeout(r,1600));
  assert.deepEqual(msgs(x.doc),['assistant:[happy] It is sunny.']);
  // a director line that never reaches the convo log
  cap.textContent='Hey, you left some lights on. <b>Want them off?</b>'; await new Promise(r=>setTimeout(r,1600));
  assert.equal(msgs(x.doc).at(-1),'assistant said:Hey, you left some lights on. <b>Want them off?</b>'); assert.equal(x.doc.querySelectorAll('#chatview b').length,0);
  cap.textContent='You: hello'; await new Promise(r=>setTimeout(r,1600)); assert.equal(msgs(x.doc).length,2,'the user caption is not echoed');
  x.api.destroy();
});

test('on-screen keyboard: visualViewport shrink lifts the chat panel (--kb) and hides the bottom bar; closing restores it',async()=>{
  const dom=new JSDOM('<body><canvas id="face"></canvas><div id="bar"></div></body>',{pretendToBeVisual:true}), win=dom.window, ls=new Map();
  Object.defineProperty(win,'innerHeight',{value:844,configurable:true});
  const vv=new win.EventTarget(); Object.assign(vv,{height:844,offsetTop:0}); Object.defineProperty(win,'visualViewport',{value:vv,configurable:true});
  const face={cv:win.document.getElementById('face'),ctx:{setTransform(){}},n:0,resize(){ this.n++; }};
  const m=installModes({bus:new Bus(),face,convo:{all:async()=>[]},typed(){}},{doc:win.document,win,storage:{getItem:k=>ls.get(k)??null,setItem:(k,v)=>ls.set(k,v)}});
  m.set('chat'); const root=win.document.documentElement, body=win.document.body;
  vv.height=500; vv.dispatchEvent(new win.Event('resize')); assert.equal(root.style.getPropertyValue('--kb'),'344px'); assert.ok(body.classList.contains('kb-open'));
  const n=face.n; vv.height=520; vv.offsetTop=20; vv.dispatchEvent(new win.Event('scroll')); assert.equal(root.style.getPropertyValue('--kb'),'304px'); assert.equal(root.style.getPropertyValue('--vvtop'),'20px'); assert.ok(face.n>n,'face band re-measured');
  vv.height=844; vv.offsetTop=0; vv.dispatchEvent(new win.Event('resize')); assert.equal(root.style.getPropertyValue('--kb'),'0px'); assert.ok(!body.classList.contains('kb-open'));
  vv.height=800; vv.dispatchEvent(new win.Event('resize')); assert.ok(!body.classList.contains('kb-open'),'a small change (URL bar) is not a keyboard');
  m.destroy();
});
test('interim speech in #caption (user talking) never becomes a "LOOI said" bubble; LOOI lines spoken aloud still do',async()=>{
  const dom=new JSDOM('<body><div id="status"></div><div id="caption"></div></body>'), doc=dom.window.document, bus=new Bus(), voice={speaking:false};
  const cv=createChatView({doc,win:dom.window,bus,convo:{all:async()=>[]},typed(){},speaking:()=>voice.speaking}); doc.body.append(cv.el); await cv.show();
  const cap=doc.getElementById('caption'), said=()=>[...cv.el.querySelectorAll('.cv-msg.said .cv-body')].map(b=>b.textContent);
  cap.textContent='turn off the'; await tick(); cap.textContent='You: turn off the lights'; await new Promise(r=>setTimeout(r,1600));
  assert.deepEqual(said(),[],'interim then final: nothing attributed to LOOI');
  cap.textContent='what is the'; await new Promise(r=>setTimeout(r,1600)); assert.deepEqual(said(),[],'interim left alone while not speaking');
  voice.speaking=true; cap.textContent='Hey, you left some lights on.'; await new Promise(r=>setTimeout(r,1600));
  assert.deepEqual(said(),['Hey, you left some lights on.']);
  cv.destroy();
});
