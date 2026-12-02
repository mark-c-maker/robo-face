// 3D memory map (Memory tab): everything LOOI remembers as a rotating constellation. Memories hang off their category, learned objects link to
// the place they live, camera sightings and running jokes get their own clusters, and items that share words are linked to each other.
// Pure canvas 2D with a small perspective projection: no libraries, no network, nothing leaves the phone. Text is only ever set as text.
import {toks} from '../memory/memory.js';
export const GROUPS={core:{c:'#cfe8f5',label:'LOOI'},profile:{c:'#78dcff',label:'About you'},preference:{c:'#ffaad2',label:'Likes'},project:{c:'#ffd25a',label:'Projects'},
  shared:{c:'#b48cff',label:'Shared moments'},other:{c:'#9fb4c8',label:'Other'},objects:{c:'#7dffc8',label:'Your things'},places:{c:'#ffb86b',label:'Places'},
  seen:{c:'#6e96be',label:'Seen by camera'},jokes:{c:'#ff8a5c',label:'Running jokes'}};
const short=(s,n=34)=>{ s=String(s||'').replace(/\s+/g,' ').trim(); return s.length>n?s.slice(0,n-1)+'…':s; };
const day=ts=>ts?new Date(ts).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'';
const SRC={user:'you said it','user-manual':'typed by you',inferred:'a guess'};
export const MAX_SEEN=25, MAX_LINKS=3;

// ---------- graph (pure) ----------
export function buildGraph({memories=[],objects=[],world={},jokes=[]}={},{maxLinks=MAX_LINKS}={}){
  const nodes=[{id:'looi',kind:'core',group:'core',label:'LOOI',text:'Everything LOOI remembers about you, on this phone.'}], links=[], byId=new Map([['looi',nodes[0]]]);
  const add=n=>{ if(byId.has(n.id)) return byId.get(n.id); nodes.push(n); byId.set(n.id,n); return n; };
  const link=(a,b,kind='tree',w=1)=>links.push({a,b,kind,w});
  const hub=g=>{ const id='hub:'+g; if(!byId.has(id)){ add({id,kind:'hub',group:g,label:GROUPS[g]?.label||g}); link('looi',id,'hub'); } return id; };
  for(const m of memories){ if(!m||!m.text) continue; const g=GROUPS[m.cat]?m.cat:'other';
    add({id:'m'+m.id,kind:'memory',group:g,label:short(m.text),text:m.text,meta:[GROUPS[g].label,SRC[m.source]||m.source,day(m.ts)].filter(Boolean).join(' · '),words:toks(m.text)}); link(hub(g),'m'+m.id); }
  for(const o of objects){ if(!o||!o.name) continue; const id='o'+o.id;
    add({id,kind:'object',group:'objects',label:short(o.name,24),text:[o.desc,o.details].filter(Boolean).join('. ')||o.name,meta:['learned '+day(o.ts),o.home?'lives in '+o.home:null].filter(Boolean).join(' · '),words:toks(o.name+' '+(o.details||''))}); link(hub('objects'),id);
    if(o.home){ const pid='p:'+String(o.home).toLowerCase().replace(/\s+/g,' ').trim(); add({id:pid,kind:'place',group:'places',label:short(o.home,26),text:'A place your things live.',meta:'place'}); if(!links.some(l=>l.a===hub('places')&&l.b===pid)) link(hub('places'),pid); link(id,pid,'home',1.5); } }
  const seen=Object.entries(world||{}).filter(([k,v])=>k!=='person'&&v&&v.n>0).sort((a,b)=>b[1].n-a[1].n).slice(0,MAX_SEEN);
  for(const [k,v] of seen){ const id='s:'+k; add({id,kind:'seen',group:'seen',label:k,text:`The camera has noticed a ${k} around here.`,meta:`seen ${v.n}×${v.last?' · last '+day(v.last):''}`,weight:Math.min(1.8,1+Math.log10(v.n)*.5),words:toks(k)}); link(hub('seen'),id); }
  for(const j of jokes){ if(!j||!j.text) continue; const id='j'+j.id; add({id,kind:'joke',group:'jokes',label:short(j.text),text:j.text,meta:['running joke',j.quote?`you said: "${short(j.quote,60)}"`:null,day(j.ts)].filter(Boolean).join(' · '),words:toks(j.text)}); link(hub('jokes'),id); }
  // cross links: leaves that share meaningful words (strongest few per node, so it stays readable)
  const leaves=nodes.filter(n=>n.words?.length), cand=new Map();
  for(let i=0;i<leaves.length;i++){ const A=new Set(leaves[i].words.filter(w=>w.length>3)); if(!A.size) continue;
    for(let j=i+1;j<leaves.length;j++){ let s=0; for(const w of leaves[j].words) if(w.length>3&&A.has(w)) s++; if(!s) continue;
      for(const [x,y] of [[leaves[i],leaves[j]],[leaves[j],leaves[i]]]){ if(!cand.has(x.id)) cand.set(x.id,[]); cand.get(x.id).push([s,y.id]); } } }
  const done=new Set(), deg=new Map(), full=id=>(deg.get(id)||0)>=maxLinks*2; // hard cap per node, or near-identical memories turn into a hairball
  for(const [id,list] of cand) for(const [s,other] of list.sort((a,b)=>b[0]-a[0]).slice(0,maxLinks)){ const k=[id,other].sort().join('|'); if(done.has(k)||full(id)||full(other)) continue;
    done.add(k); deg.set(id,(deg.get(id)||0)+1); deg.set(other,(deg.get(other)||0)+1); link(id,other,'related',Math.min(3,s)); }
  for(const n of nodes) delete n.words;
  return {nodes,links,counts:{memories:memories.length,objects:objects.length,places:nodes.filter(n=>n.kind==='place').length,seen:seen.length,jokes:jokes.length}};
}
export const neighbors=(g,id)=>g.links.filter(l=>l.a===id||l.b===id).map(l=>l.a===id?l.b:l.a);

