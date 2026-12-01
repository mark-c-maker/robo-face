// Teach-an-object + object conveniences. No model training: an object is remembered as a small colour signature (4x4x4 RGB histogram,
// dominant named colours, box aspect, the COCO label if the on-device detector knew it) plus a 32x32 thumbnail that never leaves the phone.
//   "this is my X"         -> object_learn   (region = detection near the hand / held up, else the hand area, else ask)
//   "where does my X go"   -> object_where   (+ object_update / object_forget / object_list)
//   "is that your X?"      -> rare, rate-limited recognition through the arbiter; "no" makes it ask less (3 strikes: never for that object)
//   "when did you last see a cup" -> seen_last (COCO things only, from the v4 world memory + scene tracker)
//   water buddy            -> counts drink pickups (lifts of a cup/bottle, NOT sips) per day, one cheer at the daily goal
// Honesty: weak evidence is said out loud, the recogniser never claims on a weak match, and "unknown" is answered as unknown.
import {installObjectsSection} from '../ui/objects.js';

export const MATCH=.78, MARGIN=.08, MAX_REJECTS=3, ASK_GAP=5*60000, OBJ_CD=15*60000, WATER_GAP=60000, COMPUTE_GAP=15000, ANSWER_MS=60000;
export const OBJ_PROMPT="Object memory: call object_learn ONLY when the user explicitly says something like 'this is my X' while showing a physical thing to the camera; never on your own. If it returns needs:'clarify', ask its question. Describe what was saved honestly, including any weak-evidence note.";
export const COCO=['person','bicycle','car','motorcycle','airplane','bus','train','truck','boat','traffic light','fire hydrant','stop sign','parking meter','bench','bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe','backpack','umbrella','handbag','tie','suitcase','frisbee','skis','snowboard','sports ball','kite','baseball bat','baseball glove','skateboard','surfboard','tennis racket','bottle','wine glass','cup','fork','knife','spoon','bowl','banana','apple','sandwich','orange','broccoli','carrot','hot dog','pizza','donut','cake','chair','couch','potted plant','bed','dining table','toilet','tv','laptop','mouse','remote','keyboard','cell phone','microwave','oven','toaster','sink','refrigerator','book','clock','vase','scissors','teddy bear','hair drier','toothbrush'];
// everyday words -> detector labels (a name like "my blue mug" can pick the right box among several)
const SYN={phone:['cell phone'],cellphone:['cell phone'],iphone:['cell phone'],smartphone:['cell phone'],mobile:['cell phone'],mug:['cup'],teacup:['cup'],coffee:['cup'],tumbler:['cup','bottle'],glass:['cup','wine glass'],thermos:['bottle'],flask:['bottle'],
  clicker:['remote'],controller:['remote'],television:['tv'],monitor:['tv','laptop'],computer:['laptop'],macbook:['laptop'],notebook:['book','laptop'],kindle:['book'],novel:['book'],bag:['handbag','backpack'],purse:['handbag'],
  plant:['potted plant'],sofa:['couch'],table:['dining table'],fridge:['refrigerator'],ball:['sports ball'],teddy:['teddy bear'],plush:['teddy bear'],stuffy:['teddy bear'],hairdryer:['hair drier'],dryer:['hair drier'],
  kitty:['cat'],kitten:['cat'],puppy:['dog'],doggo:['dog'],bike:['bicycle'],watch:['clock'],racket:['tennis racket'],skates:['skateboard'],board:['skateboard','surfboard'],luggage:['suitcase']};

