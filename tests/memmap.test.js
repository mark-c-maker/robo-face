import test from 'node:test'; import assert from 'node:assert/strict';
import {buildGraph,initLayout,stepLayout,project,radius,neighbors,MAX_SEEN,installMemoryMap} from '../js/ui/memmap.js';
const DATA={
  memories:[{id:1,text:'Name is Mark',cat:'profile',source:'user',ts:1e12},{id:2,text:'Likes lo-fi music while building robots',cat:'preference',source:'user',ts:1e12},
    {id:3,text:'Building a LEGO robots dragster',cat:'project',source:'user-manual',ts:1e12},{id:4,text:'maybe likes tea',cat:'weird',source:'inferred',ts:1e12}],
  objects:[{id:7,name:'screwdriver',home:'top drawer of the toolbox',details:'red handle',ts:1e12},{id:8,name:'tape measure',home:'Top drawer of the  toolbox',ts:1e12},{id:9,name:'mug',ts:1e12}],
  world:{person:{n:99},cup:{n:12,last:1e12},cat:{n:3}},
  jokes:[{id:1,text:'the robots are plotting again',quote:'lol the robots are plotting',ts:1e12}],
};
test('graph: hubs per category, memories under their category (unknown → other), objects linked to their (merged) place, no people, jokes',()=>{
  const g=buildGraph(DATA), ids=new Set(g.nodes.map(n=>n.id));
  for(const h of ['hub:profile','hub:preference','hub:project','hub:other','hub:objects','hub:places','hub:seen','hub:jokes']) assert.ok(ids.has(h),h);
  assert.ok(!ids.has('hub:shared'),'empty categories get no hub'); assert.ok(!ids.has('s:person'),'people are never mapped');
  assert.equal(g.nodes.find(n=>n.id==='m4').group,'other'); assert.equal(g.nodes.find(n=>n.id==='m4').meta.includes('a guess'),true);
  const places=g.nodes.filter(n=>n.kind==='place'); assert.equal(places.length,1,'same place with different case/spacing is one node');
  assert.ok(neighbors(g,places[0].id).includes('o7')&&neighbors(g,places[0].id).includes('o8')); assert.ok(!neighbors(g,'o9').some(x=>x.startsWith('p:')),'object without a home has no place');
  assert.deepEqual(g.counts,{memories:4,objects:3,places:1,seen:2,jokes:1});
  for(const l of g.links){ assert.ok(ids.has(l.a)&&ids.has(l.b),'link ends exist '+l.a+'-'+l.b); }
  assert.ok(g.links.some(l=>l.kind==='related'&&[l.a,l.b].sort().join()==='m2,m3'),'memories sharing words ("robots", "building") are linked');
  assert.ok(g.nodes.every(n=>!('words' in n)),'word lists are not kept on nodes');
});
test('graph: related links are capped per node; seen list is capped; empty input is just LOOI',()=>{
  const memories=Array.from({length:30},(_,i)=>({id:i,text:'robot dragster wheels number '+i,cat:'project',source:'user'}));
  const g=buildGraph({memories}); const per=new Map(); for(const l of g.links.filter(l=>l.kind==='related')) for(const x of [l.a,l.b]) per.set(x,(per.get(x)||0)+1);
  assert.ok(Math.max(...per.values())<=6,'bounded fan-out: '+Math.max(...per.values())); assert.ok(g.links.filter(l=>l.kind==='related').length<=30*3);
  const world=Object.fromEntries(Array.from({length:60},(_,i)=>['thing'+i,{n:i+1}])); assert.equal(buildGraph({world}).counts.seen,MAX_SEEN);
  const e=buildGraph({}); assert.equal(e.nodes.length,1); assert.equal(e.links.length,0);
});
test('graph: untrusted text stays plain data (labels shortened, nothing parsed)',()=>{
  const g=buildGraph({memories:[{id:1,text:'<img src=x onerror=alert(1)> my favourite really long memory text that goes on and on',cat:'other',source:'user'}]});
  const n=g.nodes.find(x=>x.id==='m1'); assert.ok(n.label.length<=34&&n.label.endsWith('…')); assert.ok(n.text.startsWith('<img'),'kept verbatim as text');
});
test('layout: deterministic, settles, stays finite and roughly round; projection puts the centre in the middle',()=>{
  const run=()=>{ const g=initLayout(buildGraph(DATA)); let steps=0; while(stepLayout(g)&&steps<2000) steps++; return {g,steps}; };
  const a=run(), b=run(); assert.ok(a.steps<2000,'settles ('+a.steps+' steps)'); assert.deepEqual(a.g.nodes.map(n=>[n.x,n.y,n.z]),b.g.nodes.map(n=>[n.x,n.y,n.z]),'same data → same map');
  for(const n of a.g.nodes) for(const k of ['x','y','z']) assert.ok(Number.isFinite(n[k]),n.id+k);
  assert.deepEqual([a.g.nodes[0].x,a.g.nodes[0].y,a.g.nodes[0].z],[0,0,0],'LOOI stays at the centre'); const r=radius(a.g); assert.ok(r>20&&r<1000,'radius '+r);
  const p=project({x:0,y:0,z:0},{yaw:1,pitch:.3,dist:300,focal:200,cx:150,cy:100}); assert.equal(p.x,150); assert.equal(p.y,100);
  const near=project({x:0,y:0,z:-100},{yaw:0,pitch:0,dist:300,focal:200,cx:0,cy:0}), far=project({x:0,y:0,z:100},{yaw:0,pitch:0,dist:300,focal:200,cx:0,cy:0}); assert.ok(near.s>far.s&&near.z>far.z,'nearer = bigger');
});
test('install: wraps the Memory tab once, puts the map first, keeps the original content; empty state message',async()=>{
  const h=(t,p={},...k)=>({t,p,k:k.flat()}); const R={memory:async()=>['ORIGINAL']};
  const api=installMemoryMap({ext:{R,h}},{data:async()=>({})}); assert.ok(api); assert.equal(installMemoryMap({ext:{R,h}},{data:async()=>({})}),null,'second install is a no-op');
  const out=await R.memory(); assert.equal(out.at(-1),'ORIGINAL'); const txt=JSON.stringify(out[0]); assert.match(txt,/Memory map/); assert.match(txt,/Nothing to map yet/);
  api.stop(); assert.deepEqual(await R.memory(),['ORIGINAL'],'stop() restores the tab');
});