// ---------- 3D force layout (pure, deterministic for a given graph) ----------
const hash=s=>{ let h=2166136261; for(const c of String(s)) h=Math.imul(h^c.charCodeAt(0),16777619); return h>>>0; };
const rnd=seed=>()=>{ seed=(seed+0x6D2B79F5)|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
export function initLayout(g){
  const idx=new Map(g.nodes.map((n,i)=>[n.id,i])), R=rnd(hash(g.nodes.length+':'+g.links.length));
  for(const n of g.nodes){ if(n.kind==='core'){ n.x=n.y=n.z=0; } else{ const r=n.kind==='hub'?60:120, u=R()*2-1, t=R()*6.283, s=Math.sqrt(1-u*u); n.x=r*s*Math.cos(t); n.y=r*u; n.z=r*s*Math.sin(t); } n.vx=n.vy=n.vz=0; }
  g._L=g.links.map(l=>({a:idx.get(l.a),b:idx.get(l.b),len:l.kind==='hub'?90:l.kind==='related'?70:l.kind==='home'?40:55,k:l.kind==='related'?.015*l.w:.05})).filter(l=>l.a!=null&&l.b!=null);
  g._alpha=1; return g;
}
// one simulation step; returns true while still moving noticeably
export function stepLayout(g){
  const N=g.nodes, a=g._alpha; if(a<.004) return false;
  for(let i=0;i<N.length;i++){ const p=N[i]; for(let j=i+1;j<N.length;j++){ const q=N[j]; let dx=p.x-q.x, dy=p.y-q.y, dz=p.z-q.z, d2=dx*dx+dy*dy+dz*dz+.01; if(d2>90000) continue;
    const f=900/d2*a, d=Math.sqrt(d2); dx/=d; dy/=d; dz/=d; p.vx+=dx*f; p.vy+=dy*f; p.vz+=dz*f; q.vx-=dx*f; q.vy-=dy*f; q.vz-=dz*f; } }
  for(const l of g._L){ const p=N[l.a], q=N[l.b]; let dx=q.x-p.x, dy=q.y-p.y, dz=q.z-p.z; const d=Math.sqrt(dx*dx+dy*dy+dz*dz)||.01, f=(d-l.len)*l.k*a; dx/=d; dy/=d; dz/=d;
    p.vx+=dx*f; p.vy+=dy*f; p.vz+=dz*f; q.vx-=dx*f; q.vy-=dy*f; q.vz-=dz*f; }
  let move=0; for(const p of N){ if(p.kind==='core'){ p.vx=p.vy=p.vz=0; continue; } p.vx-=p.x*.002*a; p.vy-=p.y*.002*a; p.vz-=p.z*.002*a; p.vx*=.82; p.vy*=.82; p.vz*=.82; p.x+=p.vx; p.y+=p.vy; p.z+=p.vz; move+=Math.abs(p.vx)+Math.abs(p.vy)+Math.abs(p.vz); }
  g._alpha*=.985; return move/N.length>.01;
}
export function radius(g){ let r=1; for(const n of g.nodes) r=Math.max(r,Math.hypot(n.x,n.y,n.z)); return r; }
// rotate (yaw around Y, then pitch around X) and project with a pinhole camera; s = scale for sizes, z = depth (bigger = nearer)
export function project(n,{yaw,pitch,dist,focal,cx,cy}){
  const cyw=Math.cos(yaw), syw=Math.sin(yaw), cp=Math.cos(pitch), sp=Math.sin(pitch);
  const x1=n.x*cyw-n.z*syw, z1=n.x*syw+n.z*cyw, y2=n.y*cp-z1*sp, z2=n.y*sp+z1*cp, d=dist+z2, s=focal/Math.max(1,d);
  return {x:cx+x1*s,y:cy+y2*s,s,z:-z2};
}

// ---------- renderer ----------
export class MemMap{
  constructor(canvas,g,{onSelect=()=>{},win=globalThis.window,reduced=false}={}){
    Object.assign(this,{cv:canvas,g,onSelect,win,reduced}); this.ctx=canvas.getContext('2d'); this.yaw=.6; this.pitch=-.25; this.zoom=1; this.sel=null; this.hidden=new Set();
    this.idleAt=0; this.ptrs=new Map(); this.byId=new Map(g.nodes.map(n=>[n.id,n])); this.raf=0; this.alive=true; initLayout(g); this._fitDone=false; this._bind(); this.frame=this.frame.bind(this); this.kick();
  }
  _bind(){
    const cv=this.cv; cv.style.touchAction='none';
    cv.onpointerdown=e=>{ cv.setPointerCapture?.(e.pointerId); this.ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY}); this.idleAt=performance.now(); this.kick(); };
    cv.onpointermove=e=>{ const p=this.ptrs.get(e.pointerId); if(!p) return; const dx=e.clientX-p.x, dy=e.clientY-p.y;
      if(this.ptrs.size===1){ this.yaw+=dx*.008; this.pitch=Math.max(-1.4,Math.min(1.4,this.pitch+dy*.008)); }
      else if(this.ptrs.size===2){ const [a,b]=[...this.ptrs.values()], d0=Math.hypot(a.x-b.x,a.y-b.y); p.x=e.clientX; p.y=e.clientY; const d1=Math.hypot(a.x-b.x,a.y-b.y); if(d0>0) this.setZoom(this.zoom*d1/d0); }
      p.x=e.clientX; p.y=e.clientY; this.idleAt=performance.now(); this.kick(); };
    const up=e=>{ const p=this.ptrs.get(e.pointerId); this.ptrs.delete(e.pointerId); if(p&&this.ptrs.size===0&&Math.hypot(e.clientX-p.x0,e.clientY-p.y0)<8) this.tap(e); };
    cv.onpointerup=up; cv.onpointercancel=e=>this.ptrs.delete(e.pointerId);
    cv.onwheel=e=>{ e.preventDefault(); this.setZoom(this.zoom*Math.exp(-e.deltaY*.0015)); this.idleAt=performance.now(); this.kick(); };
    this._vis=()=>{ if(!this.win?.document?.hidden) this.kick(); }; this.win?.document?.addEventListener?.('visibilitychange',this._vis);
  }
  setZoom(z){ this.zoom=Math.max(.4,Math.min(4,z)); }
  view(){ const r=this.cv.getBoundingClientRect(), w=r.width||300, h=r.height||300, rad=radius(this.g), dist=rad*2.6+60; return {yaw:this.yaw,pitch:this.pitch,dist,focal:Math.min(w,h)*.5*(dist/(rad+30))*this.zoom*1.3,cx:w/2,cy:h/2,w,h}; }
  tap(e){ const r=this.cv.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top, v=this.view(); let best=null, bd=26;
    for(const n of this.g.nodes){ if(this.hidden.has(n.group)) continue; const p=project(n,v), d=Math.hypot(p.x-x,p.y-y)-this.size(n,p.s); if(d<bd){ bd=d; best=n; } }
    this.select(best); }
  select(n){ this.sel=n?n.id:null; this.onSelect(n||null); this.kick(); }
  size(n,s){ const base=n.kind==='core'?9:n.kind==='hub'?6.5:n.kind==='place'?5:4.2*(n.weight||1); return Math.max(2,base*s*1.4); }
  setHidden(groups){ this.hidden=new Set(groups); if(this.sel&&this.hidden.has(this.byId.get(this.sel)?.group)) this.select(null); this.kick(); }
  recenter(){ this.yaw=.6; this.pitch=-.25; this.zoom=1; this.kick(); }
  kick(){ if(!this.raf&&this.alive) this.raf=(this.win?.requestAnimationFrame||(f=>setTimeout(f,16)))(this.frame); }
  frame(t){
    this.raf=0; if(!this.alive) return;
    if(!this.cv.isConnected){ this.stop(); return; }                       // tab closed / re-rendered: stop for good
    if(this.win?.document?.hidden) return;                                // resumes on visibilitychange
    let moving=false; for(let i=0;i<3;i++) moving=stepLayout(this.g)||moving;
    const spin=!this.reduced&&!this.ptrs.size&&performance.now()-this.idleAt>4000; if(spin) this.yaw+=.0025;
    this.draw(); if(moving||spin||this.ptrs.size) this.kick();
  }
  draw(){
    const cv=this.cv, c=this.ctx, dpr=this.win?.devicePixelRatio||1, r=cv.getBoundingClientRect(), W=Math.max(1,Math.round(r.width*dpr)), H=Math.max(1,Math.round(r.height*dpr));
    if(cv.width!==W||cv.height!==H){ cv.width=W; cv.height=H; }
    c.setTransform(dpr,0,0,dpr,0,0); c.clearRect(0,0,r.width,r.height);
    const v=this.view(), N=this.g.nodes, P=new Map(); for(const n of N) P.set(n.id,project(n,v));
    const hid=n=>this.hidden.has(n.group), selN=this.sel?new Set([this.sel,...neighbors(this.g,this.sel)]):null;
    const zs=[...P.values()].map(p=>p.z), zmin=Math.min(...zs), zmax=Math.max(...zs), depth=z=>zmax>zmin?(z-zmin)/(zmax-zmin):1;
    c.lineWidth=1;
    for(const l of this.g.links){ const A=this.byId.get(l.a), B=this.byId.get(l.b); if(!A||!B||hid(A)||hid(B)) continue; const p=P.get(l.a), q=P.get(l.b), hl=selN&&(l.a===this.sel||l.b===this.sel);
      c.globalAlpha=hl?.9:(selN?.08:(.12+.35*depth((p.z+q.z)/2))*(l.kind==='related'?.7:1)); c.strokeStyle=hl?'#ffffff':l.kind==='related'?'#ffd25a':(GROUPS[B.group]?.c||'#789');
      if(l.kind==='related') c.setLineDash([3,4]); c.beginPath(); c.moveTo(p.x,p.y); c.lineTo(q.x,q.y); c.stroke(); c.setLineDash([]); }
    const order=N.filter(n=>!hid(n)).sort((a,b)=>P.get(a.id).z-P.get(b.id).z);
    for(const n of order){ const p=P.get(n.id), d=depth(p.z), rad=this.size(n,p.s), col=GROUPS[n.group]?.c||'#9fb4c8', on=!selN||selN.has(n.id);
      c.globalAlpha=on?.35+.65*d:.15; c.fillStyle=col; c.beginPath(); c.arc(p.x,p.y,rad,0,6.283); c.fill();
      if(n.id===this.sel){ c.globalAlpha=1; c.strokeStyle='#fff'; c.lineWidth=2; c.beginPath(); c.arc(p.x,p.y,rad+4,0,6.283); c.stroke(); c.lineWidth=1; }
      const label=n.id===this.sel||(!this.sel&&(n.kind==='core'||n.kind==='hub'||(n.kind==='place'&&d>.6)))||(this.sel&&n.kind==='hub'&&selN.has(n.id));
      if(label){ c.globalAlpha=on?.55+.45*d:.25; c.fillStyle='#e6f4fb'; c.font=`${n.kind==='hub'||n.kind==='core'?600:400} ${Math.round(Math.max(10,Math.min(14,10+p.s*3)))}px system-ui,sans-serif`; c.textAlign='center'; c.fillText(n.label,p.x,p.y-rad-5); } }
    c.globalAlpha=1;
  }
  stop(){ this.alive=false; if(this.raf){ (this.win?.cancelAnimationFrame||clearTimeout)(this.raf); this.raf=0; } this.win?.document?.removeEventListener?.('visibilitychange',this._vis); }
}

