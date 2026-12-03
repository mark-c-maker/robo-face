// Web search via Groq's server-side browser_search tool (gpt-oss models only). Runs as its own request so the chat loop stays simple.
import {groqChat} from '../brain/groq.js';
export async function webSearch(query,{key,model}){
  const m=/gpt-oss/.test(model||'')?model:'openai/gpt-oss-120b';
  let r; try{ r=await groqChat({model:m,temperature:.3,reasoning_effort:'low',max_completion_tokens:900,tool_choice:'required',tools:[{type:'browser_search'}],
    messages:[{role:'system',content:'Search the web and answer in under 120 words with the key facts. Name your sources.'},{role:'user',content:String(query).slice(0,300)}]},{key,kind:'web'}); }
  catch{ return {ok:false,error:'network error during web search'}; }
  if(!r.ok) return {ok:false,error:`web search failed (HTTP ${r.status})`};
  const answer=(r.json?.choices?.[0]?.message?.content||'').trim();
  return answer?{ok:true,answer:answer.slice(0,1500)}:{ok:false,error:'web search returned nothing'};
}
