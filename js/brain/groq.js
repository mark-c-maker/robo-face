// Raw Groq transport (OpenAI-compatible). Returns {ok,status,json,text}; throws only on network failure/abort.
export const URL_CHAT='https://api.groq.com/openai/v1/chat/completions';
export async function groqChat(body,{key,signal}={}){
  const r=await fetch(URL_CHAT,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify(body),signal});
  const text=await r.text(); let json=null; try{ json=JSON.parse(text); }catch{}
  return {ok:r.ok,status:r.status,json,text:text.slice(0,500)};
}