// ---------- Memory tab section ----------
export async function gather(F){
  const out={memories:[],objects:[],world:{},jokes:[]};
  try{ out.memories=await F.memory.all(); }catch(e){ console.warn('[memmap] memories',e); }
  try{ out.objects=F.store?await F.store.all('objects'):[]; }catch(e){ console.warn('[memmap] objects',e); }
  try{ out.world=F.vision?.world||{}; }catch{}
  try{ out.jokes=F.profile?.jokes||[]; }catch{}
  return out;
}
export function installMemoryMap(F,{data=gather}={}){
  const ext=F.ext; if(!ext?.R) return null; const {R,h}=ext, S={hidden:[],full:false}; let live=null;
  const section=async()=>{
    live?.stop(); live=null;
    const g=buildGraph(await data(F)), n=g.counts, empty=!n.memories&&!n.objects&&!n.seen&&!n.jokes;
    const head=h('div',{class:'mm-head'},h('h4',{},'🌌 Memory map'),h('span',{class:'dim'},`${n.memories} memories · ${n.objects} things · ${n.places} places · ${n.seen} sightings · ${n.jokes} jokes`));
    if(empty) return [h('section',{class:'mm'},head,h('p',{class:'dim'},'Nothing to map yet. Tell LOOI about yourself, teach it an object, or turn the camera on, and your memories will appear here as a 3D map.'))];
    const cv=h('canvas',{class:'mm-cv','aria-label':'3D map of what LOOI remembers. Drag to rotate, pinch or scroll to zoom, tap a dot for details.',role:'img'});
    const card=h('div',{class:'mm-card',role:'status','aria-live':'polite'},h('span',{class:'dim'},'Tap a dot to see the memory. Drag to rotate, pinch or scroll to zoom.'));
    const show=node=>{ if(!node){ card.replaceChildren(h('span',{class:'dim'},'Tap a dot to see the memory.')); return; }
      const rel=neighbors(g,node.id).map(id=>g.nodes.find(x=>x.id===id)).filter(x=>x&&x.kind!=='hub'&&x.kind!=='core').slice(0,6);
      card.replaceChildren(h('b',{},node.kind==='hub'?node.label:(node.text||node.label)),node.meta?h('div',{class:'dim'},node.meta):null,
        rel.length?h('div',{class:'mm-rel'},h('span',{class:'dim'},'Connected: '),...rel.map(x=>h('button',{class:'chip',onclick:()=>live?.select(x)},x.label))):null); };
    const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const wrap=h('div',{class:'mm-wrap'+(S.full?' mm-full':'')},cv);
    const fullBtn=h('button',{class:'sm mm-fs','aria-label':'Full screen map',onclick:()=>{ S.full=!S.full; wrap.classList.toggle('mm-full',S.full); fullBtn.textContent=S.full?'✕ Close':'⤢ Full screen'; live?.kick(); }},S.full?'✕ Close':'⤢ Full screen');
    wrap.append(fullBtn);
    const legend=h('div',{class:'chips mm-legend'},Object.entries(GROUPS).filter(([k])=>k!=='core'&&g.nodes.some(x=>x.group===k&&x.kind!=='hub')).map(([k,v])=>{
      const b=h('button',{class:'chip'+(S.hidden.includes(k)?'':' on'),style:`--mm:${v.c}`,'aria-pressed':String(!S.hidden.includes(k))},v.label);
      b.onclick=()=>{ S.hidden=S.hidden.includes(k)?S.hidden.filter(x=>x!==k):[...S.hidden,k]; b.classList.toggle('on',!S.hidden.includes(k)); b.setAttribute('aria-pressed',String(!S.hidden.includes(k))); live?.setHidden(S.hidden); }; return b; }));
    const tools=h('div',{class:'add'},h('button',{class:'sm',onclick:()=>live?.recenter()},'⟲ Re-center'));
    queueMicrotask(()=>{ live=new MemMap(cv,g,{onSelect:show,reduced}); live.setHidden(S.hidden); });
    return [h('section',{class:'mm'},head,wrap,legend,card,tools)];
  };
  const orig=R.memory; if(orig?.__mm) return null;
  R.memory=async(...a)=>{ let top=[]; try{ top=await section(); }catch(e){ console.warn('[memmap]',e); } const base=orig?await orig(...a):[]; return [].concat(top,base); };
  R.memory.__mm=true;
  return {section,get live(){ return live; },stop(){ live?.stop(); R.memory=orig; }};
}
