// Credit meter: counts the Groq tokens LOOI really used, per day and per reason, from the `usage` numbers Groq sends back with every answer.
// Nothing is estimated: a request that failed or came back without usage numbers counts as a request with 0 tokens.
// The daily limit (0 = none) only stops LOOI from asking the AI ON ITS OWN; when you talk to it, it always answers.
const KEY='looi.usage', LIM='looi.usage.limit', KEEP_DAYS=14;
export const KINDS={chat:'you asked',event:'LOOI on its own',web:'web search',vision:'printer AI look'};
export const dayOf=t=>{ const d=new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const defStorage=()=>{ try{ return globalThis.localStorage||null; }catch{ return null; } };
export function createMeter({storage=defStorage(),now=()=>Date.now()}={}){
  let data=null;
  const load=()=>{ if(data) return data; try{ const o=JSON.parse(storage?.getItem(KEY)||'null'); if(o&&typeof o.days==='object'&&o.days) return data=o; }catch{} return data={days:{}}; };
  const save=()=>{ try{ storage?.setItem(KEY,JSON.stringify(data)); }catch{} };
  const today=()=>{ const d=load(), k=dayOf(now()); if(!d.days[k]){ d.days[k]={tokens:0,calls:0,by:{}}; for(const x of Object.keys(d.days).sort().slice(0,-KEEP_DAYS)) delete d.days[x]; } return d.days[k]; };
  const M={
    onOver:null,       // called once per day, the moment the limit is reached
    add(kind,usage){
      const t=today(), was=M.over(); let n=+usage?.total_tokens; if(!Number.isFinite(n)) n=(+usage?.prompt_tokens||0)+(+usage?.completion_tokens||0); n=Math.max(0,Math.round(n||0));
      const k=KINDS[kind]?kind:'chat', b=t.by[k]??={tokens:0,calls:0}; t.tokens+=n; t.calls++; b.tokens+=n; b.calls++; save();
      if(!was&&M.over()) try{ M.onOver?.(M.limit); }catch{}
      return n; },
    today(){ const t=today(); return {tokens:t.tokens,calls:t.calls,by:JSON.parse(JSON.stringify(t.by))}; },
    days(n=7){ const d=load(), out=[]; for(let i=n-1;i>=0;i--){ const k=dayOf(now()-i*864e5); out.push({day:k,tokens:d.days[k]?.tokens||0,calls:d.days[k]?.calls||0}); } return out; },
    get limit(){ try{ const v=Math.round(+(storage?.getItem(LIM)||0)); return v>0?v:0; }catch{ return 0; } },
    setLimit(v){ const n=Math.round(+v); if(!Number.isFinite(n)||n<0) return {ok:false,error:'The limit must be a number of tokens (0 = no limit).'}; try{ storage?.setItem(LIM,String(n)); }catch{} return {ok:true,limit:n}; },
    over(){ const l=M.limit; return l>0&&today().tokens>=l; },
    reset(){ data={days:{}}; save(); },
  };
  return M;
}
export const meter=createMeter();
export const fmtTokens=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e4?Math.round(n/1e3)+'k':n>=1e3?(n/1e3).toFixed(1)+'k':String(n);
