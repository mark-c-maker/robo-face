// Brain: Groq chat + tool-calling loop. Requests are serialised (no interleaved history), user turns cancel proactive ones,
// history is committed only when a turn finishes, and "I did it" claims without a successful tool call are challenged once.
import {groqChat} from './groq.js';
import {buildSystem,contextPrefix} from './prompt.js';
import {clean} from '../memory/convo.js';
import {bus} from '../core/bus.js'; import {meter} from './meter.js';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
export const FALLBACKS=['openai/gpt-oss-120b','openai/gpt-oss-20b','llama-3.3-70b-versatile'];
const isOss=m=>/gpt-oss/.test(m), MAX_ROUNDS=5, HIST_MAX=10;
// Strong, specific claims only (so casual "noted!" doesn't trigger a re-check).
// ACT = first-person "I've done X"; STATE = "X is now off / Now playing ..." (also a legitimate answer after a status read, so only checked when no read tool succeeded).
export const ACT=/\b(i['’]?ve|i have|i just|i went ahead and)\s+(saved|created|added|set|written|wrote|remembered|stored|scheduled|made|deleted|removed|cancel+ed|cleared|turned|switched|dimmed|brightened|sent|archived|drafted|labell?ed|marked|activated|changed|trashed|played|paused|resumed|skipped|started|stopped|moved|queued|learned|learnt|followed|unfollowed|muted|unmuted|printed)\b/i;
export const STATE=/\b(reminder|timer|to-?do|note|file|memory)\b[^.!?]{0,40}\b(is|has been|was|'s)\s+(now\s+)?(set|saved|created|added|scheduled|deleted|removed|done)\b|\bnow playing\b|\b(music|song|track|print|printer|lights?|speaker|focus(?: session)?)\b[^.!?]{0,30}?\b(is|are|has been|have been)\s+(now\s+)?(playing|paused|stopped|started|resumed|cancel+ed|(?:off|on)(?=\s*(?:[.!,;)]|$)))/i;
export const CLAIM=new RegExp(ACT.source+'|'+STATE.source,'i');
// Read-only tools: a successful status/search/list call is not evidence that an action happened.
export const READ_ONLY=/^(recall|seen_last|find_notes|read_file|search_files|get_conversation|web_search|weather_get|day_overview|calendar_events|running_joke_list|object_list|object_where|sports_scores|sports_schedule|printer_check)$|^list_|_(status|now|devices|search|read|unanswered|suggest)$/;
const isRead=(tools,name)=>{ const d=tools?.t?.get?.(name); return !!(d?.readOnly||/(^|\.)read$/.test(d?.perm||'')||READ_ONLY.test(name||'')); };
class ToolFail extends Error{}
export class Brain{
  constructor({tools,memory,convo,mood,key,model,moves=()=>[]}){
    Object.assign(this,{tools,memory,convo,mood,key,model,moves});
    this.hist=[]; this.q=Promise.resolve(); this.proAbort=null; this.inflight=0;
  }
  async seed(){ try{ this.hist=await this.convo.seed(5); }catch{ this.hist=[]; } }
  get busy(){ return this.inflight>0; }
  // opts: {pro:boolean, camera:string}. Resolves to the raw reply (with tags) or '' for [quiet]/dropped proactive turns. Rejects with a user-readable string.
  ask(text,{pro=false,camera='',label}={}){
    if(pro){ if(this.inflight>0) return Promise.resolve(''); if(meter.over()) return Promise.resolve(''); } else this.proAbort?.abort();   // over the daily AI limit: LOOI stops asking the AI on its own (your own questions still go through)
    const ac=pro?new AbortController():null; if(pro) this.proAbort=ac;
    this.inflight++;
    const run=async()=>{ try{ return await this._run(text,{pro,camera,label,signal:ac?.signal}); }finally{ this.inflight--; if(this.proAbort===ac) this.proAbort=null; } };
    const p=this.q.then(run,run); this.q=p.catch(()=>{}); return p;
  }
  async _run(text,{pro,camera,label,signal}){
    const userTexts=[...this.hist.filter(m=>m.role==='user').map(m=>m.content).slice(-4),text];
    this.tools.ctx.userTexts=()=>userTexts;
    let memLines=[]; try{ memLines=(await this.memory.forPrompt(text)).map(m=>this.memory.line(m)); }catch(e){ console.warn('[brain] memory',e); }
    const prefix=contextPrefix({moodLine:this.mood?.promptLine(),memLines,camera});
    let msgs=[{role:'system',content:buildSystem(this.moves())},...this.hist,{role:'user',content:prefix+text}];
    let used=0, ok=0, acted=0, failedAct=0, read=0, guarded=false, degraded=false, last=null; const active=new Set();
    for(let round=0;round<MAX_ROUNDS;round++){
      let res;
      try{ res=await this._chat(msgs,{tools:(!pro&&!degraded)?(this._specs?this._specs(text,active):this.tools.specs()):undefined,signal,kind:pro?'event':'chat'}); }
      catch(e){ if(e instanceof ToolFail&&!degraded){ degraded=true; round--; continue; } throw e; }
      const m=res.message;
      if(m.tool_calls?.length){
        msgs=[...msgs,{role:'assistant',content:m.content||null,tool_calls:m.tool_calls}];
        for(const c of m.tool_calls){
          const name=c.function?.name; bus.emit('brain:tool',{name});
          const r=await this.tools.run(name,c.function?.arguments,{source:'ai'}); if(!r.meta){ used++; const ro=isRead(this.tools,name); if(r.ok){ ok++; if(ro) read++; else acted++; } else if(!ro) failedAct++; last=r; } this.onToolResult?.(name,r,active);
          msgs.push({role:'tool',tool_call_id:c.id,content:JSON.stringify(r).slice(0,6000)});
        }
        continue;
      }
      let out=(m.content||'').trim();
      if(!out){
        if(used) out=ok===used?'[happy] Done.':last?.denied?"[sad] Okay, I won't.":"[sad] That didn't work.";
        else throw 'Groq returned nothing. Try rephrasing.';
      }
      if(pro&&/\[quiet\]/i.test(out)) return '';
      // Challenge once when no action tool succeeded (read-only/discovery calls don't count) or an action tool failed. Also in degraded
      // (no-tools) mode, where nothing can have run. The check round doesn't eat the round budget (it happens at most once).
      if(!pro&&!guarded&&(acted===0||failedAct>0)&&(ACT.test(out)||(read===0&&STATE.test(out)))){
        guarded=true; round--;
        const check=degraded
          ?'[system check] Tools are unavailable right now, so nothing was done this turn. Correct yourself in one short sentence: say you could not do it right now.'
          :'[system check] You said an action was done, but no action tool succeeded this turn (or one failed). If it was NOT done, correct yourself in one short sentence and offer to do it. If it should be done, call the tool now.';
        msgs=[...msgs,{role:'assistant',content:out},{role:'user',content:check}];
        continue;
      }
      this._commit(text,out,{pro,label}); return out;
    }
    throw 'I got tangled up on that one. Try again?';
  }
  _commit(text,out,{pro,label}){
    this.hist.push({role:'user',content:pro?(label||text):text},{role:'assistant',content:out}); while(this.hist.length>HIST_MAX) this.hist.shift();
    if(!pro) this.convo.add('user',text).catch(()=>{});
    this.convo.add('assistant',out,pro?{via:'event'}:{}).catch(()=>{});
  }
  async _chat(messages,{tools,signal,kind='chat'}){
    const key=this.key(); const chain=[...new Set([this.model()||FALLBACKS[0],...FALLBACKS])]; let last='Groq is busy. Try again in a moment.', toolFail=false;
    for(const m of chain) for(let a=0;a<2;a++){
      const body={model:m,temperature:.9,messages,...(isOss(m)?{reasoning_effort:'low',max_completion_tokens:1000}:{max_tokens:250}),...(tools?.length?{tools,tool_choice:'auto'}:{})};
      let r; try{ r=await groqChat(body,{key,signal,kind}); }catch(e){ if(e?.name==='AbortError') throw 'aborted'; throw 'Network error reaching Groq.'; }
      if(r.ok){ const msg=r.json?.choices?.[0]?.message; if(!msg){ last='Groq returned nothing. Try rephrasing.'; break; } console.log('[groq] answered by',m); return {message:msg,model:m}; }
      console.warn('[groq]',m,r.status,r.text.slice(0,200));
      if(r.status===401) throw 'Groq rejected the key. Check Settings.';
      if(r.status===400&&/tool_use_failed|failed_generation/.test(r.text)){ toolFail=true; if(a===0) continue; break; }
      if(r.status>=500){ last='Groq is overloaded. Try again in a moment.'; await wait(800); continue; }
      if(r.status===429) last='Free-tier rate limit hit. Wait a minute.';
      break;
    }
    if(toolFail&&tools?.length) throw new ToolFail('tool calling failed on every model');
    throw last;
  }
}
