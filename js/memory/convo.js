// Persistent conversation log: feeds "summarize our conversation", search, and re-seeds short-term memory after a reload.
import {bus} from '../core/bus.js';
export const clean=t=>String(t||'').replace(/\[\w+\]/g,'').replace(/\s+/g,' ').trim();
export class Convo{
  constructor(store){ this.s=store; this.n=0; }
  async add(role,text,meta={}){
    const t=clean(text); if(!t) return null;
    const e={ts:Date.now(),role,text:t.slice(0,2000),...meta};
    e.id=await this.s.add('convo',e); if(++this.n%100===0) await this.s.trim('convo',5000); bus.emit('convo:add',e); return e;
  }
  async all(){ return (await this.s.all('convo')).sort((a,b)=>a.id-b.id); }
  // {minutes?, last_n?, query?} -> newest-last list, capped
  async query({minutes,last_n,query,cap=60}={}){
    let a=await this.all();
    if(minutes>0){ const t=Date.now()-minutes*60000; a=a.filter(e=>e.ts>=t); }
    if(query){ const q=String(query).toLowerCase().match(/[a-z0-9']{3,}/g)||[]; if(q.length) a=a.filter(e=>q.some(w=>e.text.toLowerCase().includes(w))); }
    const n=Math.min(cap,last_n>0?last_n:cap); return a.slice(-n);
  }
  // last N user/assistant exchanges as chat messages, for seeding the model's short-term history
  async seed(exchanges=5){
    const a=(await this.all()).filter(e=>e.role==='user'||e.role==='assistant'); const out=[];
    for(const e of a.slice(-exchanges*2)) out.push({role:e.role,content:e.text});
    while(out.length&&out[0].role!=='user') out.shift(); return out;
  }
  async clear(){ await this.s.clear('convo'); }
  async transcript(es){ const e=es||await this.all(); return e.map(x=>`[${new Date(x.ts).toLocaleString()}] ${x.role==='user'?'You':'LOOI'}: ${x.text}`).join('\n'); }
}
