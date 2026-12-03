// Raw Groq transport (OpenAI-compatible). Returns {ok,status,json,text}; throws only on network failure/abort.
export const URL_CHAT='https://api.groq.com/openai/v1/chat/completions';
// kind (chat | event | web | vision) is only for the credit meter (js/brain/meter.js), which counts the tokens Groq reports back.
import {meter} from './meter.js';
export async function groqChat(body,{key,signal,kind='chat'}={}){
  const r=await fetch(URL_CHAT,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(body),signal});
  const text=await r.text(); let json=null; try{ json=JSON.parse(text); }catch{}
  if(r.ok) try{ meter.add(kind,json?.usage); }catch{}
  return {ok:r.ok,status:r.status,json,text:text.slice(0,500)};
}
