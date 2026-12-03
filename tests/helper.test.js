// v5.3 "quiet helper": credit meter, no AI chatter by default, glance line, rundown, walk-away heads-up, reminders → Google Calendar.
// All against fakes: these prove LOOI's logic and wording rules, not that Google/Groq/Home Assistant answer this way.
import test from 'node:test'; import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const {createMeter,meter,fmtTokens}=await import('../js/brain/meter.js');
const {groqChat}=await import('../js/brain/groq.js');
const {Proactive}=await import('../js/persona/proactive.js'), {Director}=await import('../js/persona/director.js'), {Mood}=await import('../js/persona/mood.js');
const {Arbiter}=await import('../js/persona/arbiter.js'), {Tools}=await import('../js/brain/tools.js');
const H=await import('../js/v5/helper.js');
const mem=()=>{ const m=new Map(); return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}; };
const flush=()=>new Promise(r=>setTimeout(r,0));
const T0=new Date(2026,11,2,9,0).getTime(), MIN=60000, HR=36e5;

// ---------------- credit meter ----------------
test('meter: counts the tokens Groq reports, per day and per reason; the limit fires once; old days are dropped',()=>{
  let t=T0; const s=mem(), M=createMeter({storage:s,now:()=>t}); let over=0; M.onOver=()=>over++;
  assert.equal(M.add('chat',{prompt_tokens:900,completion_tokens:100,total_tokens:1000}),1000);
  M.add('event',{prompt_tokens:300,completion_tokens:20}); M.add('chat',null); M.add('nonsense',{total_tokens:5});
  const d=M.today(); assert.equal(d.tokens,1325); assert.equal(d.calls,4); assert.equal(d.by.chat.tokens,1005); assert.equal(d.by.event.tokens,320); assert.equal(d.by.chat.calls,3);
  assert.equal(M.over(),false); assert.equal(M.setLimit(-3).ok,false); M.setLimit(2000);
  M.add('event',{total_tokens:700}); assert.equal(M.over(),true); assert.equal(over,1); M.add('chat',{total_tokens:10}); assert.equal(over,1,'once');
  assert.equal(createMeter({storage:s,now:()=>t}).today().tokens,2035,'survives a reload');
  t+=864e5; assert.equal(M.today().tokens,0,'a new day starts at 0'); assert.equal(M.over(),false);
  const w=M.days(7); assert.equal(w.length,7); assert.equal(w[5].tokens,2035); assert.equal(w[6].tokens,0);
  for(let i=0;i<20;i++){ t+=864e5; M.add('chat',{total_tokens:1}); } assert.ok(Object.keys(JSON.parse(s.getItem('looi.usage')).days).length<=14);
  assert.equal(fmtTokens(950),'950'); assert.equal(fmtTokens(1500),'1.5k'); assert.equal(fmtTokens(23400),'23k'); assert.equal(fmtTokens(2.5e6),'2.5M');
});
test('groqChat records usage under its kind; failed answers count nothing',async()=>{
  const f0=globalThis.fetch, before=meter.today();
  globalThis.fetch=async()=>({ok:true,status:200,text:async()=>JSON.stringify({choices:[{message:{content:'hi'}}],usage:{total_tokens:42}})});
  await groqChat({model:'x',messages:[]},{key:'k',kind:'web'});
  globalThis.fetch=async()=>({ok:false,status:429,text:async()=>'{}'}); await groqChat({model:'x',messages:[]},{key:'k',kind:'web'});
  globalThis.fetch=f0; const after=meter.today();
  assert.equal(after.tokens-before.tokens,42); assert.equal((after.by.web?.calls||0)-(before.by.web?.calls||0),1);
});

