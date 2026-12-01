// Teach-an-object + conveniences. Pure logic with an injected clock, a fake camera tap (synthetic pixels), a fake arbiter and an in-memory store.
// Mocked: camera frames, detector boxes, tracker state, arbiter. Real: region selection, signatures, matching, storage, plugin/tool wiring, the Memory-tab DOM (jsdom).
import {test} from 'node:test'; import assert from 'node:assert/strict'; import {JSDOM} from 'jsdom';
import {memStore} from './helpers.js'; import {rig5} from './rig5.js';
import {selectRegion,signature,histMatch,matchSignature,describe,cocoFor,ago,installObjects,MATCH,ASK_GAP,OBJ_CD,WATER_GAP,ANSWER_MS} from '../js/v5/objects.js';
import {installObjectsSection} from '../js/ui/objects.js';

const FR={w:480,h:360};
const img=(w,h,fn)=>{ const data=new Uint8ClampedArray(w*h*4); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const [r,g,b]=fn(x,y), i=(y*w+x)*4; data[i]=r; data[i+1]=g; data[i+2]=b; data[i+3]=255; } return {width:w,height:h,data}; };
const solid=(r,g,b)=>img(32,32,()=>[r,g,b]);
const BLUE=solid(30,80,220), RED=solid(220,40,40), BLUEWHITE=img(32,32,(x)=>x<20?[30,80,220]:[240,240,240]);
const bus0=()=>{ const m=new Map(); return {on(t,f){ (m.get(t)||m.set(t,new Set()).get(t)).add(f); return ()=>m.get(t).delete(f); },emit(t,d){ for(const f of m.get(t)||[]) f(d); }}; };
const hands=box=>[[{x:box.x/FR.w,y:box.y/FR.h},{x:(box.x+box.w)/FR.w,y:(box.y+box.h)/FR.h}]];
function fakeTap(o={}){ const t={live:true,video:{},dets:[],hands:[],frame:FR,pic:BLUE,grabs:[],...o};
  t.handBox=()=>{ if(!t.hands.length) return null; const p=t.hands[0]; return {x:p[0].x*FR.w,y:p[0].y*FR.h,w:(p[1].x-p[0].x)*FR.w,h:(p[1].y-p[0].y)*FR.h}; };
  t.grab=b=>{ t.grabs.push(b); return t.pic; }; return t; }
function rig(o={}){
  let T=o.t0??new Date(2026,10,30,10,0).getTime(); const plays=[], offers=[], bus=bus0(), tap=fakeTap(o.tap);
  const F={store:o.store||memStore(),bus,now:()=>T,tap,vision:{on:true,world:o.world||{}},tracker:o.tracker||null,env:{mode:()=>'awake',muted:()=>false},
    choreo:{play:(id)=>{ plays.push(id); return o.known&&!o.known.includes(id)?{ok:false,reason:'unknown'}:{ok:true}; }},
    arbiter:o.arbiter===false?null:{offer:async p=>{ offers.push(p); return {action:o.action||'speak'}; }},pm:o.pm||{register(){}},ext:o.ext};
  const api=installObjects(F,{encode:()=>'data:image/jpeg;base64,AAAA',section:o.section});
  return {F,api,plays,offers,tap,bus,set:t=>{ T=t; },get t(){ return T; },adv:ms=>{ T+=ms; }};
}
const det=(label,x,y,w,h,score=.8)=>({label,score,box:{x,y,w,h}});

