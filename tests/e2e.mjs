// End-to-end browser test (dev only). Needs Playwright: npm i -D playwright && npx playwright install chromium
// Serves the folder, stubs speech APIs, and intercepts api.groq.com with scripted replies. Run: node tests/e2e.mjs
import {createRequire} from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path'; import {fileURLToPath} from 'url';
const require=createRequire(import.meta.url); let pw; try{ pw=require('playwright'); }catch{ pw=createRequire('/opt/npm-tools/node_modules/')('playwright'); }
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((q,s)=>{ const f=path.join(ROOT,q.url.split('?')[0].replace(/^\/$/,'/index.html')); fs.readFile(f,(e,d)=>{ if(e){ s.writeHead(404); s.end(); } else{ s.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'}); s.end(d); } }); });
await new Promise(r=>srv.listen(0,r)); const URL_=`http://localhost:${srv.address().port}/index.html`;
let pass=0,fail=0; const ok=(c,m)=>{ if(c){ pass++; console.log('  ✓',m); } else{ fail++; console.log('  ✗ FAIL:',m); } };
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const LAUNCH={args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']};
// Playwright's own Chromium if installed (npx playwright install chromium), otherwise an installed Edge or Chrome (no extra download on Windows).
let browser; for(const o of [{},{channel:'msedge'},{channel:'chrome'}]){ try{ browser=await pw.chromium.launch({...LAUNCH,...o}); break; }catch(e){ if(o.channel==='chrome') throw e; } }
const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true}); const page=await ctx.newPage();
const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message)); page.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource|net::ERR|^INFO: Created TensorFlow Lite/.test(m.text())) errors.push('console.error: '+m.text()); });
await ctx.addInitScript(()=>{
  window.__spoken=[]; const synth={speak(u){ window.__spoken.push(u.text); setTimeout(()=>u.onend&&u.onend(),30); },cancel(){},getVoices:()=>[],onvoiceschanged:null,speaking:false};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
  window.SpeechSynthesisUtterance=class{ constructor(t){ this.text=t; } };
  const SRstub=class{ constructor(){ window.__sr=this; } start(){ this.started=true; } abort(){} }; window.webkitSpeechRecognition=SRstub; window.SpeechRecognition=SRstub;
  window.say=(text,fin=true)=>window.__sr.onresult({resultIndex:0,results:[Object.assign([{transcript:text}],{isFinal:fin})]});
});
// ---- scripted Groq ----
let groqQueue=[]; const groqLog=[];
await page.route('https://api.groq.com/**',async route=>{ const body=JSON.parse(route.request().postData()); groqLog.push(body); const next=groqQueue.shift()||{content:'[happy] (no script)'};
  await route.fulfill({status:next.status||200,contentType:'application/json',body:JSON.stringify(next.status?{error:{message:'x'}}:{choices:[{message:{content:next.content??null,...(next.tool_calls?{tool_calls:next.tool_calls}:{})}}],usage:{prompt_tokens:900,completion_tokens:100,total_tokens:1000}})}); });
// v5: no real third-party traffic in tests. ESPN (which also blocks headless browsers at its CDN), Spotify, Open-Meteo and MediaPipe get canned answers.
const extLog=[]; await page.route(/^https:\/\/(site\.api\.espn\.com|api\.spotify\.com|accounts\.spotify\.com|api\.open-meteo\.com|geocoding-api\.open-meteo\.com|sports\.core\.api\.espn\.com|gmail\.googleapis\.com|www\.googleapis\.com)\//,async route=>{ extLog.push(route.request().url()); await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({events:[],items:[],results:[],emailAddress:'me@example.com'})}); });
const tc=(name,args,id='t1')=>({tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]});
const L=()=>page.evaluate(()=>window.__looi);
const ev=(fn,arg)=>page.evaluate(fn,arg);
const typed=async t=>{ await page.click('#menu'); await page.waitForSelector('#sheet[open] .tab.on'); if(!(await page.textContent('.tab.on')).includes('Chat')) await page.click('.tab:has-text("Chat")'); await page.waitForSelector('#chat-in'); await wait(120); await page.fill('#chat-in',t); await page.click('#sheet-body button:has-text("Send")'); };
await page.goto(URL_); await page.evaluate(()=>{ localStorage.groq_key='gsk_test'; localStorage.muted='0'; }); await page.reload(); await wait(800);