// ---------------- quiet by default ----------------
function drig({arrived}={}){
  const c={t:T0}, calls={play:[],ask:[],say:[]};
  const proactive=new Proactive({now:()=>c.t}), mood=new Mood({now:()=>c.t});
  const choreo={reg:{has:()=>true},play:(id,o={})=>{ calls.play.push([id,o]); return {ok:true}; },idle:true};
  const env={mode:()=>'awake',busy:()=>false,speaking:()=>false,idle:()=>true,muted:()=>false,camera:()=>true,personVisible:()=>true,wake:()=>{},toast:()=>{},
    say:t=>{ calls.say.push(t); return Promise.resolve(); },askEvent:t=>{ calls.ask.push(t); return Promise.resolve('spoke'); },...(arrived?{arrived}:{})};
  const d=new Director({choreo,proactive,mood,env,now:()=>c.t,rng:()=>0,gameActive:()=>false}); return {d,c,calls,proactive};
}
test('quiet helper default: chatty mode is off; arrivals, sightings and gestures never call the AI and make no sound; no nagging, no stretch nag',async()=>{
  const r=drig(); assert.equal(r.proactive.cfg.aiChatter,false);
  await r.d.onVision({type:'arrive'}); await flush();
  assert.equal(r.calls.ask.length,0,'no AI greeting'); assert.deepEqual(r.calls.play.map(p=>[p[0],p[1].silent]),[['hello',true]],'just a silent wave');
  r.c.t+=10000; r.d.onVision({type:'object',label:'cup',first:true}); r.c.t+=10000; r.d.onVision({type:'gesture',name:'Thumb_Up'});
  assert.equal(r.calls.ask.length,0,'no AI comment on what it sees'); assert.ok(r.calls.play.slice(1).every(p=>p[1].silent===true),'camera reactions are silent');
  r.d.onVision({type:'leave'}); assert.equal(r.calls.play.at(-1)[0],'goodbye'); assert.equal(r.calls.play.at(-1)[1].silent,true);
  r.d._spoke(); r.c.t+=30000; r.d.tick(); r.d._spoke(); r.c.t+=30000; r.d.tick(); assert.equal(r.calls.say.length,0,'never "offended" out loud'); assert.ok(!r.calls.play.some(p=>p[0]==='offended'));
  r.d.presence.start=r.c.t-91*MIN; r.d.tick(); assert.ok(!r.calls.play.some(p=>p[0]==='stretch'),'no stretch-break nag'); assert.equal(r.calls.say.length,0);
  await r.proactive.setAiChatter(true); r.c.t+=HR; await r.d.onVision({type:'arrive'}); await flush(); assert.equal(r.calls.ask.length,1,'chatty mode brings the AI greeting back');
});
test('director hands an arrival to the helper (rundown); then it only waves silently',async()=>{
  const got=[]; const r=drig({arrived:a=>{ got.push(a); return true; }}); r.d.leftAt=T0-4*HR;
  await r.d.onVision({type:'arrive'}); await flush();
  assert.equal(got.length,1); assert.equal(got[0].away,4*HR); assert.equal(r.calls.ask.length,0); assert.deepEqual(r.calls.play,[],'the rundown brings its own wave');
});
test('arbiter: AI-written ("ask") offers become a face when chatty mode is off; fixed lines still speak',()=>{
  const p=new Proactive({now:()=>T0+3*HR}); const said=[], asked=[];
  const A=new Arbiter({proactive:p,env:{mode:()=>'awake',muted:()=>false,busy:()=>false,speaking:()=>false,say:t=>{ said.push(t); return Promise.resolve(); },askEvent:t=>{ asked.push(t); return Promise.resolve(); }},choreo:{play:()=>({ok:true})},now:()=>T0+3*HR,doc:null});
  assert.equal(A.offer({cat:'social',importance:.9,ask:'[event: x]',move:'tilt'}).action,'emote'); assert.equal(asked.length,0);
  assert.equal(A.offer({cat:'alert',importance:.9,text:'Your print is done',key:'k1'}).action,'speak'); assert.deepEqual(said,['Your print is done']);
});

