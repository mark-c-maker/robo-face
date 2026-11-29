// To-dos and reminders. Reminders fire only while the app is open (static site = no background push); missed ones are reported on next start.
import {bus} from '../core/bus.js';
export const fmt=ts=>new Date(ts).toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export function parseWhen({in_seconds,at},now=Date.now()){
  if(in_seconds!=null){
    if(!Number.isFinite(in_seconds)||in_seconds<1||in_seconds>31536000) return {ok:false,error:'in_seconds must be between 1 and 31536000'};
    return {ok:true,due:now+Math.round(in_seconds*1000)};
  }
  if(typeof at==='string'&&at.trim()){
    const s=at.trim(); let t;
    if(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(s)) t=new Date(s.replace(' ','T')).getTime(); // local time, no zone given
    else t=Date.parse(s);
    if(!Number.isFinite(t)) return {ok:false,error:'could not parse "at"; use local time like 2026-11-29T09:30'};
    if(t<now-5000) return {ok:false,error:'that time has already passed'};
    if(t>now+31536000000) return {ok:false,error:'more than a year away'};
    return {ok:true,due:t};
  }
  return {ok:false,error:'give in_seconds or at'};
}
export class Tasks{
  constructor(store,now=Date.now){ this.s=store; this.now=now; this.timer=null; this.rem=[]; }
  // --- todos ---
  async addTodo(text){ text=String(text||'').trim(); if(!text) return {ok:false,error:'empty'}; if((await this.s.count('todos'))>=500) return {ok:false,error:'too many to-dos'};
    const t={ts:this.now(),text:text.slice(0,200),done:false}; t.id=await this.s.add('todos',t); bus.emit('tasks:changed'); return {ok:true,id:t.id}; }
  async todos(){ return (await this.s.all('todos')).sort((a,b)=>a.id-b.id); }
  async setDone(id,done=true){ const t=await this.s.getOne('todos',id); if(!t) return {ok:false,error:'no such to-do'}; t.done=done; await this.s.put('todos',t); bus.emit('tasks:changed'); return {ok:true,text:t.text}; }
  async removeTodo(id){ const t=await this.s.getOne('todos',id); if(!t) return {ok:false,error:'no such to-do'}; await this.s.remove('todos',id); bus.emit('tasks:changed'); return {ok:true,removed:t.text}; }
  // --- reminders ---
  async addReminder(text,when){
    text=String(text||'').trim(); if(!text) return {ok:false,error:'empty text'};
    const w=parseWhen(when,this.now()); if(!w.ok) return w;
    if((await this.s.count('reminders'))>=200) return {ok:false,error:'too many reminders'};
    const r={ts:this.now(),text:text.slice(0,200),due:w.due,fired:false}; r.id=await this.s.add('reminders',r);
    this.rem.push(r); bus.emit('tasks:changed'); return {ok:true,id:r.id,due_local:fmt(w.due)};
  }
  async reminders(){ return (await this.s.all('reminders')).sort((a,b)=>a.due-b.due); }
  async cancelReminder(id){ const r=await this.s.getOne('reminders',id); if(!r) return {ok:false,error:'no such reminder'}; await this.s.remove('reminders',id); this.rem=this.rem.filter(x=>x.id!==id); bus.emit('tasks:changed'); return {ok:true,removed:r.text}; }
  // Load + start the 1 s ticker. Anything overdue by >2 min at startup is flagged missed.
  async start(){
    this.rem=(await this.reminders()).filter(r=>!r.fired);
    await this.tick(true); clearInterval(this.timer); this.timer=setInterval(()=>this.tick(false),1000);
  }
  stop(){ clearInterval(this.timer); this.timer=null; }
  async tick(startup=false){
    const n=this.now(); const due=this.rem.filter(r=>!r.fired&&r.due<=n); if(!due.length) return;
    for(const r of due){ r.fired=true; this.rem=this.rem.filter(x=>x.id!==r.id);
      try{ const rec=await this.s.getOne('reminders',r.id); if(rec){ rec.fired=true; rec.firedAt=n; await this.s.put('reminders',rec); } }catch(e){ console.warn('[tasks]',e); }
      bus.emit('reminder:due',{id:r.id,text:r.text,due:r.due,missed:startup&&n-r.due>120000}); }
    bus.emit('tasks:changed');
  }
}
export class Notes{
  constructor(store){ this.s=store; }
  async add({title,text,tags}){ text=String(text||'').trim(); if(!text) return {ok:false,error:'empty note'}; if((await this.s.count('notes'))>=1000) return {ok:false,error:'too many notes'};
    const n={ts:Date.now(),title:String(title||'').trim().slice(0,80)||text.slice(0,40),text:text.slice(0,4000),tags:(tags||[]).map(String).slice(0,8)}; n.id=await this.s.add('notes',n); bus.emit('tasks:changed'); return {ok:true,id:n.id,title:n.title}; }
  async all(){ return (await this.s.all('notes')).sort((a,b)=>b.id-a.id); }
  async search(q,limit=8){ const all=await this.all(); const w=(String(q||'').toLowerCase().match(/[a-z0-9']{2,}/g)||[]); if(!w.length) return all.slice(0,limit);
    return all.map(n=>({n,s:w.filter(x=>(n.title+' '+n.text+' '+n.tags.join(' ')).toLowerCase().includes(x)).length})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s).slice(0,limit).map(x=>x.n); }
  async remove(id){ const n=await this.s.getOne('notes',id); if(!n) return {ok:false,error:'no such note'}; await this.s.remove('notes',id); bus.emit('tasks:changed'); return {ok:true,removed:n.title}; }
}