console.log('A. boot + every tab renders');
ok(await ev(()=>!!window.__looi),'app booted'); ok(await ev(()=>window.__looi.store.persistent),'IndexedDB persistent');
const st=await ev(()=>window.__looi.reg.stats()); ok(st.total>=170&&st.moves>=60,`registry ${JSON.stringify(st)}`);
await page.click('#menu'); for(const t of ['Chat','Memory','Tasks','Files','Moves','Log','Me']){ await page.click(`.tab:has-text("${t}")`); await wait(120); const txt=await page.textContent('#sheet-body'); ok(txt.length>10&&!txt.includes('[object')&&!txt.includes('undefined')&&!txt.includes('NaN'),`tab "${t}" renders cleanly`); }
await page.click('#sheet-close');

console.log('B. typed chat → remember tool → provenance + persistence across reload');
groqQueue=[{...tc('remember',{text:'Likes lo-fi music',category:'preference',quote:'I really like lo-fi music'})},{content:'[happy] Lo-fi it is.'}];
await typed('I really like lo-fi music, remember that'); await wait(600);
ok((await ev(()=>document.getElementById('caption').textContent)).includes('Lo-fi it is'),'caption shows reply'); ok(groqLog[0].tools.some(t=>t.function.name==='remember')&&groqLog[0].tools.length<20&&groqLog[0].messages.at(-1).content.includes('[now:'),'request carries the routed tools (v5: only what is needed) + context');
let mem=await ev(()=>window.__looi.memory.all()); ok(mem.length===1&&mem[0].source==='user'&&mem[0].quote.includes('lo-fi'),'memory saved with quote + source=user');
await page.click('#menu'); await page.click('.tab:has-text("Memory")'); await wait(150); ok((await page.textContent('#sheet-body')).includes('Likes lo-fi music')&&(await page.textContent('#sheet-body')).includes('you said it'),'Memory tab shows it labelled'); await page.click('#sheet-close');
await page.reload(); await wait(800); mem=await ev(()=>window.__looi.memory.all()); ok(mem.length===1,'memory survives reload'); ok(await ev(()=>window.__looi.brain.hist.length)===2,'short-term history re-seeded after reload');

console.log('C. invented memory is rejected');
groqQueue=[{...tc('remember',{text:'Loves skydiving',quote:'I love skydiving'})},{content:"[sad] I couldn't save that."}]; await typed('what is 2+2'); await wait(600);
ok((await ev(()=>window.__looi.memory.all())).length===1,'no invented memory stored'); ok((await ev(()=>window.__looi.actionlog.recent())).some(a=>a.tool==='remember'&&a.status==='error'),'rejection logged');

console.log('D. file creation → toast → real download');
groqQueue=[{...tc('create_file',{name:'Shopping list',format:'txt',content:'eggs\nmilk\nbread'})},{content:'[happy] Your list is in Downloads.'}]; await typed('make a shopping list file'); await wait(700);
ok(await page.isVisible('#toast.show'),'toast shown'); ok((await page.textContent('#toast')).includes('Shopping-list.txt'),'toast names the file');
const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#toast button')]); ok(dl.suggestedFilename()==='Shopping-list.txt','browser download has the right name'); ok(fs.readFileSync(await dl.path(),'utf8')==='eggs\nmilk\nbread','downloaded content is exact');
groqQueue=[{...tc('create_file',{name:'items',format:'csv',rows:[['item','qty'],['eggs, large',12]]})},{content:'[happy] CSV ready.'}]; await typed('make a csv'); await wait(600);
const csv=await ev(async()=>{ const f=await window.__looi.files.find('items'); return [f.content,[...new Uint8Array(await window.__looi.files.blob(f).arrayBuffer()).slice(0,3)]]; }); ok(csv[0]==='item,qty\r\n"eggs, large",12\r\n'&&csv[1].join()==='239,187,191','CSV quoted correctly and has Excel BOM');
await page.click('#menu'); await page.click('.tab:has-text("Files")'); await wait(150); ok((await page.textContent('#sheet-body')).includes('Shopping-list.txt'),'Files tab lists it'); await page.click('#sheet-close');

