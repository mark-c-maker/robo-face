import test from 'node:test'; import assert from 'node:assert/strict';
import {freshStore} from './helpers.js'; import {Tools,validate} from '../js/brain/tools.js'; import {ActionLog} from '../js/core/actionlog.js';
const schema={type:'object',properties:{n:{type:'integer'},s:{type:'string'},e:{type:'string',enum:['a','b']},arr:{type:'array',items:{type:'string'}}},required:['s']};
test('validate: required, types, enum, arrays',()=>{
  assert.equal(validate(schema,{s:'x'}),null);
  assert.match(validate(schema,{}),/missing required "s"/); assert.match(validate(schema,{s:1}),/must be a string/); assert.match(validate(schema,{s:'x',n:1.5}),/integer/);
  assert.match(validate(schema,{s:'x',e:'z'}),/one of a, b/); assert.match(validate(schema,{s:'x',arr:[1]}),/string/); assert.match(validate(schema,null),/object/);
});
async function setup(){ const s=await freshStore(), log=new ActionLog(s), t=new Tools(log); let ran=0;
  t.register({name:'safe',description:'d',parameters:schema,run:async a=>{ ran++; return {echo:a.s}; }});
  t.register({name:'risky',description:'d',parameters:schema,confirm:a=>`do ${a.s}?`,run:async()=>{ ran++; return {done:true}; }});
  t.register({name:'boom',description:'d',run:async()=>{ throw new Error('kaput'); }});
  t.register({name:'softfail',description:'d',run:async()=>({ok:false,error:'nope'})});
  return {t,log,ran:()=>ran}; }
test('tools: runs, logs, and reports unknown/bad/invalid/throwing tools without crashing',async()=>{
  const {t,log,ran}=await setup();
  assert.deepEqual(await t.run('safe','{"s":"hi"}'),{ok:true,echo:'hi'}); assert.equal(ran(),1);
  assert.equal((await t.run('nope','{}')).ok,false); assert.match((await t.run('safe','{bad json')).error,/valid JSON/); assert.match((await t.run('safe','{}')).error,/missing required/);
  assert.match((await t.run('boom','{}')).error,/kaput/); assert.equal((await t.run('softfail','{}')).error,'nope'); assert.equal((await t.run('safe','')).ok,false);
  const rec=await log.recent(); assert.ok(rec.length>=7); assert.ok(rec.some(r=>r.status==='ok')&&rec.some(r=>r.status==='error'));
});
test('tools: risky actions need approval; denial/timeout/exception means NOT executed',async()=>{
  const {t,log,ran}=await setup();
  t.confirmFn=async()=>false; const d=await t.run('risky','{"s":"x"}'); assert.equal(d.ok,false); assert.equal(d.denied,true); assert.equal(ran(),0);
  t.confirmFn=async()=>{ throw new Error('ui died'); }; assert.equal((await t.run('risky','{"s":"x"}')).denied,true); assert.equal(ran(),0);
  let asked=null; t.confirmFn=async q=>{ asked=q; return true; }; const ok=await t.run('risky','{"s":"x"}'); assert.equal(ok.ok,true); assert.equal(asked,'do x?'); assert.equal(ran(),1);
  assert.ok((await log.recent()).some(r=>r.status==='denied'));
});
test('tools: duplicate registration is rejected; specs are OpenAI-shaped',async()=>{
  const {t}=await setup(); assert.throws(()=>t.register({name:'safe',run:async()=>({})}));
  const sp=t.specs(); assert.equal(sp[0].type,'function'); assert.ok(sp[0].function.name&&sp[0].function.parameters);
});
