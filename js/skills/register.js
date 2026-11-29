// All model-callable tools. Each does a real thing and returns {ok:true,...} or {ok:false,error}. The model is told never to claim success unless ok:true.
import {CATS,verifyQuote} from '../memory/memory.js';
import {webSearch} from './web.js';
const S=(d)=>({type:'string',description:d}), I=(d)=>({type:'integer',description:d}), obj=(properties,required=[])=>({type:'object',properties,required});
export function registerAll({tools,memory,tasks,notes,files,convo,proactive,getKey,getModel}){
  const R=d=>tools.register(d);
  // ---- memory ----
  R({name:'remember',description:'Save a durable fact the USER told you (preference, personal fact, project, shared moment). Never save guesses. quote = their exact words.',
    parameters:obj({text:S('the fact, third person, short'),category:{type:'string',enum:CATS},quote:S("the user's exact words that state this")},['text','quote']),
    run:async(a,ctx)=>{ if(!verifyQuote(a.quote,ctx.userTexts())) return {ok:false,error:'quote not found in what the user said; only save things they actually said'};
      const r=await memory.add({text:a.text,cat:a.category||'other',source:'user',quote:a.quote}); return r.ok?{ok:true,id:r.id,saved:a.text,duplicate:!!r.dup}:r; }});
  R({name:'recall',description:'Search saved memories by keywords.',parameters:obj({query:S('keywords')},['query']),
    run:async a=>{ const m=await memory.search(a.query,{limit:8}); return {ok:true,count:m.length,items:m.map(x=>({id:x.id,category:x.cat,text:x.text,source:x.source}))}; }});
  R({name:'forget',description:'Delete one saved memory by id (use recall first to find the id).',parameters:obj({id:I('memory id')},['id']),run:a=>memory.remove(a.id)});
  R({name:'clear_memory',description:'Delete ALL saved memories (optionally one category). Needs user approval.',parameters:obj({category:{type:'string',enum:CATS}}),
    confirm:a=>`Erase ${a.category?`all "${a.category}" memories`:'ALL memories'}?`,run:a=>memory.clear(a.category)});
  // ---- to-dos ----
  R({name:'add_todo',description:'Add an item to the to-do list.',parameters:obj({text:S('the task')},['text']),run:a=>tasks.addTodo(a.text)});
  R({name:'list_todos',description:'List to-do items.',parameters:obj({}),run:async()=>({ok:true,items:(await tasks.todos()).map(t=>({id:t.id,text:t.text,done:t.done}))})});
  R({name:'complete_todo',description:'Mark a to-do done by id.',parameters:obj({id:I('to-do id')},['id']),run:a=>tasks.setDone(a.id,true)});
  R({name:'remove_todo',description:'Delete a to-do by id.',parameters:obj({id:I('to-do id')},['id']),run:a=>tasks.removeTodo(a.id)});
  // ---- reminders ----
  R({name:'set_reminder',description:'Set a reminder or timer. Give in_seconds (relative) OR at (local time YYYY-MM-DDTHH:MM, computed from [now]). Fires only while the app is open.',
    parameters:obj({text:S('what to remind about'),in_seconds:I('seconds from now'),at:S('local ISO time')},['text']),run:a=>tasks.addReminder(a.text,{in_seconds:a.in_seconds,at:a.at})});
  R({name:'list_reminders',description:'List pending reminders.',parameters:obj({}),run:async()=>({ok:true,items:(await tasks.reminders()).filter(r=>!r.fired).map(r=>({id:r.id,text:r.text,due:new Date(r.due).toLocaleString()}))})});
  R({name:'cancel_reminder',description:'Cancel a reminder by id.',parameters:obj({id:I('reminder id')},['id']),run:a=>tasks.cancelReminder(a.id)});
  // ---- notes ----
  R({name:'save_note',description:'Save a note (longer text than a memory).',parameters:obj({title:S('short title'),text:S('note body'),tags:{type:'array',items:{type:'string'}}},['text']),run:a=>notes.add(a)});
  R({name:'find_notes',description:'Search notes (empty query = newest).',parameters:obj({query:S('keywords')}),run:async a=>({ok:true,items:(await notes.search(a.query)).map(n=>({id:n.id,title:n.title,text:n.text.slice(0,300)}))})});
  R({name:'delete_note',description:'Delete a note by id.',parameters:obj({id:I('note id')},['id']),run:a=>notes.remove(a.id)});
  // ---- files ----
  R({name:'create_file',description:'Create a downloadable file (txt, md, csv). For csv pass rows (array of arrays, first row = header). It appears in Downloads; the user taps to save it.',
    parameters:obj({name:S('file name without extension'),format:{type:'string',enum:['txt','md','csv']},content:S('text for txt/md'),rows:{type:'array',items:{type:'array'}}},['name','format']),run:a=>files.create(a)});
  R({name:'list_files',description:'List generated/imported files.',parameters:obj({}),run:async()=>({ok:true,items:(await files.list()).map(f=>({id:f.id,name:f.name,size:f.size,origin:f.origin}))})});
  R({name:'search_files',description:"Keyword search inside the user's files.",parameters:obj({query:S('keywords')},['query']),run:async a=>({ok:true,matches:await files.search(a.query)})});
  R({name:'read_file',description:'Read a file by name (first 4000 chars).',parameters:obj({name:S('file name')},['name']),
    run:async a=>{ const f=await files.find(a.name); return f?{ok:true,name:f.name,content:f.content.slice(0,4000),truncated:f.content.length>4000}:{ok:false,error:'no such file'}; }});
  R({name:'delete_file',description:'Delete a file by id. Needs user approval.',parameters:obj({id:I('file id')},['id']),
    confirm:a=>`Delete file #${a.id}?`,run:a=>files.remove(a.id)});
  // ---- conversation log ----
  R({name:'get_conversation',description:'Fetch past conversation messages to summarize or search. Use minutes (look back window), last_n, and/or query.',
    parameters:obj({minutes:I('look back this many minutes'),last_n:I('number of recent messages'),query:S('keywords')}),
    run:async a=>{ const m=await convo.query(a); return {ok:true,count:m.length,messages:m.map(e=>({when:new Date(e.ts).toLocaleString(),who:e.role==='user'?'user':'looi',text:e.text.slice(0,300)}))}; }});
  // ---- web ----
  R({name:'web_search',description:'Search the web for current facts, news, weather, research. Slow; use only when needed.',parameters:obj({query:S('search query')},['query']),
    run:a=>webSearch(a.query,{key:getKey(),model:getModel()})});
  // ---- self control ----
  R({name:'set_dnd',description:'Do-not-disturb: LOOI stops initiating interactions. minutes>0 turns it on for that long; 0 turns it off.',parameters:obj({minutes:I('0 = off')},['minutes']),
    run:async a=>{ await proactive.setDnd(a.minutes); return {ok:true,dnd:proactive.dndActive(),minutes:a.minutes}; }});
  R({name:'set_activity_level',description:'How often LOOI speaks up on its own: quiet, normal or chatty.',parameters:obj({level:{type:'string',enum:['quiet','normal','chatty']}},['level']),
    run:async a=>{ await proactive.setLevel(a.level); return {ok:true,level:a.level}; }});
  return tools;
}
