import test from 'node:test'; import assert from 'node:assert/strict';
import {rig5} from './rig5.js'; import {mockFetch as groqScript,reply,call} from './helpers.js';
const realFetch=globalThis.fetch; // Groq is scripted; everything else (the mock Home Assistant on localhost) uses the real network stack
function mockFetch(script){ const calls=groqScript(script), g=globalThis.fetch; globalThis.fetch=(u,i)=>String(u).includes('api.groq.com')?g(u,i):realFetch(u,i); return calls; }
 import {startMockHA,TOKEN} from './mockha.js';
import {Brain,CLAIM} from '../js/brain/ai.js'; import {Memory} from '../js/memory/memory.js'; import {Convo} from '../js/memory/convo.js'; import {wireBrain} from '../js/plugins/router.js'; import {hooks} from '../js/brain/prompt.js'; import {createHomeAssistant} from '../js/plugins/homeassistant.js'; import {createGoogle} from '../js/plugins/google.js';
async function brainRig({wire=true,ha=false}={}){
  const r=await rig5(); const obj=p=>({type:'object',properties:p});
  r.tools.register({name:'remember',description:'save a fact',parameters:obj({text:{type:'string'}}),run:async()=>({ok:true})}); r.tools.register({name:'recall',description:'search memory',parameters:obj({query:{type:'string'}}),run:async()=>({ok:true,items:[]})});
  r.router.define('core',{tools:['remember','recall','request_tools'],base:true});   // (v4's register.js is not part of this scaffold; these stand in for its always-on tools)
  let mock=null; if(ha){ mock=await startMockHA(); r.pm.register(createHomeAssistant()); r.pm.secrets.set('homeassistant.token',TOKEN); await r.pm.setConfig('homeassistant',{url:mock.url}); await r.pm.connect('homeassistant'); } else r.pm.register(createHomeAssistant()), r.pm.register(createGoogle());
  const brain=new Brain({tools:r.tools,memory:new Memory(r.store),convo:new Convo(r.store),mood:null,key:()=>'k',model:()=>''}); if(wire) wireBrain(brain,r.tools,r.router); return {...r,brain,mock};
}
const toolNames=body=>(body.tools||[]).map(t=>t.function.name).sort();
test('v4 compatibility: with no router wired, every request still carries every tool (nothing changes until boot wires the router)',async()=>{
  const r=await brainRig({wire:false}); const calls=mockFetch([reply('[happy] hi')]); await r.brain.ask('hello',{}); assert.equal(calls[0].body.tools.length,r.tools.names().length);
});
test('routed: idle chat sends only the tiny core; a lights request sends lights tools and not email tools; token cost is measured',async()=>{
  const r=await brainRig(); let calls=mockFetch([reply('[happy] hi')]); await r.brain.ask('hello there',{}); assert.deepEqual(toolNames(calls[0].body),['recall','remember','request_tools']); const idle=JSON.stringify(calls[0].body.tools).length;
  calls=mockFetch([reply('[happy] ok')]); await r.brain.ask('turn on the bedroom lights',{}); const n=toolNames(calls[0].body); assert.ok(n.includes('lights_control')&&n.includes('lights_status')&&!n.some(x=>x.startsWith('email_'))); const all=JSON.stringify(r.tools.specs()).length;
  assert.ok(idle<1200,'idle schema chars '+idle); assert.ok(JSON.stringify(calls[0].body.tools).length<all*0.6,'lights request carries far less than everything'); console.log(`    schema chars: idle ${idle}, lights request ${JSON.stringify(calls[0].body.tools).length}, all v5 tools ${all}`);
});
test('discovery: the model asks request_tools, the group appears in the NEXT round of the same turn, and the real action then runs',async()=>{
  const r=await brainRig({ha:true}); const calls=mockFetch([reply(null,[call('request_tools',{groups:['homeassistant']},'c1')]),reply(null,[call('lights_control',{target:'desk',action:'off'},'c2')]),reply('[happy] There we go!')]);
  const out=await r.brain.ask('do the thing',{}); assert.equal(out,'[happy] There we go!'); assert.ok(!toolNames(calls[0].body).includes('lights_control')); assert.ok(toolNames(calls[1].body).includes('lights_control'),'round 2 has the tools'); assert.equal(calls.length,3);
  assert.equal(r.mock.S.get('light.desk').state,'off'); assert.ok(r.brain.hist.every(h=>h.role!=='tool'),'tool plumbing never enters stored history'); await r.mock.stop();
});
test('honesty: request_tools is not an "action"; a claim after only discovery is challenged once; a failed light is reported as failure even if the model says nothing',async()=>{
  const r=await brainRig({ha:true}); let calls=mockFetch([reply(null,[call('request_tools',{groups:['homeassistant']})]),reply("[happy] I've turned on the lights!"),reply("[sad] Actually I haven't yet. Want me to do it?")]);
  const out=await r.brain.ask('do the thing',{}); assert.match(out,/Actually I haven't/); assert.equal(calls.length,3); assert.match(calls[2].body.messages.at(-1).content,/^\[system check\]/);
  calls=mockFetch([reply(null,[call('lights_control',{target:'stuck light',action:'on'})]),reply('')]); assert.match(await r.brain.ask('turn on the stuck light',{}),/didn't work/);
  const tool=JSON.parse(calls[1].body.messages.at(-1).content); assert.equal(tool.ok,false); assert.match(tool.error,/did not reach the requested state/); await r.mock.stop();
});
test('CLAIM guard covers the new verbs without flagging offers or questions',()=>{
  for(const s of ["I've turned on the lights","I turned…"].slice(0,1).concat(["I've switched it off","I've dimmed them","I've sent it","I have archived those","I've drafted a reply","I've marked them read","I've trashed it","I've changed the colour","I've activated the scene"])) assert.ok(CLAIM.test(s),s);
  for(const s of ['I can turn on the lights if you want','Want me to send it?','Should I archive these?','Sounds good!','The lights are on a switch']) assert.ok(!CLAIM.test(s),s);
});
test('system prompt gets the router line through the v5 hook; hook is empty (v4 prompt unchanged) until set',async()=>{
  const r=await brainRig(); let calls=mockFetch([reply('[happy] a')]); await r.brain.ask('hi',{}); const base=calls[0].body.messages[0].content; assert.ok(!/Tool groups/.test(base));
  hooks.extra=()=>'\n'+r.router.promptLine(); calls=mockFetch([reply('[happy] b')]); await r.brain.ask('hi again',{}); assert.match(calls[0].body.messages[0].content,/Tool groups .*request_tools.*homeassistant \(/); hooks.extra=()=>'';
});