// ---------- text helpers ----------
const clean=(s,max)=>String(s??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
// review fix: keep any Unicode letter/digit (was a-z0-9 only, so every non-Latin name normalised to '' and collided on dedupe/lookup)
const STOP=new Set(['my','the','a','an','our','this','that','your']);
export const norm=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N} ]+/gu,' ').split(/\s+/).filter(w=>w&&!STOP.has(w)).map(w=>w.length>3&&/[^s]s$/.test(w)?w.slice(0,-1):w).join(' ');
const lev=(a,b)=>{ const d=Array.from({length:b.length+1},(_,i)=>i); for(let i=1;i<=a.length;i++){ let p=d[0]; d[0]=i; for(let j=1;j<=b.length;j++){ const t=d[j]; d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]===b[j-1]?0:1)); p=t; } } return d[b.length]; };
// labels the detector could use for a thing the user named ([] = not something the camera model knows)
export function cocoFor(thing){
  // judge by the head noun at the end ("car keys" is keys, not a car; "cup of tea" is a cup)
  const n=String(thing||'').toLowerCase().replace(/[^a-z ]+/g,' ').replace(/\s+/g,' ').trim().split(' of ')[0].trim(); if(!n) return [];
  const hit=COCO.filter(l=>l!=='person'&&new RegExp(`(^|\\s)${l}(e?s)?$`).test(n)).sort((a,b)=>b.length-a.length); if(hit.length) return [hit[0]];
  return [...(SYN[norm(n).split(' ').pop()]||[])];
}
export const ago=ms=>{ const m=Math.round(ms/60000), h=Math.round(ms/3600000), d=Math.round(ms/86400000);
  return ms<60000?'just now':m<60?(m===1?'a minute ago':`${m} minutes ago`):ms<36*3600000?(h===1?'about an hour ago':`about ${h} hours ago`):d===1?'yesterday':`${d} days ago`; };
