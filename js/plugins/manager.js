// Plugin manager. A plugin is a named integration with: description, permissions, config fields, connection status, tools (its "actions") and an optional UI panel.
//   {id,name,icon,description,
//    permissions:[{id,label,risk:'read'|'write'|'sensitive',default:boolean}],
//    fields:[{key,label,type,secret,placeholder,help}],
//    groups:[{id,desc,hint:RegExp}]   (default: one group = plugin id)
//    tools:[{name,description,parameters,perm?,group?,confirm?(args,ctx),activity?(args),run(args,ctx)}],
//    status?(ctx)->{state:'connected'|'disconnected'|'needs-signin'|'error',detail}, connect?(ctx)->{ok,detail|error}, disconnect?(ctx), init?(ctx), api?, panel?(ctx,ui)}
// The manager wraps every tool: plugin enabled? permission granted? connected? Then it runs the tool and publishes activity events (the face screen chip, the Log).
import {bus} from '../core/bus.js';
export const TAP='🔒 '; // a confirmation question starting with this can only be approved by tapping, never by voice (see v5/boot.js)
export function makeSecrets(prefix='looi5.'){
  const ls=(()=>{ try{ return globalThis.localStorage||null; }catch{ return null; } })(), mem=new Map();
  return {get:k=>ls?ls.getItem(prefix+k):(mem.get(k)??null),set:(k,v)=>ls?ls.setItem(prefix+k,v):mem.set(k,v),del:k=>ls?ls.removeItem(prefix+k):mem.delete(k),has:k=>(ls?ls.getItem(prefix+k):mem.get(k))!=null};
}
export class Plugins{
  constructor({tools,router,store,secrets=makeSecrets(),now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
    Object.assign(this,{tools,router,store,secrets,now,sleep}); this.p=new Map(); this.cfg={}; this.acts=[]; this.last=new Map();
  }
  async load(){ this.cfg=(await this.store.get('plugins',{}))||{}; }
  async save(){ await this.store.set('plugins',this.cfg); }
  register(pl){
    if(!pl.id||!pl.name||!Array.isArray(pl.tools)) throw new Error('bad plugin');
    if(this.p.has(pl.id)) throw new Error('duplicate plugin '+pl.id);
    this.p.set(pl.id,pl);
    const c=this.cfg[pl.id]??={enabled:!!pl.enabledByDefault,perms:{},config:{}};
    for(const perm of pl.permissions||[]) if(c.perms[perm.id]===undefined) c.perms[perm.id]=!!perm.default;
    const groups=pl.groups||[{id:pl.id,desc:pl.description,hint:pl.hint}];
    for(const g of groups) this.router.define(g.id,{tools:pl.tools.filter(t=>(t.group||groups[0].id)===g.id).map(t=>t.name),re:g.hint||null,desc:g.desc||pl.description});
    for(const t of pl.tools) this._wrap(pl,t);
    pl.init?.(this.ctx(pl)); return this;
  }
  get(id){ return this.p.get(id); }
  list(){ return [...this.p.values()]; }
  conf(id){ return this.cfg[id]; }
  ctx(pl){
    const self=this, id=pl.id;
    return {id,manager:self,now:self.now,sleep:self.sleep,
      get cfg(){ return self.cfg[id].config; }, get perms(){ return self.cfg[id].perms; }, granted:p=>!!self.cfg[id].perms[p],
      async setCfg(patch){ Object.assign(self.cfg[id].config,patch); await self.save(); },
      secret:{get:k=>self.secrets.get(id+'.'+k),set:(k,v)=>self.secrets.set(id+'.'+k,v),del:k=>self.secrets.del(id+'.'+k),has:k=>self.secrets.has(id+'.'+k)},
      other:oid=>self.p.get(oid)?.api};
  }
  // ---- state ----
  status(id){
    const pl=this.p.get(id), c=this.cfg[id]; if(!pl) return {state:'disconnected',detail:'unknown plugin'};
    if(!c.enabled) return {state:'disconnected',detail:'off'};
    if(!pl.status) return {state:'connected',detail:''};
    try{ return pl.status(this.ctx(pl)); }catch(e){ return {state:'error',detail:String(e.message||e)}; }
  }
  dot(){
    const sts=this.list().filter(p=>this.cfg[p.id].enabled&&p.status).map(p=>({p,s:this.status(p.id)}));
    const bad=sts.filter(x=>x.s.state==='error'||x.s.state==='needs-signin'), ok=sts.filter(x=>x.s.state==='connected');
    if(bad.length) return {state:'err',title:`${bad[0].p.name}: ${bad[0].s.detail||bad[0].s.state}`};
    return ok.length?{state:'on',title:'Connected: '+ok.map(x=>x.p.name).join(', ')}:{state:'off',title:'No external services connected yet'};
  }
  // the card's On/Off switch: OFF pauses the service (LOOI can't use it) but keeps its settings and sign-in; ON for a service that needs a sign-in goes through connect()
  async setEnabled(id,v){ if(!this.cfg[id]) return {ok:false,error:'unknown plugin'}; this.cfg[id].enabled=!!v; await this.save(); this.note({id,tool:'switch',text:`${this.p.get(id)?.name||id}: turned ${v?'on':'off'}`,phase:'end',ok:true}); bus.emit('plugin:changed',{id}); return {ok:true}; }
  async setPerm(id,perm,v){ this.cfg[id].perms[perm]=!!v; await this.save(); bus.emit('plugin:changed',{id}); }
  async setConfig(id,patch){ Object.assign(this.cfg[id].config,patch); await this.save(); bus.emit('plugin:changed',{id}); }
  async connect(id){
    const pl=this.p.get(id); if(!pl) return {ok:false,error:'unknown plugin'};
    let r={ok:true}; try{ if(pl.connect) r=await pl.connect(this.ctx(pl)); }catch(e){ r={ok:false,error:String(e.message||e)}; }
    if(r.ok){ this.cfg[id].enabled=true; this.cfg[id].connectedAt=this.now(); } this.last.set(id,r); await this.save();
    this.note({id,tool:'connect',text:`${pl.name}: ${r.ok?'connected':'connect failed'}`,phase:'end',ok:r.ok}); bus.emit('plugin:changed',{id}); return r;
  }
  // Disconnect = stop using it AND wipe every secret this plugin stored on this device. (Revoking at the provider is a separate step, see docs/SETUP.md.)
  async disconnect(id){
    const pl=this.p.get(id); if(!pl) return {ok:false,error:'unknown plugin'};
    try{ await pl.disconnect?.(this.ctx(pl)); }catch(e){ console.warn('[plugins] disconnect',id,e); }
    for(const f of pl.fields||[]) if(f.secret) this.secrets.del(id+'.'+f.key);
    this.cfg[id].enabled=false; delete this.cfg[id].connectedAt; this.last.delete(id); await this.save();
    this.note({id,tool:'disconnect',text:`${pl.name}: disconnected, local credentials erased`,phase:'end',ok:true}); bus.emit('plugin:changed',{id}); return {ok:true};
  }
  // ---- activity ----
  note(e){ e={ts:this.now(),...e}; this.acts.push(e); while(this.acts.length>40) this.acts.shift(); bus.emit('plugin:activity',e); return e; }
  precheck(pl,tool){
    const c=this.cfg[pl.id];
    if(!c.enabled) return {ok:false,needs:'enable',error:`${pl.name} is turned off. It can be set up in the menu under Services.`};
    const perm=tool.perm&&(pl.permissions||[]).find(p=>p.id===tool.perm);
    if(tool.perm&&!c.perms[tool.perm]) return {ok:false,needs:'permission',error:`LOOI doesn't have permission to "${perm?.label||tool.perm}". It can be turned on in the menu under Services.`};
    if(pl.status){ const s=this.status(pl.id); if(s.state!=='connected') return {ok:false,needs:s.state==='needs-signin'?'signin':'connect',error:`${pl.name} isn't connected${s.detail?' ('+s.detail+')':''}. Connect it in the menu under Services.`}; }
    return null;
  }
  _wrap(pl,t){
    const self=this, def={name:t.name,description:t.description,parameters:t.parameters,
      run:async(args,c)=>{
        const bad=self.precheck(pl,t); if(bad){ self.note({id:pl.id,tool:t.name,text:`${pl.name}: blocked (${bad.needs})`,phase:'end',ok:false}); bus.emit('plugin:blocked',{id:pl.id,tool:t.name,needs:bad.needs}); return bad; }
        const text=(t.activity?.(args)||t.name.replace(/_/g,' ')); self.note({id:pl.id,tool:t.name,text,phase:'start'});
        let r; try{ r=await t.run(args,self.ctx(pl),c); }catch(e){ r={ok:false,error:String(e?.message||e)}; }
        r=r&&typeof r==='object'?r:{ok:true}; const ok=r.ok!==false;
        self.note({id:pl.id,tool:t.name,text:(ok?'✓ ':'✗ ')+(r.summary||(ok?text:r.error||'failed')),phase:'end',ok});
        bus.emit('plugin:done',{plugin:pl.id,tool:t.name,args,result:r}); self.router.noteUse(t.name); return r;
      }};
    if(t.confirm) def.confirm=async a=>{ if(self.precheck(pl,t)) return false; return t.confirm(a,self.ctx(pl)); };
    this.tools.register(def);
  }
}
