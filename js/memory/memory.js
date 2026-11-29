// Long-term memory. Every item carries provenance so guesses are never treated as facts:
//   user         = the user said it (AI-written items must carry a verified quote; see verifyQuote)
//   user-manual  = typed into the Memory panel by the user
//   inferred     = a guess; shown to the AI labelled "(guess)"
// Search is simple keyword overlap + recency, behind one method so it can be replaced by embeddings later.
export const CATS=['profile','preference','project','shared','other'];
const STOP=new Set('the a an and or but of to in on at for with from by is are was were be been it its this that these those i you he she we they my your his her our their me him them as so if then than too very can could would should will just about into over not no yes do does did have has had'.split(' '));
export const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9' ]+/g,' ').replace(/\s+/g,' ').trim();
export const toks=s=>norm(s).split(' ').filter(w=>w.length>2&&!STOP.has(w));
export const MAX_ITEMS=500, MAX_LEN=300;

// The quote must really appear in what the user recently said (exact substring, or >=75% of its content words).
export function verifyQuote(quote,userTexts){
  const q=norm(quote); if(q.length<6) return false;
  const hay=norm(userTexts.join(' . ')); if(hay.includes(q)) return true;
  const qt=toks(quote); if(qt.length<2) return false;
  const have=new Set(toks(hay)); return qt.filter(w=>have.has(w)).length/qt.length>=.75;
}

export class Memory{
  constructor(store){ this.s=store; }
  async all(){ return (await this.s.all('memory')).sort((a,b)=>b.upd-a.upd); }
  async add({text,cat='other',source='user',quote=''}){
    text=String(text||'').trim().replace(/\s+/g,' ');
    if(!text) return {ok:false,error:'empty text'};
    if(text.length>MAX_LEN) return {ok:false,error:`too long (max ${MAX_LEN} chars)`};
    if(!CATS.includes(cat)) cat='other';
    const items=await this.all();
    const dup=items.find(m=>norm(m.text)===norm(text));
    if(dup){ dup.upd=Date.now(); await this.s.put('memory',dup); return {ok:true,id:dup.id,dup:true}; }
    if(items.length>=MAX_ITEMS) return {ok:false,error:'memory is full; ask the user to delete some'};
    const now=Date.now(), item={ts:now,upd:now,cat,text,source,quote:String(quote||'').slice(0,200),uses:0};
    item.id=await this.s.add('memory',item); return {ok:true,id:item.id};
  }
  async update(id,patch){
    const m=await this.s.getOne('memory',id); if(!m) return {ok:false,error:'not found'};
    if(patch.text!=null){ const t=String(patch.text).trim(); if(!t||t.length>MAX_LEN) return {ok:false,error:'bad text'}; m.text=t; }
    if(patch.cat&&CATS.includes(patch.cat)) m.cat=patch.cat;
    m.upd=Date.now(); await this.s.put('memory',m); return {ok:true};
  }
  async remove(id){ const m=await this.s.getOne('memory',id); if(!m) return {ok:false,error:'not found'}; await this.s.remove('memory',id); return {ok:true,removed:m.text}; }
  async clear(cat){ const items=await this.all(); let n=0; for(const m of items) if(!cat||m.cat===cat){ await this.s.remove('memory',m.id); n++; } return {ok:true,removed:n}; }
  score(q,m){
    const qt=toks(q); if(!qt.length) return 0; const mt=new Set(toks(m.text+' '+m.cat)); let hit=0; for(const w of qt) if(mt.has(w)) hit++;
    if(!hit) return 0; return hit/Math.sqrt(qt.length)+Math.max(0,1-(Date.now()-m.upd)/(90*864e5))*.25;
  }
  async search(q,{limit=6,cat}={}){
    const items=(await this.all()).filter(m=>!cat||m.cat===cat);
    if(!String(q||'').trim()) return items.slice(0,limit);
    return items.map(m=>({m,s:this.score(q,m)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s).slice(0,limit).map(x=>x.m);
  }
  // What goes into the prompt: a few recent profile/preference items + whatever matches the message.
  async forPrompt(userText,{limit=7}={}){
    const items=await this.all(), pick=new Map();
    items.filter(m=>m.cat==='profile'||m.cat==='preference').slice(0,3).forEach(m=>pick.set(m.id,m));
    for(const m of await this.search(userText,{limit:limit})) pick.set(m.id,m);
    return [...pick.values()].slice(0,limit);
  }
  line(m){ const who=m.source==='inferred'?'(guess)':'(user said)'; return `#${m.id} [${m.cat}] ${m.text} ${who} ${new Date(m.ts).toISOString().slice(0,10)}`; }
  async export(){ return JSON.stringify(await this.all(),null,2); }
}
