// Tool registry: every real action LOOI can take goes through here.
// Handles JSON-schema-lite validation, the confirmation gate for risky actions, and the action log.
export function validate(schema,args,path='args'){
  if(!schema||schema.type!=='object') return null;
  if(args===null||typeof args!=='object'||Array.isArray(args)) return `${path} must be an object`;
  for(const k of schema.required||[]) if(args[k]===undefined||args[k]===null||args[k]==='') return `missing required "${k}"`;
  for(const [k,v] of Object.entries(args)){
    const sp=schema.properties?.[k]; if(!sp) continue; const e=checkType(sp,v,`${path}.${k}`); if(e) return e;
  }
  return null;
}
function checkType(sp,v,p){
  if(v===undefined||v===null) return null;
  const t=sp.type;
  if(t==='string'&&typeof v!=='string') return `${p} must be a string`;
  if(t==='number'&&(typeof v!=='number'||!Number.isFinite(v))) return `${p} must be a number`;
  if(t==='integer'&&!Number.isInteger(v)) return `${p} must be an integer`;
  if(t==='boolean'&&typeof v!=='boolean') return `${p} must be a boolean`;
  if(t==='array'){ if(!Array.isArray(v)) return `${p} must be an array`; if(sp.items) for(let i=0;i<v.length;i++){ const e=checkType(sp.items,v[i],`${p}[${i}]`); if(e) return e; } }
  if(t==='object'&&(typeof v!=='object'||Array.isArray(v))) return `${p} must be an object`;
  if(sp.enum&&!sp.enum.includes(v)) return `${p} must be one of ${sp.enum.join(', ')}`;
  return null;
}
export class Tools{
  constructor(actionlog){ this.t=new Map(); this.log=actionlog; this.confirmFn=async()=>false; this.ctx={userTexts:()=>[]}; }
  // def: {name, description, parameters, confirm?:(args)=>string|false, run:async(args,ctx)=>object}
  register(def){ if(this.t.has(def.name)) throw new Error('duplicate tool '+def.name); if(!def.name||!def.run) throw new Error('bad tool'); this.t.set(def.name,def); return this; }
  has(n){ return this.t.has(n); }
  names(){ return [...this.t.keys()]; }
  specs(only){ return [...this.t.values()].filter(d=>!only||only.has(d.name)).map(d=>({type:'function',function:{name:d.name,description:d.description,parameters:d.parameters||{type:'object',properties:{}}}})); }
  // -> {ok:true,result} | {ok:false,error,denied?}
  async run(name,rawArgs,{source='ai'}={}){
    const d=this.t.get(name);
    const done=async(status,out,args)=>{ await this.log?.add({tool:name,args,status,result:out,source}); return out; };
    if(!d) return done('error',{ok:false,error:`unknown tool "${name}"`},rawArgs);
    let args;
    try{ args=typeof rawArgs==='string'?(rawArgs.trim()?JSON.parse(rawArgs):{}):(rawArgs||{}); }
    catch{ return done('error',{ok:false,error:'arguments were not valid JSON'},rawArgs); }
    const bad=validate(d.parameters,args); if(bad) return done('error',{ok:false,error:bad},args);
    if(d.confirm){
      const q=await d.confirm(args,this.ctx);
      if(q){ let yes=false; try{ yes=await this.confirmFn(q,{tool:name,args}); }catch{ yes=false; }
        if(!yes) return done('denied',{ok:false,denied:true,error:'The user did not approve this action.'},args); }
    }
    try{ const r=await d.run(args,this.ctx); const out=r&&r.ok===false?r:{ok:true,...(r||{})}; return done(out.ok?'ok':'error',out,args); }
    catch(e){ return done('error',{ok:false,error:String(e?.message||e)},args); }
  }
}