// ---------- region selection ----------
test('region: object held in the hand wins', ()=>{
  const r=selectRegion({dets:[det('person',0,0,480,360,.9),det('cup',200,150,60,80)],hand:{x:210,y:190,w:50,h:60},frame:FR});
  assert.equal(r.ok,true); assert.equal(r.source,'detection'); assert.equal(r.label,'cup'); assert.deepEqual(r.box,{x:200,y:150,w:60,h:80});
});
test('region: no detection near the hand -> hand box expanded 1.8x', ()=>{
  const r=selectRegion({dets:[det('tv',0,0,60,40)],hand:{x:200,y:150,w:50,h:50},frame:FR});
  assert.equal(r.ok,true); assert.equal(r.source,'hand'); assert.equal(r.label,null); assert.deepEqual(r.box,{x:180,y:130,w:90,h:90});
});
test('region: nothing -> clarify', ()=>{
  const r=selectRegion({dets:[det('person',0,0,480,360)],hand:null,frame:FR});
  assert.equal(r.ok,false); assert.equal(r.needs,'clarify'); assert.match(r.question,/Hold it up closer/);
});
test('region: two similar candidates -> clarify naming both; name or which disambiguates', ()=>{
  const dets=[det('cup',180,150,60,70),det('cell phone',250,160,50,70)], hand={x:220,y:170,w:50,h:50};
  const r=selectRegion({dets,hand,frame:FR}); assert.equal(r.ok,false); assert.equal(r.needs,'clarify'); assert.match(r.question,/a cup and a cell phone/); assert.deepEqual(r.options,['cup','cell phone']);
  assert.equal(selectRegion({dets,hand,frame:FR,name:'blue mug'}).label,'cup');
  assert.equal(selectRegion({dets,hand,frame:FR,name:'thingy',which:'phone'}).label,'cell phone');
});
test('region: a clearly bigger candidate wins; big centred object counts as held up without a hand', ()=>{
  const r=selectRegion({dets:[det('book',150,100,160,160),det('remote',260,150,30,40)],hand:{x:200,y:150,w:60,h:60},frame:FR}); assert.equal(r.label,'book');
  const s=selectRegion({dets:[det('book',150,100,180,160)],hand:null,frame:FR}); assert.equal(s.ok,true); assert.equal(s.label,'book');
});

// ---------- signatures + matching ----------
test('signature is deterministic, normalized and names colours', ()=>{
  const a=signature(BLUEWHITE,{box:{x:0,y:0,w:60,h:120},label:'cup',frame:FR}), b=signature(BLUEWHITE,{box:{x:0,y:0,w:60,h:120},label:'cup',frame:FR});
  assert.deepEqual(a,b); assert.equal(a.hist.length,64); assert.ok(Math.abs(a.hist.reduce((s,v)=>s+v,0)-1)<1e-3);
  assert.deepEqual(a.color.map(c=>c.name),['blue','white']); assert.equal(a.aspect,.5);
  assert.equal(describe(a),'a blue and white cup, tall in shape');
  assert.equal(signature(RED,{}).color[0].name,'red'); assert.equal(histMatch(a.hist,a.hist),1);
});
const H=(...pairs)=>{ const h=new Array(64).fill(0); for(const [i,v] of pairs) h[i]=v; return h; };
test('matching: threshold, margin, label rule, rejects back-off', ()=>{
  const sig={hist:H([0,1]),label:'cup'};
  const A={id:1,name:'A',hist:H([0,.85],[1,.15]),label:'cup'}, B={id:2,name:'B',hist:H([0,.8],[2,.2]),label:null}, C={id:3,name:'C',hist:H([0,.5],[3,.5]),label:'cup'};
  assert.equal(matchSignature(sig,[A,C]).ok,true);                                    // .85 vs .5
  assert.equal(matchSignature(sig,[A,B]).reason,'ambiguous');                         // .85 vs .80: margin < .08
  assert.equal(matchSignature(sig,[C]).reason,'weak');                                // .5 < .78
  assert.equal(matchSignature(sig,[{...A,label:'bottle'}]).reason,'none');            // both labelled, different -> never
  assert.equal(matchSignature(sig,[{...A,hist:H([0,MATCH],[1,1-MATCH])}]).ok,true);   // exactly at threshold
  assert.equal(matchSignature(sig,[{...A,rejects:2}]).reason,'weak');                 // .85 < .78+.10
  assert.equal(matchSignature(sig,[{...A,hist:H([0,1]),rejects:3}]).reason,'none');   // 3 strikes: never asked again
});
test('cocoFor + ago wording', ()=>{
  assert.deepEqual(cocoFor('my phone'),['cell phone']); assert.deepEqual(cocoFor('cups'),['cup']); assert.deepEqual(cocoFor('the TV remote'),['remote']); assert.deepEqual(cocoFor('keys'),[]); assert.deepEqual(cocoFor('car keys'),[]); assert.deepEqual(cocoFor('cup of tea'),['cup']); assert.deepEqual(cocoFor('wine glasses'),['wine glass']); assert.deepEqual(cocoFor('glass'),['cup','wine glass']);
  assert.equal(ago(20e3),'just now'); assert.equal(ago(60e3),'a minute ago'); assert.equal(ago(5*60e3),'5 minutes ago'); assert.equal(ago(3*3600e3),'about 3 hours ago'); assert.equal(ago(30*3600e3),'about 30 hours ago'); assert.equal(ago(50*3600e3),'2 days ago');
});