console.log('E. reminder fires while open, is logged, shows a toast');
groqQueue=[{...tc('set_reminder',{text:'stretch your legs',in_seconds:2})},{content:'[happy] I will remind you in two seconds.'}]; await typed('remind me in 2 seconds to stretch'); await wait(3600);
ok((await ev(()=>window.__looi.actionlog.recent())).some(a=>a.tool==='reminder_due'&&a.result==='fired'),'reminder fired + logged'); ok((await page.textContent('#toast')).includes('stretch your legs'),'reminder toast');
ok((await ev(()=>window.__looi.choreo.last.has('alarm'))),'alarm animation played');

console.log('F. confirmation gate (UI no, UI yes)');
groqQueue=[{...tc('clear_memory',{})},{content:'[sad] Okay, leaving them.'}]; await typed('forget everything'); await page.waitForSelector('#confirm[open]'); ok((await page.textContent('#confirm-q')).includes('ALL memories'),'dialog states exactly what will happen');
await page.click('#confirm-no'); await wait(500); ok((await ev(()=>window.__looi.memory.all())).length===1,'denied → memory intact'); ok((await ev(()=>window.__looi.actionlog.recent())).some(a=>a.tool==='clear_memory'&&a.status==='denied'),'denial logged');
groqQueue=[{...tc('clear_memory',{})},{content:'[happy] Cleared.'}]; await typed('yes really forget everything'); await page.waitForSelector('#confirm[open]'); await page.click('#confirm-yes'); await wait(500);
ok((await ev(()=>window.__looi.memory.all())).length===0,'approved → memory cleared');

console.log('G. voice path (stubbed recognition): wake word → reply with tags → moves + hub + auto-sleep');
await page.click('#talk'); await wait(200); ok(await ev(()=>window.__looi.state().mode)==='asleep','Start → asleep, listening for wake word'); ok(await ev(()=>window.__sr.started),'recognition started');
await ev(()=>window.say('hey looi')); await wait(300); ok(await ev(()=>window.__looi.state().mode)==='awake','wake word wakes it');
groqQueue=[{content:'[happy][laugh] Ha, good one. [nod]'}]; await ev(()=>{ window.__spoken.length=0; window.say('tell me a joke'); }); await wait(900);
ok((await ev(()=>window.__spoken)).some(s=>s.includes('good one')),'reply was spoken (tags stripped)'); ok(!(await ev(()=>window.__spoken)).some(s=>s.includes('[')),'no tag text leaked into speech');
ok(await ev(()=>window.__looi.choreo.last.has('laugh')),'[laugh] move played'); ok((await ev(()=>window.__looi.actionlog.recent())).some(a=>a.tool==='hub.nod'),'[nod] reached the (simulated) hub and was logged');
groqQueue=[{...tc('clear_memory',{})},{content:'[happy] Done.'}]; await ev(()=>window.say('wipe all my memories')); await page.waitForSelector('#confirm[open]'); await ev(()=>window.say('yes')); await wait(600);
ok(!(await page.isVisible('#confirm[open]')),'voice "yes" answered the dialog'); ok((await ev(()=>window.__looi.actionlog.recent())).some(a=>a.tool==='clear_memory'&&a.status==='ok'),'approved by voice → executed');
await wait(11500); ok(await ev(()=>window.__looi.state().mode)==='asleep','auto-sleeps after silence'); ok(await ev(()=>window.__looi.choreo.last.has('fallasleep')),'fall-asleep animation played');