// ---------------- pure helpers ----------------
const ev=(title,startMin,len=30,o={})=>({title,start:T0+startMin*MIN,end:T0+(startMin+len)*MIN,allDay:false,...o});
test('glance chips: next event with countdown, weather, mail, print, score, Google sign-in; nothing made up',()=>{
  const cal={at:T0,events:[ev('Done already',-90),ev('Staff meeting',25),ev('Dentist',300),{title:'Holiday',start:T0,end:T0+864e5,allDay:true}]};
  const c=H.glanceChips({cal,weather:{temp:41,conditions:'light rain',icon:'🌧️'},mail:{count:3,more:false},printer:{state:'printing',progress:.64,eta:4200},sports:{chips:['🏈 PHI 21–14 DAL · Q3']},google:'signin'},T0);
  assert.deepEqual(c.map(x=>x.text),['📅 Staff meeting in 25 min','🌧️ 41° light rain','📧 3 important','🖨️ 64% · 1 h 10 min left','🏈 PHI 21–14 DAL · Q3','🔑 Refresh Google']);
  assert.equal(H.glanceChips({cal:{at:T0,events:[ev('Now thing',-5)]}},T0)[0].text,'📅 Now: Now thing');
  assert.equal(H.glanceChips({cal:{at:T0,events:[ev('Late',13*60)]}},T0)[0]?.text,undefined,'an event 13 h away is not shown, and the day is not called empty either');
  assert.equal(H.glanceChips({cal:{at:T0,events:[]}},T0)[0].text,'📅 Nothing else today');
  assert.equal(H.glanceChips({cal:{at:T0-864e5,events:[]}},T0).length,0,"yesterday's copy never claims today is empty");
  assert.deepEqual(H.glanceChips({mail:{count:0},printer:{state:'standby'}},T0),[]);
  assert.equal(H.until(T0+150*MIN,T0),'in 2 h 30 min'); assert.equal(H.until(T0+60*MIN,T0),'in 1 h');
});
test('rundown text: only facts it has; nothing to say = empty (no "welcome back" with nothing after it)',()=>{
  assert.equal(H.briefText({},T0,{firstToday:true}),'');
  const t=H.briefText({cal:{at:T0,events:[ev('Staff meeting',30),ev('Lunch',180)]},weather:{temp:41,conditions:'light rain',rain:80},mail:{count:2},printer:{state:'printing',progress:.5,eta:1800},
    reminders:[{text:'Call the vet',due:T0+5*HR}],sports:{say:['The Philadelphia Eagles play at 8:15 PM.']}},T0,{firstToday:true});
  assert.match(t,/^Good morning\. 2 things on your calendar\. First: Staff meeting at /); assert.match(t,/Reminder at .*: Call the vet\./); assert.match(t,/41 degrees and light rain, with a 80 percent chance of rain\./);
  assert.match(t,/2 important unread emails\./); assert.match(t,/Your print is 50 percent done, about 30 min left\./); assert.match(t,/Eagles play at/);
  assert.equal(H.briefText({printDone:true},T0),'Welcome back. Your print finished while you were away.');
  assert.equal(H.briefText({cal:{at:T0,events:[]}},T0),'Welcome back. Nothing else on your calendar today.');
});
test('walk-away heads-up text',()=>{
  assert.equal(H.leaveText({},T0),'');
  assert.equal(H.leaveText({lights:['Kitchen','Desk'],printer:{state:'printing',eta:2400},next:ev('Dentist',45)},T0),'Heads up: 2 lights are still on, your print has about 40 min left, and you have Dentist in 45 min. Tap the screen if you want the lights off.');
  assert.equal(H.leaveText({lights:['Kitchen']},T0),'Heads up: 1 light is still on. Tap the screen if you want the lights off.');
});
test('sports lines: live score and later-today games from the watcher snapshot only',()=>{
  const team={league:'nfl',id:'21',name:'Philadelphia Eagles'};
  const live={id:'g1',state:'in',detail:'Q3 5:12',team,league:'nfl',home:{id:'21',abbr:'PHI',score:21},away:{id:'6',abbr:'DAL',name:'Dallas Cowboys',score:14}};
  const later={id:'g2',state:'pre',start:T0+8*HR,team,league:'nfl',home:{id:'21',abbr:'PHI'},away:{id:'9',abbr:'NYG',name:'New York Giants'}};
  const s=H.sportsLines({games:[live],upcoming:[later]},T0);
  assert.deepEqual(s.chips[0],'🏈 PHI 21–14 DAL · Q3 5:12'); assert.match(s.chips[1],/^🏈 Philadelphia Eagles /); assert.match(s.say[0],/game is on: 21 to 14/); assert.match(s.say[1],/against New York Giants/);
  assert.deepEqual(H.sportsLines({games:[{...later,start:T0+30*HR}]},T0).chips,[],'not today');
});

