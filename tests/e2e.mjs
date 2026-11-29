// End-to-end browser test (dev only). Needs Playwright: npm i -D playwright && npx playwright install chromium
// Serves the folder, stubs speech APIs, and intercepts api.groq.com with scripted replies. Run: node tests/e2e.mjs
import {createRequire} from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path'; import {fileURLToPath} from 'url';
const require=createRequire(import.meta.url); let pw; try{ pw=require('playwright'); }catch{ pw=createRequire('/opt/npm-tools/node_modules/')('playwright'); }
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((q,s)=>{ const f=path.join(ROOT,q.url.split('?')[0].replace(/^\/$/,'/index.html')); fs.readFile(f,(e,d)=>{ if(e){ s.writeHead(404); s.end(); } else{ s.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'}); s.end(d); } }); });
await new Promise(r=>srv.listen(0,r)); const URL_=`http://localhost:${srv.address().port}/index.html`;
let pass=0,fail=0; const ok=(c,m)=>{ if(c){ pass++; console.log('  ✓',m); } else{ fail++; console.log('  ✗ FAIL:',m); } };
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await pw.chromium.launch({args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']});
const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true}); const page=await ctx.newPage();
const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message)); page.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource|net::ERR/.test(m.text())) errors.push('console.error: '+m.text()); });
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
  await route.fulfill({status:next.status||200,contentType:'application/json',body:JSON.stringify(next.status?{error:{message:'x'}}:{choices:[{message:{content:next.content??null,...(next.tool_calls?{tool_calls:next.tool_calls}:{})}}]})}); });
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
ok((await ev(()=>document.getElementById('caption').textContent)).includes('Lo-fi it is'),'caption shows reply'); ok(groqLog[0].tools.length>=20&&groqLog[0].messages.at(-1).content.includes('[now:'),'request carries tools + context');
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

console.log('H. director: owner walks in while asleep (quiet hours off) → wakes, waves, greets via AI');
await ev(()=>{ window.__looi.proactive.cfg.quiet.on=false; window.__looi.proactive.lastSpeak=0; window.__spoken.length=0; });   // pretend the earlier reminder was long ago (the 45 s minimum gap would otherwise, correctly, suppress the greeting)
groqQueue=[{content:'[happy] Hey, there you are!'}]; await ev(()=>window.__looi.director.onVision({type:'arrive'})); await wait(1200);
ok(await ev(()=>window.__looi.state().mode)==='awake','woke up on arrival'); ok(await ev(()=>window.__looi.choreo.last.has('wakeup')&&window.__looi.choreo.last.has('hello')),'wakeup + hello played'); ok((await ev(()=>window.__spoken)).some(s=>s.includes('there you are')),'greeted out loud');
ok(groqLog.at(-1).messages.at(-1).content.includes('walked in'),'AI was told the event'); ok(groqLog.at(-1).tools===undefined,'proactive turn sent no tools');

console.log('I. moves library + touch + camera failure handling + mute');
await page.click('#menu'); await page.click('.tab:has-text("Moves")'); await page.click('#sheet-body button[title="sneeze"]'); await wait(700); ok(await ev(()=>window.__looi.choreo.current==='sneeze'||window.__looi.choreo.last.has('sneeze')),'library button plays the move');
await ev(()=>window.__looi.choreo.stop()); const cv=await page.$('#face'); const bb=await cv.boundingBox(); await page.mouse.click(bb.x+100,bb.y+300); await wait(150); ok(await ev(()=>window.__looi.choreo.last.has('boop')),'tap → boop');
await page.click('#cam'); await wait(2500); ok((await page.textContent('#status')).length>0&&!(await ev(()=>window.__looi.vision.on)),'camera/vision failure is reported, app keeps running');
await page.click('#mute'); ok(await ev(()=>window.__looi.sfx.on===false),'mute silences sound effects too'); await page.click('#mute');

console.log('J. key errors surface to the user');
groqQueue=[{status:401}]; await ev(()=>window.__looi.state()); await typed('hello'); await wait(500); ok((await page.textContent('#status')).includes('rejected the key'),'401 → clear message');
console.log('K. page health'); ok(errors.length===0,'no page/console errors'+(errors.length?': '+errors.join(' | '):''));
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
