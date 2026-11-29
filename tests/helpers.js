import 'fake-indexeddb/auto';
import {Store} from '../js/core/store.js';
export async function freshStore(){ return new Store().open('t'+Math.random().toString(36).slice(2)); }
export function memStore(){ return new Store().fallback(); }
// Scripted fetch: each call shifts the next response ({status,json|text}) and records the request body.
export function mockFetch(script){
  const calls=[]; globalThis.fetch=async(url,init)=>{
    const body=JSON.parse(init.body); calls.push({url,body,signal:init.signal});
    if(init.signal?.aborted) throw Object.assign(new Error('aborted'),{name:'AbortError'});
    const next=typeof script==='function'?script(body,calls.length):script.shift();
    if(next?.hang){ await new Promise((_,rej)=>init.signal?.addEventListener('abort',()=>rej(Object.assign(new Error('aborted'),{name:'AbortError'})))); }
    if(next?.throw) throw new Error('network');
    const text=next.text??JSON.stringify(next.json??{}); const status=next.status??200;
    return {ok:status>=200&&status<300,status,text:async()=>text};
  }; return calls;
}
export const reply=(content,tool_calls)=>({json:{choices:[{message:{content,...(tool_calls?{tool_calls}:{})}}]}});
export const call=(name,args,id='c1')=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