console.log('H. director: quiet helper by default (no AI, no wake); chatty mode: owner walks in while asleep → wakes, waves, greets via AI');
await ev(()=>{ window.__looi.proactive.cfg.quiet.on=false; window.__looi.proactive.lastSpeak=0; window.__spoken.length=0; });
{ const n0=groqLog.length; await ev(()=>window.__looi.director.onVision({type:'arrive'})); await wait(1200);
  ok(groqLog.length===n0,'default (chatty mode off): an arrival costs no AI request'); ok(await ev(()=>window.__looi.state().mode)==='asleep','and does not wake LOOI up'); ok((await ev(()=>window.__spoken)).length===0,'and says nothing (nothing to report yet)'); }
await ev(()=>{ window.__looi.proactive.cfg.aiChatter=true; window.__looi.director.leftAt=0; });   // pretend the earlier reminder was long ago (the 45 s minimum gap would otherwise, correctly, suppress the greeting)
groqQueue=[{content:'[happy] Hey, there you are!'}]; await ev(()=>window.__looi.director.onVision({type:'arrive'})); await wait(1200);
ok(await ev(()=>window.__looi.state().mode)==='awake','woke up on arrival'); ok(await ev(()=>window.__looi.choreo.last.has('wakeup')&&window.__looi.choreo.last.has('hello')),'wakeup + hello played'); ok((await ev(()=>window.__spoken)).some(s=>s.includes('there you are')),'greeted out loud');
ok(groqLog.at(-1).messages.at(-1).content.includes('walked in'),'AI was told the event'); ok(groqLog.at(-1).tools===undefined,'proactive turn sent no tools');
await ev(()=>{ window.__looi.proactive.cfg.aiChatter=false; });

console.log('I. moves library + touch + camera failure handling + mute');
await page.click('#menu'); await page.click('.tab:has-text("Moves")'); await page.fill('#sheet-body input',''); await page.click('#sheet-body .chip:text-is("sneeze")'); await page.click('#sheet-body .mvdetail button'); await wait(700); ok(await ev(()=>window.__looi.choreo.current==='sneeze'||window.__looi.choreo.last.has('sneeze')),'library button plays the move');
await ev(()=>window.__looi.choreo.stop()); const cv=await page.$('#face'); const bb=await cv.boundingBox(); await page.mouse.click(bb.x+100,bb.y+300); await wait(150); ok(await ev(()=>window.__looi.choreo.last.has('boop')),'tap → boop');
await page.click('#cam'); for(let i=0;i<40&&!(await ev(()=>window.__looi.vision.on||/fail/i.test(document.getElementById('status').textContent)));i++) await wait(500);
{ const camOn=await ev(()=>window.__looi.vision.on), st=await page.textContent('#status'); // CDN reachable + fake camera → it really starts; otherwise the failure must be reported
  ok(camOn||/fail/i.test(st),camOn?'camera + MediaPipe started (fake device)':'camera/vision failure is reported, app keeps running');
  if(camOn){ await wait(2500); ok(await ev(()=>window.__looi5.tap.ts>0&&window.__looi5.tap.live),'v5 vision tap receives frames from the same models (no duplicate load)'); await page.click('#cam'); await wait(300); ok(!(await ev(()=>window.__looi.vision.on)),'camera turns off'); } }
await page.click('#mute'); ok(await ev(()=>window.__looi.sfx.on===false),'mute silences sound effects too'); await page.click('#mute');

