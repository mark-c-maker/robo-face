// Append-only record of everything LOOI actually did (or was refused/failed). Powers the Log panel.
import {bus} from './bus.js';
const brief=(v,n=300)=>{ let s; try{ s=typeof v==='string'?v:JSON.stringify(v); }catch{ s=String(v); } s=s??''; return s.length>n?s.slice(0,n)+'…':s; };
export class ActionLog{
  constructor(store){ this.s=store; this.n=0; }
  // status: ok | error | denied | info
  async add({tool,args,status='ok',result,source='ai'}){
    const e={ts:Date.now(),tool,args:brief(args),status,result:brief(result),source};
    try{ e.id=await this.s.add('actions',e); if(++this.n%50===0) await this.s.trim('actions',1000); }catch(err){ console.warn('[actionlog]',err); }
    bus.emit('action:log',e); return e;
  }
  async recent(n=100){ return (await this.s.all('actions')).sort((a,b)=>b.id-a.id).slice(0,n); }
  async clear(){ await this.s.clear('actions'); }
}
