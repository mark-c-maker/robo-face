// Local database on IndexedDB, with an in-memory fallback (private mode / blocked storage).
// Collections hold records with an auto id; "kv" holds loose settings. Swap this file for a remote DB later; callers only use these methods.
const DB='looi', VER=1;
const COLLECTIONS=['memory','todos','reminders','notes','files','convo','actions'];
export class Store{
  constructor(){ this.db=null; this.mem=null; this.persistent=false; }
  async open(name=DB){
    if(typeof indexedDB==='undefined') return this.fallback();
    try{
      this.db=await new Promise((res,rej)=>{
        const r=indexedDB.open(name,VER);
        r.onupgradeneeded=()=>{ const d=r.result;
          if(!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
          for(const c of COLLECTIONS) if(!d.objectStoreNames.contains(c)) d.createObjectStore(c,{keyPath:'id',autoIncrement:true}); };
        r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); r.onblocked=()=>rej(new Error('IndexedDB blocked'));
      });
      this.persistent=true;
    }catch(e){ console.warn('[store] IndexedDB unavailable, using memory only:',e); return this.fallback(); }
    return this;
  }
  fallback(){ this.db=null; this.persistent=false; this.mem={kv:new Map(),seq:{}}; for(const c of COLLECTIONS){ this.mem[c]=new Map(); this.mem.seq[c]=0; } return this; }
  tx(store,mode,fn){
    return new Promise((res,rej)=>{
      const t=this.db.transaction(store,mode); let out;
      const r=fn(t.objectStore(store)); if(r) r.onsuccess=()=>{ out=r.result; };
      t.oncomplete=()=>res(out); t.onerror=()=>rej(t.error); t.onabort=()=>rej(t.error||new Error('tx aborted'));
    });
  }
  // --- key/value ---
  async get(key,dflt=null){ const v=this.db?await this.tx('kv','readonly',s=>s.get(key)):this.mem.kv.get(key); return v===undefined?dflt:v; }
  async set(key,val){ if(this.db) await this.tx('kv','readwrite',s=>s.put(val,key)); else this.mem.kv.set(key,structuredClone(val)); return val; }
  async del(key){ if(this.db) await this.tx('kv','readwrite',s=>s.delete(key)); else this.mem.kv.delete(key); }
  // --- collections ---
  async all(c){ return this.db?this.tx(c,'readonly',s=>s.getAll()):[...this.mem[c].values()].map(v=>structuredClone(v)); }
  async getOne(c,id){ const v=this.db?await this.tx(c,'readonly',s=>s.get(id)):this.mem[c].get(id); return v?structuredClone(v):null; }
  async add(c,obj){
    const o={...obj}; delete o.id;
    if(this.db) return this.tx(c,'readwrite',s=>s.add(o));
    const id=++this.mem.seq[c]; this.mem[c].set(id,{...structuredClone(o),id}); return id;
  }
  async put(c,obj){ if(obj.id==null) throw new Error('put needs id'); if(this.db) await this.tx(c,'readwrite',s=>s.put(obj)); else this.mem[c].set(obj.id,structuredClone(obj)); return obj.id; }
  async remove(c,id){ if(this.db) await this.tx(c,'readwrite',s=>s.delete(id)); else this.mem[c].delete(id); }
  async clear(c){ if(this.db) await this.tx(c,'readwrite',s=>s.clear()); else this.mem[c].clear(); }
  async count(c){ return this.db?this.tx(c,'readonly',s=>s.count()):this.mem[c].size; }
  // keep only the newest `max` records (ids grow monotonically)
  async trim(c,max){ const a=await this.all(c); if(a.length<=max) return 0; const drop=a.sort((x,y)=>x.id-y.id).slice(0,a.length-max); for(const r of drop) await this.remove(c,r.id); return drop.length; }
}
export const store=new Store();