// ---------- learn / dedupe / where / update / forget / list ----------
test('learn: camera off is refused, clarify passes the question through', async()=>{
  const R=rig(); R.tap.live=false; let r=await R.api.learn({name:'mug'}); assert.equal(r.ok,false); assert.match(r.error,/camera is off/);
  R.tap.live=true; r=await R.api.learn({name:'mug'}); assert.equal(r.ok,false); assert.equal(r.needs,'clarify'); assert.equal((await R.api.mem.all()).length,0);
});
test('learn saves a signature, dedupes by name, notes weak evidence honestly', async()=>{
  const R=rig({tap:{dets:[det('cup',200,150,60,80,.9)],hands:hands({x:210,y:190,w:50,h:60}),pic:BLUEWHITE}});
  const got=[]; R.bus.on('object:learned',o=>got.push(o.name));
  let r=await R.api.learn({name:'Blue Mug',location:'the kitchen cupboard'});
  assert.equal(r.ok,true); assert.equal(r.updated,false); assert.equal(r.note,null); assert.match(r.saved,/blue and white cup/); assert.ok(R.plays.includes('scan_object')&&R.plays.includes('learn_object'));
  const [o]=await R.api.mem.all(); assert.equal(o.label,'cup'); assert.equal(o.hist.length,64); assert.equal(o.thumb,'data:image/jpeg;base64,AAAA'); assert.equal(o.home,'the kitchen cupboard'); assert.deepEqual(o.seen,{count:0,last:null}); assert.deepEqual(got,['Blue Mug']);
  R.tap.dets=[]; R.adv(1000); r=await R.api.learn({name:'blue mug',details:'chipped handle'});                     // same name -> update, hand-only -> weak
  assert.equal(r.ok,true); assert.equal(r.updated,true); assert.match(r.note,/Weak evidence/); const all=await R.api.mem.all(); assert.equal(all.length,1); assert.equal(all[0].home,'the kitchen cupboard'); assert.equal(all[0].details,'chipped handle'); assert.equal(all[0].label,null);
});
test('missing move ids degrade to existing ones', async()=>{
  const R=rig({known:['focus','eureka'],tap:{dets:[det('cup',200,150,60,80)],hands:hands({x:210,y:190,w:50,h:60})}});
  assert.equal((await R.api.learn({name:'mug'})).ok,true); assert.deepEqual(R.plays,['scan_object','focus','learn_object','eureka']);
});
async function seeded(R,names){ for(const [n,home] of names){ await R.api.mem.save({name:n,aliases:[],home,details:null,label:'cup',hist:BLUE?signature(BLUE,{}).hist:null,color:[],aspect:1,thumb:null,ts:R.t,upd:R.t,seen:{count:0,last:null},rejects:0}); } }
test('where / update / forget / list with fuzzy names', async()=>{
  const R=rig(); await seeded(R,[['blue mug','the cupboard'],['car keys',null]]);
  assert.equal((await R.api.where({name:'my mug'})).answer,'Your blue mug goes in the cupboard.');
  assert.equal((await R.api.where({name:'Blue Mugs'})).home,'the cupboard');
  assert.match((await R.api.where({name:'keys'})).answer,/haven't told me where it goes/);
  const u=await R.api.where({name:'stapler'}); assert.equal(u.known,false); assert.match(u.answer,/don't know/);
  let r=await R.api.update({name:'car keys',location:'the hook by the door'}); assert.equal(r.ok,true); assert.equal(r.home,'the hook by the door');
  r=await R.api.update({name:'blue mug',new_name:'coffee mug'}); assert.equal(r.ok,true); assert.equal((await R.api.where({name:'blue mug'})).name,'coffee mug');   // old name kept as alias
  assert.equal((await R.api.update({name:'coffee mug',new_name:'car keys'})).ok,false);
  assert.equal((await R.api.update({name:'coffee mug'})).ok,false);
  const l=await R.api.list(); assert.equal(l.count,2); assert.equal(l.objects[0].hist,undefined); assert.equal(l.objects[0].thumb,undefined);
  r=await R.api.forget({name:'coffee mug'}); assert.equal(r.ok,true); assert.equal((await R.api.list()).count,1); assert.equal((await R.api.forget({name:'coffee mug'})).ok,false);
});
test('non-Latin names do not collide on dedupe and can be found/forgotten; id targets the exact record', async()=>{
  const R=rig({tap:{dets:[det('cup',200,150,60,80,.9)],hands:hands({x:210,y:190,w:50,h:60})}});
  assert.equal((await R.api.learn({name:'茶碗'})).updated,false); assert.equal((await R.api.learn({name:'コップ'})).updated,false);
  assert.equal((await R.api.mem.all()).length,2); assert.equal((await R.api.where({name:'茶碗'})).name,'茶碗');
  const c=(await R.api.mem.all()).find(o=>o.name==='コップ');
  assert.equal((await R.api.update({id:c.id,name:'ignored',location:'shelf'})).home,'shelf');
  assert.equal((await R.api.forget({name:'茶碗'})).ok,true); assert.deepEqual((await R.api.mem.all()).map(o=>o.name),['コップ']);
  assert.equal((await R.api.forget({id:c.id,name:'x'})).ok,true); assert.equal((await R.api.mem.all()).length,0);
});
test('tools via the plugin manager: forget needs confirmation; hint routing', async()=>{
  const {tools,router,pm,asked}=await rig5(); const R=rig({pm}); await seeded(R,[['mug','the shelf']]);
  assert.equal(router.select('this is my water bottle').names.has('object_learn'),true);
  assert.equal(router.select('where does my mug go').names.has('object_where'),true);
  assert.equal(router.select('when did you last see my phone').names.has('seen_last'),true);
  assert.equal(router.select('how much water have I had').names.has('water_count'),true);
  assert.equal(router.select('tell me a joke').names.has('object_learn'),false);
  const r=await tools.run('object_forget',{name:'mug'}); assert.equal(r.ok,true); assert.match(asked[0],/Forget your mug/);
  tools.confirmFn=async()=>false; await seeded(R,[['cup','x']]); const d=await tools.run('object_forget',{name:'cup'}); assert.equal(d.ok,false); assert.equal(d.denied,true); assert.equal((await R.api.list()).count,1);
});

// ---------- recognition ----------
test('recognition: strong match asks once via the arbiter, global 5 min limit, per-object 15 min', async()=>{
  const R=rig({tap:{dets:[det('cup',200,150,60,80)],pic:BLUE}}); await seeded(R,[['mug',null]]);
  await R.api.mem.save({name:'red cup',aliases:[],label:'cup',hist:signature(RED,{}).hist,ts:R.t,upd:R.t,seen:{count:0,last:null},rejects:0});
  const seen=[]; R.bus.on('object:recognized',e=>seen.push(e));
  const r=await R.api.recognize({type:'held_up',label:'cup'}); assert.equal(r.asked,true); assert.equal(R.offers.length,1);
  const o=R.offers[0]; assert.equal(o.cat,'social'); assert.equal(o.importance,.35); assert.equal(o.text,'Is that your mug?'); assert.equal(o.cd,OBJ_CD); assert.equal(o.move,'recognize_object'); assert.match(o.key,/^obj:/); assert.equal(seen[0].name,'mug');
  R.bus.emit('convo:add',{role:'user',text:'yes it is'}); await new Promise(r=>setTimeout(r,5));
  assert.equal((await R.api.mem.byName('mug')).seen.count,1);
  R.adv(60e3); R.tap.pic=RED; assert.equal(await R.api.recognize({type:'held_up',label:'cup'}),null);   // global 5 min gap
  R.adv(ASK_GAP); assert.equal((await R.api.recognize({type:'held_up',label:'cup'})).obj,'red cup');
  R.adv(ASK_GAP+1); R.tap.pic=BLUE; assert.equal((await R.api.recognize({type:'held_up',label:'cup'})).reason,'cooldown');   // mug asked 11 min ago
  assert.equal(R.offers.length,2);
});
test('recognition: weak or mismatched evidence never claims; "no" backs off, 3 strikes stops', async()=>{
  const R=rig({tap:{dets:[det('cup',200,150,60,80)],pic:solid(40,200,60)}}); await seeded(R,[['mug',null]]);
  assert.equal((await R.api.recognize({type:'held_up',label:'cup'})).reason,'weak'); assert.equal(R.offers.length,0);
  R.tap.dets=[det('bottle',200,150,60,80)]; R.tap.pic=BLUE; R.adv(20e3);
  assert.equal((await R.api.recognize({type:'held_up',label:'bottle'})).reason,'none');          // label differs -> no claim
  R.tap.dets=[det('cup',200,150,60,80)];
  for(let i=0;i<3;i++){ R.adv(OBJ_CD+1); const r=await R.api.recognize({type:'appear',label:'cup',x:.48,y:.53}); assert.equal(r.asked,true,'ask '+i); R.bus.emit('convo:add',{role:'user',text:'No, that is not it'}); await new Promise(r=>setTimeout(r,5)); }
  assert.equal((await R.api.mem.byName('mug')).rejects,3);
  R.adv(OBJ_CD+1); assert.equal((await R.api.recognize({type:'held_up',label:'cup'})).reason,'none'); assert.equal(R.offers.length,3);
});
test('yes/no is only taken when the question was spoken, from the next user message, within 60 s', async()=>{
  const tick=()=>new Promise(r=>setTimeout(r,5)), say=(R,text)=>{ R.bus.emit('convo:add',{role:'user',text}); return tick(); };
  for(const action of ['queued','emote']){                                           // not spoken (yet): a later "yes" is about something else
    const R=rig({action,tap:{dets:[det('cup',200,150,60,80)],pic:BLUE}}); await seeded(R,[['mug',null]]);
    assert.equal((await R.api.recognize({type:'held_up',label:'cup'})).action,action);
    await say(R,'yes'); assert.equal((await R.api.mem.byName('mug')).seen.count,0,action+': no pending question');
  }
  const R=rig({tap:{dets:[det('cup',200,150,60,80)],pic:BLUE}}); await seeded(R,[['mug',null]]);
  await R.api.recognize({type:'held_up',label:'cup'}); await say(R,'what time is it'); await say(R,'yes');
  assert.equal((await R.api.mem.byName('mug')).seen.count,0,'only the very next message can answer');
  R.adv(OBJ_CD+1); await R.api.recognize({type:'held_up',label:'cup'}); R.adv(ANSWER_MS+1); await say(R,'no');
  assert.equal((await R.api.mem.byName('mug')).rejects,0,'too late (over 60 s)');
  R.adv(OBJ_CD+1); await R.api.recognize({type:'held_up',label:'cup'}); R.adv(ANSWER_MS-1000); await say(R,'nope');
  assert.equal((await R.api.mem.byName('mug')).rejects,1,'in time');
  assert.equal(ANSWER_MS,60000);
});
test('recognition respects the switch, camera and arbiter drops', async()=>{
  const R=rig({action:'drop',tap:{dets:[det('cup',200,150,60,80)],pic:BLUE}}); await seeded(R,[['mug',null]]);
  assert.equal((await R.api.recognize({type:'held_up',label:'cup'})).reason,'arbiter');
  R.adv(20e3); await R.api.setCfg({recognize:false}); assert.equal(await R.api.recognize({type:'held_up',label:'cup'}),null);
  await R.api.setCfg({recognize:true}); R.tap.live=false; R.adv(20e3); assert.equal(await R.api.recognize({type:'held_up',label:'cup'}),null);
});

// ---------- seen_last ----------
test('seen_last wording', async()=>{
  const t0=new Date(2026,10,30,10,0).getTime(), tr={tr:new Map([[1,{label:'cell phone',present:true,last:t0-1000}]]),ghosts:[{label:'book',t:t0-120e3,tr:{last:t0-130e3}}],events:[{type:'disappear',label:'remote',t:t0-7*60e3}]};
  const R=rig({t0,tracker:tr,world:{cup:{n:4,last:t0-5*60e3},remote:{n:2,last:t0-3*3600e3}}}); await seeded(R,[['car keys','the hook'],['travel mug',null]]); const ck=await R.api.mem.byName('car keys'); ck.label=null; await R.api.mem.save(ck);
  assert.equal((await R.api.seenLast({thing:'cup'})).answer,'I last saw a cup 5 minutes ago.');
  assert.equal((await R.api.seenLast({thing:'my phone'})).answer,'I can see a cell phone right now.');
  assert.equal((await R.api.seenLast({thing:'the remote'})).answer,'I last saw a remote 7 minutes ago.');
  assert.equal((await R.api.seenLast({thing:'books'})).answer,'I last saw a book 2 minutes ago.');
  const b=await R.api.seenLast({thing:'bottle'}); assert.equal(b.seen,false); assert.equal(b.answer,"I haven't seen a bottle.");
  const k=await R.api.seenLast({thing:'car keys'}); assert.equal(k.known,false); assert.match(k.answer,/isn't one I can spot/); assert.match(k.answer,/goes in the hook/);
  assert.equal((await R.api.seenLast({thing:'travel mug'})).answer,"I last saw a cup 5 minutes ago. (I can't tell whether it was your travel mug.)");
  R.tap.live=false; assert.match((await R.api.seenLast({thing:'cell phone'})).answer,/^I last saw a cell phone just now\. My camera is off/);
});

// ---------- water buddy ----------
test('water: counts drink pickups, debounces, resets at midnight, cheers once at goal', async()=>{
  const R=rig({t0:new Date(2026,10,30,23,50).getTime()}); await R.api.setCfg({goal:2});
  const pick=async(cat='drink')=>{ R.api.onScene({type:'pickup',label:'cup',cat}); await new Promise(r=>setTimeout(r,5)); };
  await pick(); R.adv(10e3); await pick();                                       // second lift within 60 s = same drink
  assert.equal((await R.api.waterCount()).today,1); await pick('food'); assert.equal((await R.api.waterCount()).today,1);
  R.adv(WATER_GAP); await pick(); let w=await R.api.waterCount(); assert.equal(w.today,2); assert.match(w.note,/not sips/);
  assert.equal(R.offers.length,1); assert.equal(R.offers[0].move,'hydrate_cheer'); assert.equal(R.offers[0].cat,'social'); assert.match(R.offers[0].text,/2 times/);
  R.adv(WATER_GAP); await pick(); assert.equal(R.offers.length,1);              // once a day
  R.adv(10*60e3); assert.equal((await R.api.waterCount()).today,0);             // after midnight
  await pick(); R.adv(WATER_GAP); await pick(); assert.equal(R.offers.length,2); assert.notEqual(R.offers[0].key,R.offers[1].key);
  assert.equal((await R.api.waterCount({goal:0})).ok,false); assert.equal((await R.api.waterCount({goal:6})).goal,6);
  await R.api.setCfg({water:false}); R.adv(WATER_GAP); await pick(); assert.equal((await R.api.waterCount()).today,2);
});

// ---------- Memory tab section ----------
test('Memory section renders untrusted names as text, edits, deletes, exports', async()=>{
  const dom=new JSDOM('<!doctype html><body></body>'), document=dom.window.document;
  const h=(tag,props={},...kids)=>{ const e=document.createElement(tag); for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); }
    for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c))); return e; };
  let confirmYes=true; const toasts=[]; const R0={memory:async()=>[h('p',{},'v4 memories')]};
  const ext={R:R0,TABS:[],h,render:()=>{},toast:m=>toasts.push(m),confirm:async()=>confirmYes};
  const R=rig({ext,section:false}); const files=[]; installObjectsSection(R.F,R.api,{dl:(n,t)=>{ files.push([n,t]); return true; }});
  installObjectsSection(R.F,R.api,{dl:()=>true});                                  // idempotent: no double block
  const evil='<img src=x onerror="globalThis.pwned=1">';
  await R.api.mem.save({name:evil,aliases:[],home:'<b>shelf</b>',details:null,label:null,hist:null,color:[],aspect:1,thumb:'javascript:alert(1)',ts:R.t,upd:R.t,seen:{count:0,last:null},rejects:0});
  await R.api.mem.save({name:'mug',aliases:[],home:null,details:null,label:'cup',hist:null,color:[],aspect:1,thumb:'data:image/jpeg;base64,AAAA',ts:R.t,upd:R.t,seen:{count:0,last:null},rejects:0,weak:true});
  const root=document.createElement('div'); document.body.append(root); root.append(...(await R0.memory()).flat());
  assert.equal(root.querySelectorAll('section.ob').length,1); assert.match(root.textContent,/v4 memories/);
  assert.equal(root.querySelector('img[src="x"]'),null); assert.equal(root.querySelector('b'),null);
  assert.ok(root.textContent.includes(evil)); assert.ok(root.textContent.includes('goes in <b>shelf</b>'));
  const imgs=[...root.querySelectorAll('img.ob-thumb')]; assert.equal(imgs.length,1); assert.equal(imgs[0].getAttribute('src'),'data:image/jpeg;base64,AAAA');
  assert.match(root.textContent,/Today: 0 of 8/); assert.match(root.textContent,/weak snapshot/);
  for(const b of root.querySelectorAll('button')) assert.ok(b.getAttribute('aria-label'),'button has a label');
  // export
  await root.querySelector('button[aria-label="Export learned objects as JSON"]').onclick(); assert.equal(files[0][0],'looi-objects.json'); assert.equal(JSON.parse(files[0][1]).objects.length,2);
  // edit mug
  root.querySelector('button[aria-label="Edit mug"]').onclick(); root.replaceChildren(...(await R0.memory()).flat());
  const ed=root.querySelector('.ob-edit'); ed.querySelector('input[aria-label="Where it goes"]').value='the shelf'; await ed.querySelector('button[aria-label="Save changes"]').onclick();
  assert.equal((await R.api.mem.byName('mug')).home,'the shelf');
  // delete: "no" keeps it, "yes" removes it
  root.replaceChildren(...(await R0.memory()).flat()); confirmYes=false; await root.querySelector('button[aria-label="Delete mug"]').onclick(); assert.equal((await R.api.mem.all()).length,2);
  confirmYes=true; await root.querySelector('button[aria-label="Delete mug"]').onclick(); assert.equal((await R.api.mem.all()).length,1);
  // water goal
  root.replaceChildren(...(await R0.memory()).flat()); const g=root.querySelector('input[aria-label="Daily water goal"]'); g.value='5'; await g.onchange(); assert.equal(R.api.cfg.goal,5);
  g.value='99'; await g.onchange(); assert.equal(R.api.cfg.goal,5); assert.ok(toasts.includes('Goal must be 1 to 30'));
  assert.equal(globalThis.pwned,undefined);
});