console.log('J. key errors surface to the user');
groqQueue=[{status:401}]; await ev(()=>window.__looi.state()); await typed('hello'); await wait(500); ok((await page.textContent('#status')).includes('rejected the key'),'401 → clear message');
console.log('K. v5 part 2: modes, new tabs, tools behave honestly without accounts/camera');
const v5=await ev(()=>({ok:!!window.__looi5,failed:window.__looi5?.failed||[],stats:window.__looi.reg.stats(),tabs:[...document.querySelectorAll('#sheet-tabs .tab')].map(t=>t.textContent)}));
ok(v5.ok&&v5.failed.length===0,'every v5 feature installed'+(v5.failed.length?': failed '+v5.failed.join(', '):'')); ok(v5.stats.total>=300,`animation registry ${JSON.stringify(v5.stats)} (target 300+)`);
await page.click('#menu'); const tabs=await ev(()=>[...document.querySelectorAll('#sheet-tabs .tab')].map(t=>t.textContent));
for(const t of ['Services','Home','Music','Sports','Printer','Games']){ ok(tabs.includes(t),`tab "${t}" exists`); if(!tabs.includes(t)) continue; await page.click(`.tab:text-is("${t}")`); await wait(400); const txt=await page.textContent('#sheet-body'); ok(txt.length>20&&!txt.includes('[object')&&!/\bundefined\b/.test(txt)&&!txt.includes('NaN'),`tab "${t}" renders cleanly`); }
await page.click('.tab:text-is("Me")'); await wait(300); ok(/battery/i.test(await page.textContent('#sheet-body')),'Me tab shows battery awareness (real status or "not supported")');
{ const me=await page.textContent('#sheet-body'); ok(/Quiet helper/.test(me)&&/AI credits/.test(me),'Me tab starts with Quiet helper + AI credits');
  { const m=me.match(/Today: [^.]*\./); ok(m&&/Today: [1-9][\d.]*k tokens in [1-9]\d* requests?/.test(m[0]),'credits line counts the AI requests made in this test: '+(m?m[0]:me.slice(0,120))); } ok(await page.$('#sheet-body .hp-week .hp-day')!==null,'7-day chart is drawn');
  const chatty=await page.$('#sheet-body input[aria-label^="Chatty mode"]'); ok(chatty&&!(await chatty.isChecked()),'chatty mode switch exists and is off by default');
  ok(await ev(()=>!!document.getElementById('glance')),'glance line element is on the page'); }
