// Small fetch wrapper for integrations: timeout, JSON in/out, never throws. Returned errors never contain request headers (so tokens can't leak into logs).
export async function http(url,{method='GET',headers={},json,body,timeout=10000,maxText=2000}={}){
  const ac=new AbortController(), t=setTimeout(()=>ac.abort(),timeout);
  try{
    const init={method,headers:{...headers},signal:ac.signal};
    if(json!==undefined){ init.body=JSON.stringify(json); init.headers['Content-Type']??='application/json'; } else if(body!==undefined) init.body=body;
    const r=await fetch(url,init), text=await r.text(); let j=null; try{ j=text?JSON.parse(text):null; }catch{}
    return {ok:r.ok,status:r.status,json:j,text:text.slice(0,maxText)};
  }catch{ return {ok:false,status:0,json:null,text:'',error:ac.signal.aborted?'timeout':'network'}; }
  finally{ clearTimeout(t); }
}
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
