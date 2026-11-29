// Generated + imported files live in IndexedDB; downloading needs a tap (browsers block downloads that aren't user-initiated).
import {bus} from '../core/bus.js';
const MIME={txt:'text/plain;charset=utf-8',md:'text/markdown;charset=utf-8',csv:'text/csv;charset=utf-8',json:'application/json;charset=utf-8'};
export const MAX_BYTES=1_000_000;
export const sanitizeName=(name,format)=>{
  let n=String(name||'file').trim().replace(/\.[a-z0-9]{1,4}$/i,'').replace(/[^\w\- ]+/g,'_').replace(/\s+/g,'-').replace(/^[-_.]+|[-_.]+$/g,'').slice(0,60)||'file';
  return `${n}.${format}`; };
const cell=v=>{ let s=v==null?'':String(v); if(/^[=+\-@]/.test(s)&&!/^[-+]?\d+(\.\d+)?$/.test(s)) s="'"+s; // neutralise spreadsheet formulas
  return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; };
export const toCSV=rows=>rows.map(r=>(Array.isArray(r)?r:[r]).map(cell).join(',')).join('\r\n')+'\r\n';
export class Files{
  constructor(store){ this.s=store; }
  async create({name,format='txt',content,rows}){
    if(!['txt','md','csv'].includes(format)) return {ok:false,error:'format must be txt, md or csv (pdf/docx not built yet)'};
    let text;
    if(format==='csv'){ if(Array.isArray(rows)&&rows.length) text=toCSV(rows); else if(typeof content==='string'&&content.trim()) text=content; else return {ok:false,error:'csv needs rows (array of arrays) or content'}; }
    else{ if(typeof content!=='string'||!content.trim()) return {ok:false,error:'content is empty'}; text=content; }
    if(new Blob([text]).size>MAX_BYTES) return {ok:false,error:'file too large (1 MB max)'};
    const rec={ts:Date.now(),name:sanitizeName(name,format),format,size:new Blob([text]).size,content:text,origin:'generated'};
    rec.id=await this.s.add('files',rec); bus.emit('files:changed',{id:rec.id,name:rec.name,origin:'generated'});
    return {ok:true,id:rec.id,name:rec.name,size:rec.size};
  }
  async import(file){
    const ext=(file.name.split('.').pop()||'').toLowerCase(); if(!MIME[ext]) return {ok:false,error:'only txt, md, csv or json files can be imported'};
    if(file.size>MAX_BYTES) return {ok:false,error:'file too large (1 MB max)'};
    const content=await file.text(); const rec={ts:Date.now(),name:sanitizeName(file.name,ext),format:ext,size:file.size,content,origin:'imported'};
    rec.id=await this.s.add('files',rec); bus.emit('files:changed',{id:rec.id,name:rec.name,origin:'imported'}); return {ok:true,id:rec.id,name:rec.name};
  }
  async list(){ return (await this.s.all('files')).sort((a,b)=>b.id-a.id).map(({content,...m})=>m); }
  async get(id){ return this.s.getOne('files',id); }
  async remove(id){ const f=await this.s.getOne('files',id); if(!f) return {ok:false,error:'no such file'}; await this.s.remove('files',id); bus.emit('files:changed',{id}); return {ok:true,removed:f.name}; }
  async find(name){ const n=String(name||'').toLowerCase(); const all=await this.s.all('files'); return all.find(f=>f.name.toLowerCase()===n)||all.find(f=>f.name.toLowerCase().includes(n))||null; }
  // keyword search inside file contents -> short snippets
  async search(q,limit=5){
    const w=(String(q||'').toLowerCase().match(/[a-z0-9']{3,}/g)||[]); if(!w.length) return [];
    const out=[]; for(const f of await this.s.all('files')){ const lines=f.content.split(/\r?\n/); let hits=0; const snip=[];
      lines.forEach((l,i)=>{ const L=l.toLowerCase(); if(w.some(x=>L.includes(x))){ hits++; if(snip.length<3) snip.push(`L${i+1}: ${l.slice(0,160)}`); } });
      if(hits) out.push({id:f.id,name:f.name,hits,snippets:snip}); }
    return out.sort((a,b)=>b.hits-a.hits).slice(0,limit);
  }
  blob(rec){ return new Blob([rec.format==='csv'?'\ufeff'+rec.content:rec.content],{type:MIME[rec.format]||'text/plain'}); }
  async download(id){
    const rec=await this.get(id); if(!rec) return false; const url=URL.createObjectURL(this.blob(rec)); const a=document.createElement('a');
    a.href=url; a.download=rec.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),10000); return true;
  }
}