await page.click('.tab:text-is("Memory")'); await wait(300); ok(/objects/i.test(await page.textContent('#sheet-body')),'Memory tab has the learned-objects section'); await page.click('#sheet-close');
// 3D memory map
await ev(async()=>{ const m=window.__looi.memory; await m.add({text:'Likes building LEGO robots',cat:'preference',source:'user-manual'}); await m.add({text:'Working on a robot dragster',cat:'project',source:'user-manual'}); await m.add({text:'Name is Mark',cat:'profile',source:'user-manual'}); });
await page.click('#menu'); await page.click('.tab:text-is("Memory")'); await page.waitForSelector('#sheet-body canvas.mm-cv'); await wait(1500);
ok(/Memory map/.test(await page.textContent('#sheet-body'))&&/3 memories/.test(await page.textContent('.mm-head')),'3D memory map is at the top of the Memory tab with real counts');
ok(await ev(()=>{ const c=document.querySelector('canvas.mm-cv'), x=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let lit=0; for(let i=3;i<x.length;i+=4) if(x[i]>0) lit++; return lit>200; }),'the map actually draws (non-blank canvas)');
await ev(()=>{ const L=window.__looi5.F.memmap.live; L.select(L.g.nodes.find(x=>x.id.startsWith('m'))); }); await wait(200);
ok(/Likes building LEGO robots|Working on a robot dragster|Name is Mark/.test(await page.textContent('.mm-card')),'selecting a star shows that memory as text');
const box=await (await page.$('canvas.mm-cv')).boundingBox(); const yaw0=await ev(()=>window.__looi5.F.memmap.live.yaw); await page.mouse.move(box.x+100,box.y+100); await page.mouse.down(); await page.mouse.move(box.x+180,box.y+120,{steps:5}); await page.mouse.up();
ok(Math.abs((await ev(()=>window.__looi5.F.memmap.live.yaw))-yaw0)>.3,'dragging rotates the map');
await page.click('.mm-fs'); ok(await ev(()=>document.querySelector('.mm-wrap').classList.contains('mm-full')),'full-screen map'); await page.click('.mm-fs');
await page.click('.tab:text-is("Tasks")'); await wait(300); await wait(300); ok(await ev(()=>{ const L=window.__looi5.F.memmap.live; return !L||L.raf===0; }),'leaving the tab leaves no map animation running');
// scrolling: a re-render of the same tab keeps the scroll position (Services used to jump to the top)
await page.click('.tab:text-is("Services")'); await wait(600); await ev(()=>{ document.getElementById('sheet-body').scrollTop=500; }); const y0=await ev(()=>document.getElementById('sheet-body').scrollTop);
await ev(async()=>{ await window.__looi.ui.render(); }); await wait(300); ok(y0>0&&Math.abs((await ev(()=>document.getElementById('sheet-body').scrollTop))-y0)<2,`re-render keeps the scroll position (${y0})`);
await page.click('.tab:text-is("Tasks")'); await wait(300); ok(await ev(()=>document.getElementById('sheet-body').scrollTop)===0,'switching tabs starts at the top');
// ---- Services tab v5.2: cards with a header On/Off switch, results printed on the card, busy buttons ----
await page.click('.tab:text-is("Services")'); await wait(500);
{ const card=id=>page.locator(`[data-id="${id}"]`); const res=async id=>(await card(id).locator('.sv-res').allTextContents()).join(' ');
  ok(await page.locator('#sheet-body details').count()===0,'no collapsing sections that hide switches');
  ok(await page.locator('.sv-card,.sv-mini').count()>=5&&await page.locator('.sv-card .sv-head input[role=switch], .sv-mini input[role=switch]').count()===await page.locator('.sv-card,.sv-mini').count(),'every service has an On/Off switch');
  // a connected Google card shows its permission switches; drafts on by default, sending off
  await ev(async()=>{ const pm=window.__looi5.pm; await pm.setConfig('google',{clientId:'1-abc.apps.googleusercontent.com',email:'me@example.com'}); pm.cfg.google.enabled=true; const a=pm.get('google').api.auth; a.tok='x'; a.exp=Date.now()+3e6; await window.__looi.ui.render(); }); await wait(400);
  const perms=await card('google').locator('.sv-row input[role=switch]').evaluateAll(xs=>xs.map(c=>({l:c.getAttribute('aria-label'),on:c.checked})));
  ok(perms.length>=5&&/Connected/.test(await card('google').locator('.sv-pill').textContent()),'connected Google card shows "Connected" and its permission switches');
  ok(perms.find(b=>/drafts/i.test(b.l))?.on===true&&perms.find(b=>/^Send/i.test(b.l))?.on===false,'drafts on by default, sending off');
  await ev(async()=>{ const a=window.__looi5.pm.get('google').api.auth; a.tok=null; a.exp=0; await window.__looi.ui.render(); }); await wait(300);
  ok(/Sign-in needed/.test(await card('google').locator('.sv-pill').textContent())&&await card('google').locator('button',{hasText:'Sign in to Google again'}).count()===1,'expired Google sign-in: pill says so and there is a big "Sign in to Google again" button');
  // Google ON with a fake Google sign-in that first falsely reports "window closed" (what phones do) and answers later: must end ON
  await ev(()=>{ window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>{ setTimeout(()=>o.error_callback({type:'popup_closed'}),50); setTimeout(()=>o.callback({access_token:'x',expires_in:3600,scope:o.scope}),900); }}),revoke:(t,cb)=>cb()}}}; });
  await ev(async()=>{ const pm=window.__looi5.pm; pm.cfg.google.enabled=false; await window.__looi.ui.render(); }); await wait(300);
  await card('google').locator('.sv-head .sv-sw').click(); await wait(400);
  ok(await card('google').locator('.sv-wait').count()===1,'while Google sign-in is open the card says "Waiting for Google…" with Cancel');
  await wait(1200); ok(await ev(()=>window.__looi5.pm.conf('google').enabled)===true&&await card('google').locator('.sv-head input[role=switch]').isChecked(),'Google stays ON after a false "window closed" (the bug that switched it off)');
  ok(/✓/.test(await res('google')),'result printed on the card: '+(await res('google')).slice(0,60));
  // switch OFF / ON on a built-in feature
  await card('planner').locator('.sv-sw').click(); await wait(400); ok(await ev(()=>window.__looi5.pm.conf('planner').enabled)===false,'switch OFF pauses a feature');
  await card('planner').locator('.sv-sw').click(); await wait(400); ok(await ev(()=>window.__looi5.pm.conf('planner').enabled)===true,'switch ON turns it back on');
  // Google ON without a client ID: stays off and says why ON THE CARD
  await ev(async()=>{ const pm=window.__looi5.pm; await pm.setConfig('google',{clientId:''}); pm.cfg.google.enabled=false; const a=pm.get('google').api.auth; a.tok=null; a.exp=0; await window.__looi.ui.render(); }); await wait(300);
  await card('google').locator('.sv-head .sv-sw').click(); await wait(600);
  ok(await ev(()=>window.__looi5.pm.conf('google').enabled)===false&&!(await card('google').locator('.sv-head input[role=switch]').isChecked()),'Google switch without a client ID stays off'); ok(/client ID/i.test(await res('google')),'and the card says why');
  // a button shows it is working (spinner) and its result lands on the card
  await ev(()=>window.__looi5.pm.setConfig('weather',{lat:40.3,lon:-76.6,label:'Test town'})); await page.route(/api\.open-meteo\.com\/v1\/forecast/,async r=>{ await new Promise(x=>setTimeout(x,600)); await r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"results":[]}'}); });
  const test=card('weather').locator('button',{hasText:'Test now'}); await test.click(); await wait(150);
  ok(await test.evaluate(b=>b.classList.contains('busy')&&b.disabled),'a pressed button shows it is busy (spinner) and cannot be double-tapped');
  await wait(1200); ok((await res('weather')).length>3,'its result is printed on the card: '+(await res('weather')).slice(0,60)); await page.unroute(/api\.open-meteo\.com\/v1\/forecast/);
  // messages ("toasts") are visible above the menu now
  await ev(()=>window.__looi.ui.toast('hello from a toast')); await wait(200);
  ok(await ev(()=>{ const t=document.getElementById('toast'); const r=t.getBoundingClientRect(); const top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2); return t.closest('dialog[open]')&&t.contains(top); }),'toasts appear ABOVE the open menu (they used to be hidden behind it)');
  // type in a field, then tap a button straight away with a finger-like tap: the tap must land
  const fld=card('weather').locator('.sv-fld input').first(); await fld.fill('Nowhereville'); const was=await ev(()=>window.__looi5.pm.conf('weather').enabled), r0=await res('weather');
  { const bb=await card('weather').locator('.sv-head .sv-sw').boundingBox(); await page.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2); await page.mouse.down(); await wait(150); await page.mouse.up(); } await wait(900);
  ok(await ev(()=>window.__looi5.pm.conf('weather').config.place)==='Nowhereville','typed value saved when focus left the field');
  ok((await ev(()=>window.__looi5.pm.conf('weather').enabled))!==was||(await res('weather'))!==r0,'the very first tap right after typing was not lost (the switch reacted)'); }