export const dayKey=t=>{ const d=new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

// ---------- region selection (pure) ----------
const area=b=>Math.max(0,b.w)*Math.max(0,b.h);
const inter=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
const ctr=b=>({x:b.x+b.w/2,y:b.y+b.h/2});
const listLabels=ls=>{ const u=[...new Set(ls)]; if(u.length===1) return `two ${u[0]}s`; return u.length===2?`a ${u[0]} and a ${u[1]}`:u.slice(0,-1).map(x=>'a '+x).join(', ')+' and a '+u[u.length-1]; };
// dets [{label,score,box}] in frame pixels, hand = hand box (pixels) or null, frame {w,h}, name = what the user called it, which = label the user picked after a clarify.
// -> {ok:true,box,label,score,source:'detection'|'hand'} | {ok:false,needs:'clarify',question,options?}
export function selectRegion({dets=[],hand=null,frame={w:480,h:360},name='',which=''}){
  const F=area(frame)||1, objs=dets.filter(d=>d&&d.box&&d.label&&d.label!=='person'&&(d.score??0)>=.4&&area(d.box)>=F*.004);
  let cand;
  if(hand){ const hc=ctr(hand), reach=Math.max(hand.w,hand.h)*1.2;
    cand=objs.filter(d=>inter(d.box,hand)>0||Math.hypot(ctr(d.box).x-hc.x,ctr(d.box).y-hc.y)<reach); }
  else cand=[];
  if(!cand.length) cand=objs.filter(d=>area(d.box)>=F*.08&&Math.abs(ctr(d.box).x/frame.w-.5)<.3&&Math.abs(ctr(d.box).y/frame.h-.5)<.3);   // clearly held up
  const want=new Set(cocoFor(which||name));
  if(cand.length>1&&want.size){ const m=cand.filter(d=>want.has(d.label)); if(m.length) cand=m; }
  cand.sort((a,b)=>area(b.box)-area(a.box));
  if(cand.length===1||(cand.length>1&&area(cand[0].box)>=2*area(cand[1].box))){ const d=cand[0]; return {ok:true,box:{...d.box},label:d.label,score:d.score??0,source:'detection'}; }
  if(cand.length>1){ const ls=cand.slice(0,3).map(d=>d.label); return {ok:false,needs:'clarify',options:[...new Set(ls)],question:`I see ${listLabels(ls)}. Which one is it? Hold just that one up in front of my eyes.`}; }
  if(hand&&area(hand)>=F*.01){ const pad=.4, b={x:hand.x-hand.w*pad,y:hand.y-hand.h*pad,w:hand.w*1.8,h:hand.h*1.8};          // the object in the hand: hand box ×1.8
    const x=Math.max(0,b.x), y=Math.max(0,b.y); return {ok:true,box:{x,y,w:Math.min(frame.w,b.x+b.w)-x,h:Math.min(frame.h,b.y+b.h)-y},label:null,score:0,source:'hand'}; }
  return {ok:false,needs:'clarify',question:'Hold it up closer, in front of my eyes, so I can get a good look.'};
}

// ---------- signature (pure, deterministic) ----------
export function rgbHsl(r,g,b){ r/=255; g/=255; b/=255; const mx=Math.max(r,g,b), mn=Math.min(r,g,b), l=(mx+mn)/2, d=mx-mn; if(!d) return [0,0,l];
  const s=d/(1-Math.abs(2*l-1)); let h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4; h*=60; if(h<0) h+=360; return [h,s,l]; }
export function colorName(h,s,l){
  if(l<.12) return 'black'; if(l>.9) return 'white'; if(s<.18) return l>.75?'white':l<.3?'black':'gray';
  if(h>=15&&h<50&&l<.42) return 'brown';
  return h<15?'red':h<40?'orange':h<68?'yellow':h<160?'green':h<190?'teal':h<255?'blue':h<290?'purple':h<335?'pink':'red';
}
// img: ImageData-like {width,height,data:RGBA}. meta: {box,label,score,frame,source}
export function signature(img,meta={}){
  const D=img.data, n=img.width*img.height, hist=new Array(64).fill(0), cnt=new Map(); let lsum=0;
  for(let i=0;i<n;i++){ const r=D[i*4], g=D[i*4+1], b=D[i*4+2]; hist[(r>>6)*16+(g>>6)*4+(b>>6)]++;
    const [h,s,l]=rgbHsl(r,g,b), nm=colorName(h,s,l); lsum+=l; const c=cnt.get(nm)||cnt.set(nm,{k:0,sx:0,sy:0,s:0,l:0}).get(nm);
    c.k++; c.sx+=Math.cos(h*Math.PI/180); c.sy+=Math.sin(h*Math.PI/180); c.s+=s; c.l+=l; }
  const r4=x=>Math.round(x*1e4)/1e4;
  const color=[...cnt.entries()].map(([name,c])=>({name,share:r4(c.k/n),h:Math.round(((Math.atan2(c.sy,c.sx)*180/Math.PI)+360)%360),s:Math.round(c.s/c.k*100),l:Math.round(c.l/c.k*100)}))
    .sort((a,b)=>b.share-a.share||(a.name<b.name?-1:1)).filter((c,i)=>i===0||c.share>=.12).slice(0,3);
  const b=meta.box, f=meta.frame||{w:480,h:360};
  return {hist:hist.map(v=>r4(v/n)),color,aspect:b&&b.h?Math.round(b.w/b.h*100)/100:1,label:meta.label||null,light:Math.round(lsum/n*100)/100,frac:b?Math.round(area(b)/(area(f)||1)*1000)/1000:null};
}
export const histMatch=(a,b)=>{ let s=0; for(let i=0;i<64;i++) s+=Math.min(a[i]||0,b[i]||0); return Math.round(s*1e4)/1e4; };
export function describe(sig){
  const cs=sig.color.map(c=>c.name), col=cs.length?(cs.length>1?cs.slice(0,-1).join(', ')+' and '+cs[cs.length-1]:cs[0]):'';
  const shape=sig.aspect<.75?'tall':sig.aspect>1.33?'wide':'roughly square';
  const s=`${col?col+' ':''}${sig.label||'thing'}, ${shape} in shape`; return (/^[aeiou]/i.test(s)?'an ':'a ')+s;
}
export function weakReasons(sel,sig){
  const w=[]; if(sel.source==='hand') w.push("I couldn't tell what kind of thing it is, so I mostly remembered its colours (my snapshot probably includes some of your hand)");
  else if(sel.score<.6) w.push("I wasn't very sure what kind of thing it is");
  if(sig.frac!=null&&sig.frac<.02) w.push('it looked small or far away'); if(sig.light<.15) w.push("it's quite dark");
  return w;
}
// best learned object for a signature. objects: stored records. -> {ok,obj,score,second,reason}
export function matchSignature(sig,objects){
  const sc=objects.filter(o=>o.hist&&(o.rejects||0)<MAX_REJECTS&&!(sig.label&&o.label&&sig.label!==o.label)).map(o=>({o,s:histMatch(sig.hist,o.hist)})).sort((a,b)=>b.s-a.s);
  if(!sc.length) return {ok:false,reason:'none'}; const [b,s2]=sc, second=s2?s2.s:0, need=MATCH+.05*(b.o.rejects||0);
  if(b.s<need) return {ok:false,reason:'weak',obj:b.o,score:b.s,second}; if(b.s-second<MARGIN) return {ok:false,reason:'ambiguous',obj:b.o,score:b.s,second};
  return {ok:true,obj:b.o,score:b.s,second};
}

// ---------- the object store ----------
export class ObjectMemory{
  constructor({store,now=Date.now}){ this.s=store; this.now=now; }
  all(){ return this.s.all('objects').then(a=>a.sort((x,y)=>(y.upd||y.ts)-(x.upd||x.ts))); }
  // fuzzy name/alias lookup -> {obj} | {obj:null,amb:[names]} | {obj:null}
  async find(name){
    const q=norm(name); if(!q) return {obj:null}; const all=await this.all(), keys=o=>[o.name,...(o.aliases||[])].map(norm).filter(Boolean);
    let m=all.filter(o=>keys(o).includes(q)); if(m.length) return {obj:m[0]};
    m=all.filter(o=>keys(o).some(k=>k.length>=3&&(q.includes(k)||k.includes(q)&&q.length>=3)));
    if(!m.length){ const qw=new Set(q.split(' ')); m=all.filter(o=>keys(o).some(k=>{ const kw=k.split(' '), hit=kw.filter(w=>qw.has(w)).length; return hit/Math.max(kw.length,qw.size)>=.5; })); }
    if(!m.length) m=all.filter(o=>keys(o).some(k=>k.length>=4&&lev(k,q)<=(k.length>=7?2:1)));
    if(m.length===1) return {obj:m[0]}; if(m.length>1){ const ex=m.filter(o=>keys(o).some(k=>k.split(' ').pop()===q.split(' ').pop())); if(ex.length===1) return {obj:ex[0]}; return {obj:null,amb:m.map(o=>o.name)}; }
    return {obj:null};
  }
  async byName(name){ const q=norm(name); if(!q) return null; return (await this.all()).find(o=>norm(o.name)===q||(o.aliases||[]).some(a=>norm(a)===q))||null; }
  async save(rec){ if(rec.id!=null){ await this.s.put('objects',rec); return rec; } const id=await this.s.add('objects',rec); return {...rec,id}; }
  remove(id){ return this.s.remove('objects',id); }
}

// ---------- install ----------
// F: pm, bus, store, choreo, reg, env, arbiter, tap, tracker, vision, ext, ui, now. opts: encode(img)->dataURL|null, section:false
export function installObjects(F,opts={}){
  const {store,choreo,env,bus,pm}=F, now=F.now||(()=>Date.now()), mem=new ObjectMemory({store,now}), offs=[];
  const encode=opts.encode||defaultEncode;
  const C0={recognize:true,water:true,goal:8}; let cfg={...C0}, lastAsk=-1e15, lastCompute=-1e15, pending=null, lastDrink=-1e15; const objAsk=new Map();
  const ready=Promise.resolve(store.get('objects.cfg',null)).then(v=>{ if(v&&typeof v==='object') cfg={...C0,...v}; }).catch(()=>{});
  const has=id=>!F.reg?.has||F.reg.has(id);
  const play=(ids,o={})=>{ if(!choreo?.play||env?.mode?.()==='off') return null; for(const id of [].concat(ids)){ try{ const r=choreo.play(id,{src:'app',silent:env?.muted?.()||undefined,...o}); if(r?.ok) return id; if(r?.reason!=='unknown') return null; }catch{ return null; } } return null; };
  const camOn=()=>!!(F.tap&&(F.tap.live??F.tap.video)&&(F.vision?.on!==false));
  const grab=box=>{ try{ return F.tap.grab(box,{w:32,h:32}); }catch{ return null; } };
  const public_=o=>({name:o.name,home:o.home||null,details:o.details||null,looks:o.desc||null,learned:dayKey(o.ts)});

  // --- learn ---
  async function learn({name,location,details,which}={}){
    name=clean(name,40); if(!name) return {ok:false,error:'What is it called? Say "this is my ..." with a name.'};
    if(!camOn()) return {ok:false,error:"My camera is off, so I can't see it. Turn the camera on, then hold it up in front of me and tell me again."};
    play(['scan_object','focus']);
    const tap=F.tap, sel=selectRegion({dets:tap.dets||[],hand:tap.handBox?.(0)||null,frame:tap.frame,name,which:clean(which,30)});
    if(!sel.ok) return {ok:false,needs:'clarify',question:sel.question,options:sel.options,error:sel.question};
    const img=grab(sel.box); if(!img) return {ok:false,error:"I couldn't get a clear picture from the camera just now. Try again in a moment."};
    const sig=signature(img,{...sel,frame:tap.frame}), weak=weakReasons(sel,sig), t=now(), desc=describe(sig);
    let thumb=null; try{ thumb=encode(img); }catch{} if(thumb&&!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(thumb)) thumb=null;
    const old=await mem.byName(name);
    const rec={...(old||{aliases:[],seen:{count:0,last:null},rejects:0,ts:t}),name:old?.name||name,home:clean(location,80)||old?.home||null,details:clean(details,200)||old?.details||null,
      label:sig.label,color:sig.color,hist:sig.hist,aspect:sig.aspect,thumb,desc,weak:weak.length>0,upd:t,rejects:0};
    const saved=await mem.save(rec); play(['learn_object','eureka']); bus?.emit?.('object:learned',saved);
    const note=weak.length?`Weak evidence: ${weak.join('; ')}. I may not recognise it later.`:null;
    return {ok:true,updated:!!old,name:saved.name,saved:desc,home:saved.home,note,summary:`${old?'Updated':'Learned'} your ${saved.name}: ${desc}${saved.home?`, goes in ${saved.home}`:''}`};
  }
  // --- where / update / forget / list ---
  async function where({name}={}){
    const f=await mem.find(clean(name,60)); if(f.amb) return {ok:false,error:`Did you mean ${f.amb.slice(0,3).join(' or ')}?`};
    const o=f.obj; if(!o) return {ok:true,known:false,answer:`I don't know a "${clean(name,40)}" yet. Show it to me and say "this is my ${clean(name,40)}".`};
    return {ok:true,known:true,name:o.name,home:o.home||null,answer:o.home?`Your ${o.name} goes in ${o.home}.`:`I know your ${o.name}, but you haven't told me where it goes.`,details:o.details||undefined};
  }
  // review fix: the Memory tab passes the record id (internal only, not in the tool schema) so edit/delete hit exactly the row tapped, not a fuzzy match
  const pick=async(id,name)=>id!=null?{obj:(await mem.all()).find(o=>o.id===id)||null}:mem.find(clean(name,60));
  async function update({id,name,new_name,location,details}={}){
    const f=await pick(id,name); if(!f.obj) return {ok:false,error:f.amb?`Did you mean ${f.amb.slice(0,3).join(' or ')}?`:`I don't know a "${clean(name,40)}".`};
    const o=f.obj, nn=clean(new_name,40);
    if(nn&&norm(nn)!==norm(o.name)){ const clash=await mem.byName(nn); if(clash&&clash.id!==o.id) return {ok:false,error:`I already know something called ${clash.name}.`}; o.aliases=[...new Set([...(o.aliases||[]),o.name])].slice(-5); o.name=nn; }
    if(location!=null) o.home=clean(location,80)||null; if(details!=null) o.details=clean(details,200)||null;
    if(!nn&&location==null&&details==null) return {ok:false,error:'Nothing to change: give a new name, location or details.'};
    o.upd=now(); await mem.save(o); return {ok:true,...public_(o),summary:`Updated your ${o.name}`};
  }
  async function forget({id,name}={}){ const f=await pick(id,name); if(!f.obj) return {ok:false,error:f.amb?`Did you mean ${f.amb.slice(0,3).join(' or ')}?`:`I don't know a "${clean(name,40)}".`};
    await mem.remove(f.obj.id); return {ok:true,forgot:f.obj.name,summary:`Forgot your ${f.obj.name}`}; }
  async function list(){ const a=await mem.all(); return {ok:true,count:a.length,objects:a.slice(0,30).map(public_)}; }

  // --- seen_last (COCO things only) ---
  async function seenLast({thing}={}){
    const t=now(), th=clean(thing,60), mine=(await mem.find(th)).obj||null; let labels=cocoFor(th);
    if(!labels.length&&mine?.label) labels=[mine.label];
    if(!labels.length){ const home=mine?.home?` You told me your ${mine.name} goes in ${mine.home}.`:'';
      return {ok:true,known:false,answer:`I can only keep track of everyday things my camera model recognises, like cups, bottles, phones, books and remotes. "${th}" isn't one I can spot on its own.${home}`}; }
    const tr=F.tracker, world=F.vision?.world||{}; let best=0, now_=null, which=labels[0];   // review fix: now_ holds the label actually in view (a later label could overwrite `which`)
    for(const l of labels){
      if(tr){ for(const x of tr.tr?.values?.()||[]) if(x.label===l){ if(x.present&&t-x.last<5000&&!now_) now_=l; if(x.last>best){ best=x.last; which=l; } }
        for(const g of tr.ghosts||[]) if(g.label===l&&g.tr?.last>best){ best=g.tr.last; which=l; }
        for(const e of tr.events||[]) if(e.label===l&&e.t>best){ best=e.t; which=l; } }
      const w=world[l]; if(w?.last>best){ best=w.last; which=l; } }
    const off=!camOn()?' My camera is off right now, so I am not watching.':'', yours=mine?` (I can't tell whether it was your ${mine.name}.)`:'';
    if(now_&&camOn()) return {ok:true,seen:true,label:now_,answer:`I can see a ${now_} right now.${yours}`};
    if(!best) return {ok:true,seen:false,label:which,answer:`I haven't seen a ${which}.${off}`};
    return {ok:true,seen:true,label:which,ago_ms:t-best,answer:`I last saw a ${which} ${ago(t-best)}.${yours}${off}`};
  }

  // --- water buddy ---
  const W0=()=>({day:dayKey(now()),count:0,cheered:false});
  async function water(){ const w=await store.get('water',null); return w&&w.day===dayKey(now())?w:W0(); }
  async function onDrink(){
    await ready; if(!cfg.water) return; const t=now(); if(t-lastDrink<WATER_GAP) return; lastDrink=t;   // review fix: await ready so a saved "water off" holds right after boot
    const w=await water(); w.count++; const goal=cfg.goal||8;
    if(w.count>=goal&&!w.cheered){ w.cheered=true; await store.set('water',w);
      const p={cat:'social',key:'water:'+w.day,importance:.4,cd:20*3600000,text:`Water goal! That's ${w.count} times you've picked up a drink today.`,emotion:'happy',move:has('hydrate_cheer')?'hydrate_cheer':'celebrate'};
      try{ if(F.arbiter?.offer) await F.arbiter.offer(p); else play(p.move); }catch(e){ console.warn('[objects] water cheer',e); } return w; }
    await store.set('water',w); return w;
  }
  async function waterCount({goal}={}){ await ready;
    if(goal!=null){ if(!Number.isInteger(goal)||goal<1||goal>30) return {ok:false,error:'The goal must be a whole number from 1 to 30.'}; await setCfg({goal}); }
    const w=await water(); return {ok:true,today:w.count,goal:cfg.goal,counting:cfg.water,camera:camOn(),note:'I count the times you lift a cup or bottle in front of my camera, not sips or amounts, and only while the camera is on.'};
  }
  async function setCfg(p){ await ready; cfg={...cfg,...p}; if(cfg.goal!=null) cfg.goal=Math.max(1,Math.min(30,Math.round(+cfg.goal)||8)); await store.set('objects.cfg',cfg); return cfg; }

  // --- recognition ---
  async function recognize(e){
    await ready; const t=now(); if(!cfg.recognize||!camOn()||t-lastAsk<ASK_GAP||t-lastCompute<COMPUTE_GAP||pending&&t-pending.at<ANSWER_MS) return null;   // review fix: await ready so a saved "recognize off" holds right after boot
    const objs=await mem.all(); if(!objs.length) return null;
    const ds=(F.tap.dets||[]).filter(d=>d.label===e.label&&d.box), fr=F.tap.frame||{w:480,h:360}; if(!ds.length) return null;
    const d=e.x!=null?ds.sort((a,b)=>Math.hypot(ctr(a.box).x/fr.w-e.x,ctr(a.box).y/fr.h-e.y)-Math.hypot(ctr(b.box).x/fr.w-e.x,ctr(b.box).y/fr.h-e.y))[0]:ds.sort((a,b)=>area(b.box)-area(a.box))[0];
    lastCompute=t; const img=grab(d.box); if(!img) return null;
    const m=matchSignature(signature(img,{box:d.box,label:d.label,frame:fr}),objs); if(!m.ok) return {asked:false,reason:m.reason};
    if(t-(objAsk.get(m.obj.id)||-1e15)<OBJ_CD) return {asked:false,reason:'cooldown'};
    const p={cat:'social',importance:.35,key:'obj:'+m.obj.id,cd:OBJ_CD,text:`Is that your ${m.obj.name}?`,emotion:'curious',move:has('recognize_object')?'recognize_object':'doubletake'};
    let r={action:'drop'}; try{ if(F.arbiter?.offer) r=await F.arbiter.offer(p)||r; else { const id=play(p.move); r={action:id?'emote':'drop'}; } }catch(err){ console.warn('[objects] offer',err); }
    if(r.action==='drop') return {asked:false,reason:'arbiter'};
    // a yes/no is only expected when the question was actually spoken now (queued may expire unsaid, emote asks nothing)
    lastAsk=t; objAsk.set(m.obj.id,t); if(r.action==='speak') pending={id:m.obj.id,at:now()};
    bus?.emit?.('object:recognized',{id:m.obj.id,name:m.obj.name,confidence:m.score});
    return {asked:r.action!=='emote',obj:m.obj.name,score:m.score,action:r.action};
  }
  async function answer(yes){ const p=pending; pending=null; if(!p) return null; const o=(await mem.all()).find(x=>x.id===p.id); if(!o) return null;
    if(yes){ o.seen={count:(o.seen?.count||0)+1,last:now()}; } else o.rejects=(o.rejects||0)+1; await mem.save(o); return o; }
  const NO=/^\W*(no|nope|nah|not (really|it|mine)|that'?s not|wrong|negative)\b/i, YES=/^\W*(yes|yeah|yep|yup|it is|correct|right|sure is|that'?s (it|right|mine))\b/i;
  // only the NEXT user message, within ANSWER_MS, can answer; anything else (or a late reply) just closes the question
  if(bus?.on) offs.push(bus.on('convo:add',e=>{ if(!pending||e?.role!=='user') return; if(now()-pending.at>ANSWER_MS){ pending=null; return; }
    const s=String(e.text||''); if(NO.test(s)) answer(false).catch(()=>{}); else if(YES.test(s)) answer(true).catch(()=>{}); else pending=null; }));

  const api={mem,learn,where,update,forget,list,seenLast,waterCount,water,setCfg,answer,recognize,ready,
    get cfg(){ return {...cfg}; },
    async exportJSON(){ return JSON.stringify({app:'LOOI',kind:'objects',exported:new Date(now()).toISOString(),objects:await mem.all()},null,1); },
    // boot: tracker emit -> api.onScene(e) (alongside reactions.onScene)
    onScene(e){ if(!e) return; try{
      if(e.type==='pickup'&&e.cat==='drink') onDrink().catch(err=>console.warn('[objects] water',err));
      else if((e.type==='held_up'||e.type==='appear')&&e.label&&e.label!=='person') recognize(e).catch(err=>console.warn('[objects] recognize',err));
    }catch(err){ console.warn('[objects]',err); } },
    promptLine:()=>OBJ_PROMPT,
    stop(){ offs.forEach(f=>f()); }};

  const P='Use only when the user explicitly says "this is my X" while showing it to the camera.';
  const plugin={id:'objects',name:'Objects',icon:'🧸',enabledByDefault:true,permissions:[],
    description:'things you taught LOOI and where they go; when it last saw a cup/phone/etc; water pickups',
    groups:[{id:'objects',desc:'objects the user taught me: learn, where it goes, rename, forget, list',hint:/\b(this|that|these|it)('?s| is| are) (my|our)\b|\bwhere (does|do|should|did) .*\b(go|goes|belong|live|kept|keep|put)\b|\bmy \w+( \w+)? (goes|belongs?|lives?)\b|\b(learn|teach)\b.*\b(this|my|object|thing)|\bobjects?\b|things you (know|learned)|\b(forget|rename)\b.*\b(my|the|that|this)\b|\bput (it|this|my)\b.*\b(away|back)\b/i},
      {id:'lastseen',desc:'when I last saw a cup, phone, book, remote etc. on camera',hint:/\blast (see|saw|seen)\b|\bhave you seen\b|\bdid you see\b|\bwhere did (i|you) (leave|put|see)\b|\bwhen did you\b.*\bsee\b|\bseen (my|a|the)\b|\b(lost|can'?t find) my\b/i},
      {id:'water',desc:'how many times the user picked up a drink today; water goal',hint:/\bwater\b|hydrat|\bdrinks?\b|\bdrank\b|\bthirsty\b|\bsips?\b|\bcups? of\b/i}],
    tools:[
      {name:'object_learn',group:'objects',description:`Remember a physical object the user is showing the camera (looks + where it goes). ${P}`,
        parameters:{type:'object',properties:{name:{type:'string',description:'what the user calls it'},location:{type:'string',description:'where it belongs, optional'},details:{type:'string',description:'optional'},which:{type:'string',description:'only after a clarify question: the thing the user picked, e.g. cup'}},required:['name']},
        activity:a=>`🧸 learning ${clean(a.name,30)}`,run:a=>learn(a)},
      {name:'object_where',group:'objects',description:'Where a learned object belongs.',parameters:{type:'object',properties:{name:{type:'string'}},required:['name']},run:a=>where(a)},
      {name:'object_update',group:'objects',description:'Rename a learned object or change where it goes / its details.',parameters:{type:'object',properties:{name:{type:'string'},new_name:{type:'string'},location:{type:'string'},details:{type:'string'}},required:['name']},run:({id,...a})=>update(a)},
      {name:'object_forget',group:'objects',description:'Forget a learned object.',parameters:{type:'object',properties:{name:{type:'string'}},required:['name']},
        confirm:async a=>{ const f=await mem.find(clean(a.name,60)); return f.obj?`Forget your ${f.obj.name} (its picture and where it goes)?`:false; },run:({id,...a})=>forget(a)},
      {name:'object_list',group:'objects',description:'List learned objects.',parameters:{type:'object',properties:{}},run:()=>list()},
      {name:'seen_last',group:'lastseen',description:'When the camera last saw a kind of everyday thing (cup, bottle, phone, book, remote, laptop...).',parameters:{type:'object',properties:{thing:{type:'string'}},required:['thing']},run:a=>seenLast(a)},
      {name:'water_count',group:'water',description:'Drink pickups seen today vs the daily goal (counts lifts, not sips). goal sets a new daily goal.',parameters:{type:'object',properties:{goal:{type:'integer',description:'1-30, optional'}}},run:a=>waterCount(a)}]};
  api.plugin=plugin;
  try{ pm?.register(plugin); }catch(e){ console.warn('[objects] plugin not registered:',e); }
  if(F.ext&&opts.section!==false){ try{ api.section=installObjectsSection(F,api); }catch(e){ console.warn('[objects] Memory section not installed:',e); } }
  return api;
}
function defaultEncode(img){
  if(typeof document==='undefined') return null; const c=document.createElement('canvas'); c.width=img.width; c.height=img.height; const x=c.getContext?.('2d'); if(!x) return null;
  x.putImageData(img,0,0); return c.toDataURL('image/jpeg',.7);
}