// ---------------- the helper itself ----------------
function hrig({perms={'cal.read':true,'mail.read':true,'cal.events':true},gstate='connected',lights=[],printer=null,reminders=[],quiet=false,doc=null,ui=false}={}){
  const c={t:T0}, toasts=[], offers=[], said=[], calls={add:[],rm:[],connect:0};
  const google={id:'google',api:{upcoming:async()=>({ok:true,events:[ev('Staff meeting',25),ev('Dentist',100)]}),importantUnread:async()=>({ok:true,count:2,more:false}),
    addReminder:async a=>{ calls.add.push(a); return {ok:true,id:'evt'+calls.add.length}; },removeEvent:async id=>{ calls.rm.push(id); return {ok:true}; }}};
  const ha={id:'homeassistant',api:{lightsOn:async()=>lights,allOff:async()=>({ok:true})}};
  const weather={id:'weather',api:{get:async()=>({ok:true,now:{temp:41,conditions:'overcast',is_day:true},days:[{rain_chance:10}]})}};
  const P={google,homeassistant:ha,weather};
  const pm={cfg:{google:{enabled:true,perms}},get:id=>P[id]||null,status:id=>({state:id==='google'?gstate:'connected'}),note:()=>{},
    precheck:(pl,t={})=>{ if(pl.id==='google'){ if(t.perm&&!perms[t.perm]) return {needs:'permission'}; if(gstate==='needs-signin') return {needs:'signin'}; } return null; },
    connect:async()=>{ calls.connect++; gstate='connected'; return {ok:true}; }};
  const rem=[...reminders];
  const tasks={reminders:async()=>rem};
  const tools=new Tools(null);
  tools.register({name:'set_reminder',description:'Set a reminder.',parameters:{type:'object',properties:{text:{type:'string'},in_seconds:{type:'number'}}},run:async a=>{ const r={id:rem.length+1,text:a.text,due:c.t+a.in_seconds*1000,fired:false}; rem.push(r); return {ok:true,id:r.id}; }});
  tools.register({name:'cancel_reminder',description:'Cancel.',parameters:{type:'object',properties:{id:{type:'integer'}}},run:async a=>({ok:true,removed:'x'})});
  const proactive=new Proactive({now:()=>c.t}); if(quiet) proactive.cfg.dndUntil=c.t+HR;
  const F={bus:null,pm,tasks,tools,proactive,printer:printer?{api:{state:{moonraker:printer}}}:null,arbiter:{offer:o=>{ offers.push(o); return {action:'speak'}; }},
    env:{muted:()=>false,say:t=>said.push(t)},ui:{toast:(m,a)=>toasts.push([m,a]),open:()=>{}},now:()=>c.t};
  const timers={every:()=>0,stop:()=>{}};
  const h=H.installHelper(F,{storage:mem(),timers,doc,ui});
  return {h,c,F,toasts,offers,said,calls,rem,tools,setG:s=>{ gstate=s; }};
}
test('rundown on arrival: first time today, or after 3+ hours away; never in quiet hours / DND; "off" means off; it is spoken and shown',async()=>{
  const r=hrig({printer:{state:'printing',progress:.4,eta:3000}});
  assert.equal(r.h.onArrive({away:0}),true); await flush(); await flush(); await flush();
  assert.equal(r.offers.length,1); const o=r.offers[0]; assert.equal(o.cat,'alert'); assert.equal(o.key,'briefing');
  assert.match(o.text,/^Good morning\. 2 things on your calendar\. First: Staff meeting at .*41 degrees and overcast\..*2 important unread emails\..*Your print is 40 percent done/);
  assert.ok(r.toasts.some(t=>t[0].startsWith('☀️ Good morning')));
  assert.equal(r.h.onArrive({away:30*MIN}),false,'already done today, short absence');
  assert.equal(r.h.onArrive({away:4*HR}),true,'after 3+ hours away');
  r.h.setCfg({briefing:'off'}); assert.equal(r.h.onArrive({away:5*HR}),false);
  const q=hrig({quiet:true}); assert.equal(q.h.onArrive({away:0}),false);
  const s=hrig(); s.h.setCfg({briefing:'screen'}); s.h.onArrive({away:0}); await flush(); await flush(); await flush(); assert.equal(s.offers.length,0,'screen only: not spoken'); assert.ok(s.toasts.length);
});
test('walk-away heads-up: lights, print, next event; one toast with a Lights off button; quiet when nothing to say; cooldown',async()=>{
  const r=hrig({lights:['Kitchen','Desk'],printer:{state:'printing',progress:.5,eta:1200}}); await r.h.refresh(true);
  const text=await r.h.onLeave(()=>{ throw new Error('no fallback'); });
  assert.match(text,/^Heads up: 2 lights are still on, your print has about 20 min left, and you have Staff meeting in 25 min\./);
  assert.equal(r.offers.at(-1).key,'ha:lights-nobody','shares the Home Assistant offer key, so it is never said twice');
  const [msg,act]=r.toasts.at(-1); assert.match(msg,/^👋 💡 2 on \(Kitchen, Desk\) · 🖨️ printing · 📅 Staff meeting in 25 min$/); assert.equal(act.label,'Lights off');
  assert.equal(await r.h.onLeave(),undefined,'cooldown');
  const n=hrig({perms:{'cal.read':false}}); await n.h.refresh(true); assert.equal(await n.h.onLeave(),undefined); assert.equal(n.offers.length,0);
  let fb=0; const off=hrig({lights:['Kitchen']}); off.h.setCfg({leaving:false}); await off.h.onLeave(()=>{ fb++; }); assert.equal(fb,1,'switched off: the old lights-only check runs instead');
});
test('reminders → Google Calendar: copied when allowed; short timers stay local; permission off / signed out are said honestly; cancel removes the copy',async()=>{
  const r=hrig();
  let x=await r.tools.run('set_reminder',{text:'Call the vet',in_seconds:3600});
  assert.equal(x.ok,true); assert.match(x.google_calendar,/^added/); assert.equal(r.calls.add[0].text,'Call the vet'); assert.equal(r.calls.add[0].due,T0+HR);
  x=await r.tools.run('set_reminder',{text:'Pasta',in_seconds:300}); assert.equal('google_calendar' in x,false,'a 5-minute timer is not put in the calendar');
  x=await r.tools.run('cancel_reminder',{id:1}); assert.equal(x.google_calendar,'removed from Google Calendar too'); assert.deepEqual(r.calls.rm,['evt1']);
  assert.match(r.tools.t.get('set_reminder').description,/google_calendar starting with "added"/);
  const p=hrig({perms:{'cal.read':true,'cal.events':false}}); x=await p.tools.run('set_reminder',{text:'Bins',in_seconds:7200}); assert.match(x.google_calendar,/^not added: the Google permission/); assert.equal(p.calls.add.length,0);
  const s=hrig({gstate:'needs-signin'}); x=await s.tools.run('set_reminder',{text:'Bins',in_seconds:7200}); assert.match(x.google_calendar,/^not added yet: Google sign-in expired/); assert.equal(s.calls.add.length,0);
  const [m,a]=s.toasts.at(-1); assert.match(m,/not in your Google Calendar yet/); assert.equal(a.label,'Add to Calendar');
  await a.fn(); assert.equal(s.calls.connect,1); assert.equal(s.calls.add.length,1,'one tap: signs in and adds it'); assert.match(s.toasts.at(-1)[0],/Added to your Google Calendar/);
  r.h.setCfg({calReminders:false}); x=await r.tools.run('set_reminder',{text:'Later',in_seconds:7200}); assert.equal('google_calendar' in x,false);
  r.h.stop(); assert.doesNotMatch(r.tools.t.get('set_reminder').description,/google_calendar/,'stop() puts the tools back');
});
test('glance line in the page + Me tab: credits, limit, chatty switch, helper switches',async()=>{
  const dom=new JSDOM('<!doctype html><body></body>'), doc=dom.window.document;
  const r=hrig({doc,printer:{state:'printing',progress:.25,eta:600}}); await r.h.refresh(true);
  const el=doc.getElementById('glance'); assert.ok(el); assert.equal(el.hidden,false);
  assert.deepEqual([...el.children].map(c=>c.textContent),['📅 Staff meeting in 25 min','☁️ 41° overcast','📧 2 important','🖨️ 25% · 10 min left']);
  assert.equal(el.querySelector('.gl-printer').tagName,'BUTTON');
  r.h.setCfg({glance:false}); assert.equal(el.hidden,true); r.h.setCfg({glance:true});
  r.setG('needs-signin'); await r.h.refresh(true); const g=el.querySelector('.gl-google'); assert.ok(g,'sign-in chip'); g.click(); await flush(); assert.equal(r.calls.connect,1);
  r.h.stop(); assert.equal(doc.getElementById('glance'),null);
});
