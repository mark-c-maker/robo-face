// Local database on IndexedDB, with an in-memory fallback (private mode / blocked storage).
// Collections hold records with an auto id; "kv" holds loose settings. Swap this file for a remote DB later; callers only use these methods.
// v4's 'looi' database keeps its v4 schema (version 1) so rolling back to a v4 build can still open it.
// v5's extra collections live in a separate database ('looi' + '5'); callers do not see the split.
const DB='looi', VER=1;
const COLLECTIONS=['memory','todos','reminders','notes','files','convo','actions'];
const EXTRA=['objects','alerts'], EXTRA_VER=1, BLOCKED_WAIT=15000;
const ALL=[...COLLECTIONS,...EXTRA];
export class Store{
  constructor(){ this.db=null; this.db5=null; this.mem=null; this.persistent=false; this.blocked=false; this.blockedWait=BLOCKED_WAIT; }
  // ver omitted = open whatever version exists (a v5 beta left 'looi' at version 2; a fixed VER=1 would fail with VersionError); a new database is created at version 1
  idb(name,ver,list){
    return new Promise((res,rej)=>{
      let done=false, timer=null; const fin=f=>v=>{ if(done) return; done=true; clearTimeout(timer); this.blocked=false; f(v); };
      const ok=fin(res), bad=fin(rej);
      const r=ver==null?indexedDB.open(name):indexedDB.open(name,ver); let fresh=false;
      r.onupgradeneeded=e=>{ const d=r.result; fresh=!e.oldVersion;
        if(list===COLLECTIONS&&!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        for(const c of list) if(!d.objectStoreNames.contains(c)) d.createObjectStore(c,{keyPath:'id',autoIncrement:true}); };
      r.onsuccess=()=>{ const d=r.result;
        if(done){ d.close(); return; } // gave up waiting while blocked; do not hold a connection that blocks other tabs
        d.onversionchange=()=>{ d.close(); this.lost(d); }; // let another tab upgrade instead of blocking it forever
        ok({d,fresh}); };
      r.onerror=()=>bad(r.error);
      // blocked is not a failure: the open finishes once the other LOOI tab closes. Only give up after a long wait, since the app awaits open() at boot.
      r.onblocked=()=>{ if(done) return; this.blocked=true; console.warn('[store] waiting for other LOOI tabs to close'); clearTimeout(timer); timer=setTimeout(()=>bad(new Error('IndexedDB blocked by another tab')),this.blockedWait); };
    });
  }
  async open(name=DB){
    if(typeof indexedDB==='undefined') return this.fallback();
    try{ this.db=(await this.idb(name,null,COLLECTIONS)).d; this.persistent=true; }
    catch(e){ console.warn('[store] IndexedDB unavailable, using memory only:',e); return this.fallback(); }
    try{
      const {d,fresh}=await this.idb(name+'5',EXTRA_VER,EXTRA); this.db5=d;
      if(fresh) await this.migrateExtra();
    }catch(e){ console.warn('[store] v5 collections unavailable, keeping them in memory:',e); this.db5=null; this.memInit(EXTRA); }
    return this;
  }
  // a v5 beta kept objects/alerts inside 'looi' (version 2): copy them once into the new database, keeping ids
  async migrateExtra(){
    for(const c of EXTRA){
      if(!this.db.objectStoreNames.contains(c)) continue;
      try{
        const rows=await new Promise((res,rej)=>{ const r=this.db.transaction(c,'readonly').objectStore(c).getAll(); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
        if(rows.length) await this.tx(c,'readwrite',s=>{ for(const o of rows) s.put(o); });
      }catch(e){ console.warn('[store] could not copy old',c,e); }
    }
  }
  // the other connection closed under us (another tab upgraded the database): keep working from memory instead of throwing on every call
  lost(d){
    console.warn('[store] database changed in another tab; reload LOOI to keep saving');
    if(d===this.db){ this.db=null; this.persistent=false; this.memInit(COLLECTIONS,true); }
    if(d===this.db5){ this.db5=null; this.memInit(EXTRA); }
  }
  memInit(list,kv){ if(!this.mem) this.mem={kv:new Map(),seq:{}}; if(kv) this.mem.kv=new Map(); for(const c of list){ this.mem[c]=new Map(); this.mem.seq[c]=0; } }
  dbFor(c){ return EXTRA.includes(c)?this.db5:this.db; }
  fallback(){ try{ this.db5?.close(); }catch{} this.db=null; this.db5=null; this.persistent=false; this.mem={kv:new Map(),seq:{}}; for(const c of ALL){ this.mem[c]=new Map(); this.mem.seq[c]=0; } return this; }
  tx(store,mode,fn){
    return new Promise((res,rej)=>{
      const t=this.dbFor(store).transaction(store,mode); let out;
      const r=fn(t.objectStore(store)); if(r) r.onsuccess=()=>{ out=r.result; };
      t.oncomplete=()=>res(out); t.onerror=()=>rej(t.error); t.onabort=()=>rej(t.error||new Error('tx aborted'));
    });
  }
  // --- key/value ---
  async get(key,dflt=null){ const v=this.db?await this.tx('kv','readonly',s=>s.get(key)):this.mem.kv.get(key); return v===undefined?dflt:v; }
  async set(key,val){ if(this.db) await this.tx('kv','readwrite',s=>s.put(val,key)); else this.mem.kv.set(key,structuredClone(val)); return val; }
  async del(key){ if(this.db) await this.tx('kv','readwrite',s=>s.delete(key)); else this.mem.kv.delete(key); }
  // --- collections ---
  async all(c){ return this.dbFor(c)?this.tx(c,'readonly',s=>s.getAll()):[...this.mem[c].values()].map(v=>structuredClone(v)); }
  async getOne(c,id){ const v=this.dbFor(c)?await this.tx(c,'readonly',s=>s.get(id)):this.mem[c].get(id); return v?structuredClone(v):null; }
  async add(c,obj){
    const o={...obj}; delete o.id;
    if(this.dbFor(c)) return this.tx(c,'readwrite',s=>s.add(o));
    const id=++this.mem.seq[c]; this.mem[c].set(id,{...structuredClone(o),id}); return id;
  }
  async put(c,obj){ if(obj.id==null) throw new Error('put needs id'); if(this.dbFor(c)) await this.tx(c,'readwrite',s=>s.put(obj)); else this.mem[c].set(obj.id,structuredClone(obj)); return obj.id; }
  async remove(c,id){ if(this.dbFor(c)) await this.tx(c,'readwrite',s=>s.delete(id)); else this.mem[c].delete(id); }
  async clear(c){ if(this.dbFor(c)) await this.tx(c,'readwrite',s=>s.clear()); else this.mem[c].clear(); }
  async count(c){ return this.dbFor(c)?this.tx(c,'readonly',s=>s.count()):this.mem[c].size; }
  // keep only the newest `max` records (ids grow monotonically)
  async trim(c,max){ const a=await this.all(c); if(a.length<=max) return 0; const drop=a.sort((x,y)=>x.id-y.id).slice(0,a.length-max); for(const r of drop) await this.remove(c,r.id); return drop.length; }
}
export const store=new Store();
