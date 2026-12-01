// Tool router: instead of sending every tool schema to Groq on every request (v4 sent all 23, about 2.5k tokens), send only the groups the message
// needs, plus a tiny always-on core. If the router guesses wrong the model can call request_tools(groups) and the extra tools appear in the next round of the same turn.
export class Router{
  constructor(){ this.g=new Map(); this.base=new Set(); this.sticky=new Map(); this.turn=0; this.lastText=null; }
  // def: {tools:[names], re:RegExp|null (matched against the lower-cased user message), desc, base:boolean (always sent)}
  define(id,{tools=[],re=null,desc='',base=false}={}){
    this.g.set(id,{id,tools:[...tools],re,desc}); if(base) tools.forEach(t=>this.base.add(t)); return this;
  }
  groupOf(tool){ for(const g of this.g.values()) if(g.tools.includes(tool)) return g.id; return null; }
  // -> {names:Set, groups:[ids]}. prev = LOOI's last reply (so a short "yes, do it" keeps the right group). active = names enabled via request_tools this turn.
  select(text,{prev='',active=null}={}){
    if(text!==this.lastText){ this.turn++; this.lastText=text; }
    const t=String(text||'').toLowerCase(), p=String(prev||'').toLowerCase(), short=t.split(/\s+/).length<=6;
    const names=new Set(this.base), groups=[];
    for(const g of this.g.values()){
      if(!g.re) continue;
      const sticky=(this.sticky.get(g.id)??-99)>=this.turn-3;
      if(g.re.test(t)||(short&&p&&g.re.test(p))||sticky){ groups.push(g.id); g.tools.forEach(n=>names.add(n)); }
    }
    if(active) for(const n of active) names.add(n);
    return {names,groups};
  }
  noteUse(tool){ const g=this.groupOf(tool); if(g) this.sticky.set(g,this.turn); }
  catalog(){ return [...this.g.values()].filter(g=>g.re&&g.tools.length).map(g=>({id:g.id,desc:g.desc,tools:g.tools})); }
  // one short line for the system prompt
  promptLine(){ const c=this.catalog(); return c.length?`Tool groups (the common ones load automatically; if you need another, call request_tools with its id): ${c.map(g=>`${g.id} (${g.desc})`).join('; ')}.`:''; }
  // the discovery tool. Result is flagged meta so it doesn't count as "an action succeeded" in the honesty guard.
  requestTool(){
    const ids=()=>this.catalog().map(g=>g.id);
    return {name:'request_tools',description:'Enable extra tool groups you need for this request. Call with the group ids listed in your instructions. Does nothing by itself.',
      parameters:{type:'object',properties:{groups:{type:'array',items:{type:'string'},description:'group ids to enable'}},required:['groups']},
      run:async a=>{
        const ok=[],bad=[]; for(const id of a.groups){ const g=this.g.get(id); if(g&&g.re) ok.push(g); else bad.push(id); }
        if(!ok.length) return {ok:false,error:`unknown group(s): ${bad.join(', ')||'none given'}. Available: ${ids().join(', ')}`};
        ok.forEach(g=>this.sticky.set(g.id,this.turn));
        return {ok:true,meta:true,enabled:ok.map(g=>g.id),tools:ok.flatMap(g=>g.tools),unknown:bad};
      }};
  }
}
// Hook a Brain up to a Router (used by v5/boot.js and by the tests). Without this call the Brain behaves exactly like v4 (all tools, every request).
// Routing must never make a v4 tool uncallable: Groq rejects a call to a tool missing from request.tools (400 tool_use_failed), and Brain would then
// drop ALL tools for the turn (degraded). So when a ROUTED request fails that way, retry once with the full list (v4 behaviour) and keep the turn widened.
const isToolFail=e=>e instanceof Error&&(e.constructor?.name==='ToolFail'||/tool calling failed/.test(e.message||''));
export function wireBrain(brain,tools,router){
  let turnActive=null;
  brain._specs=(text,active)=>{ turnActive=active; const prev=[...brain.hist].reverse().find(m=>m.role==='assistant')?.content||''; return tools.specs(router.select(text,{prev,active}).names); };
  brain.onToolResult=(name,r,active)=>{ if(name==='request_tools'&&r?.ok&&Array.isArray(r.tools)) r.tools.forEach(t=>active.add(t)); };
  const chat0=brain._chat;
  brain._chat=async(messages,opts={})=>{
    try{ return await chat0.call(brain,messages,opts); }
    catch(e){
      const full=tools.specs();
      if(!isToolFail(e)||!opts.tools?.length||opts.tools.length>=full.length) throw e;   // not a routed request (or not a tool failure): unchanged
      console.warn('[router] tool call rejected with the routed list; retrying with every tool');
      if(turnActive) full.forEach(s=>turnActive.add(s.function.name));                    // later rounds of this turn keep the full list
      return chat0.call(brain,messages,{...opts,tools:full});
    }
  };
  return brain;
}