await page.click('#sheet-close');
// Eyes ↔ Chat
await page.click('#viewtog button[data-view="chat"]'); await wait(300); ok(await ev(()=>document.body.classList.contains('view-chat')&&!document.getElementById('chatview').hidden),'chat view opens from the face screen');
ok((await page.textContent('#chatview')).includes('Lo-fi it is')||(await ev(()=>document.querySelectorAll('#chatview [class*=msg], #chatview li, #chatview .m').length))>0,'chat view shows the existing conversation');
groqQueue=[{content:'[happy] Typed in chat mode, got it.'}]; await page.fill('#chatview input','hello from chat mode'); await page.keyboard.press('Enter'); await wait(900);
ok((await page.textContent('#chatview')).includes('Typed in chat mode'),'reply appears in chat view'); ok((await page.inputValue('#chatview input'))==='','input cleared after send');
const histN=await ev(()=>window.__looi.brain.hist.length); await page.click('#viewtog button[data-view="eyes"]'); await wait(300); ok(await ev(()=>!document.body.classList.contains('view-chat')),'back to eyes'); ok(await ev(()=>window.__looi.brain.hist.length)===histN,'switching views keeps the conversation');
await page.click('#viewtog button[data-view="chat"]'); await page.reload(); await wait(1200); ok(await ev(()=>document.body.classList.contains('view-chat')),'view choice survives reload'); await page.click('#viewtog button[data-view="eyes"]'); await wait(200);
// honest tool behaviour with nothing connected
const T=(n,a)=>ev(([n,a])=>window.__looi.tools.run(n,a,{source:'test'}),[n,a]);
let r=await T('music_now',{}); ok(r.ok===false&&/spotify|connect|services/i.test(r.error||''),'Spotify not connected → says so (no invented song): '+(r.error||'').slice(0,60));
r=await T('object_learn',{name:'screwdriver'}); ok(r.ok===false,'teach-an-object with the camera off → refuses honestly: '+String(r.error||r.question||'').slice(0,60)); ok((await ev(()=>window.__looi.store.all('objects'))).length===0,'nothing saved');
r=await T('printer_status',{}); ok(r.ok===false||/not (set up|configured)|no camera/i.test(JSON.stringify(r)),'printer not set up → says so');
r=await T('game_start',{game:'rps'}); ok(r.ok===false&&/camera/i.test(JSON.stringify(r)),'game needs the camera → says so');
r=await T('battery_status',{}); ok(r&&(r.supported===false||typeof r.level==='number'||typeof r.level_pct==='number'||r.ok===false),'battery_status returns real data or "unsupported": '+JSON.stringify(r).slice(0,80));
r=await T('sports_scores',{}); ok(r&&r.ok!==undefined&&!/touchdown|won|lost/i.test(JSON.stringify(r)),'sports tool answers from the (stubbed, empty) data without inventing games: '+JSON.stringify(r).slice(0,90)); ok(extLog.some(u=>u.includes('espn')),'sports talked to ESPN (stubbed in this test)');
ok(!extLog.some(u=>/\/teams\/\d+(\?|$)/.test(u)),'no request to ESPN /teams/<id> (blocked by CORS in real browsers)');
// a saved Gmail draft shows a REAL "Send…" button (the AI once told the owner to tap a paper-plane icon that doesn't exist)
await page.click('#viewtog button[data-view="chat"]'); await wait(300);
await ev(()=>window.__looi5.F.bus.emit('plugin:done',{plugin:'google',tool:'email_draft',args:{},result:{ok:true,draft_id:'d1',to:'a@b.co',subject:'Trash day',how_to_send:'x'}})); await wait(300);
ok(await ev(()=>{ const t=document.getElementById('toast'), b=t.querySelector('button'); if(!t.classList.contains('show')||!b||b.textContent!=='Send…') return false; const r=b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)); }),'a saved draft shows a visible, tappable "Send…" button (chat view)');
ok(/Draft saved: "Trash day"/.test(await page.textContent('#toast')),'and says it is not sent yet');
await page.click('#viewtog button[data-view="eyes"]'); await wait(200);
console.log('L. page health'); ok(errors.length===0,'no page/console errors'+(errors.length?': '+errors.join(' | '):''));
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
