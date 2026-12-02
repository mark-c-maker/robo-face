// All secondary UI lives in one slide-over sheet so the robot screen stays a face, not a dashboard.
// Safety rule: text is only ever set via textContent / text nodes (memory, notes and files contain user + model text).
import {bus} from '../core/bus.js';
import {CATS} from '../memory/memory.js';
import {fmt} from '../skills/tasks.js';
export const h=(tag,props={},...kids)=>{
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(props||{})){ if(v==null||v===false) continue; if(k==='class') e.className=v; else if(k.startsWith('on')) e[k]=v; else e.setAttribute(k,v===true?'':v); }
  for(const c of kids.flat()) if(c!=null&&c!==false) e.append(c.nodeType?c:document.createTextNode(String(c)));
  return e;
};
const $=id=>document.getElementById(id);
const when=ts=>new Date(ts).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const kb=n=>n<1024?n+' B':(n/1024).toFixed(1)+' KB';
function download(name,text,type='text/plain'){ const u=URL.createObjectURL(new Blob([text],{type})), a=h('a',{href:u,download:name}); document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),8000); }

export function createUI(d){
  // d: memory,tasks,notes,files,convo,actionlog,reg,choreo,mood,proactive,world(),saveWorld(),typed(text),stats()
  const sheet=$('sheet'), body=$('sheet-body'), tabs=$('sheet-tabs'); let cur='chat';
  // ---------- toast / dots / confirm ----------
  // v5: an open menu or dialog sits in the browser's "top layer", above everything else on the page, so a toast left in <body> was hidden
  // behind it (every "Saved" / "Connected" / error message was invisible while the ☰ menu was open). Move the toast into the topmost open dialog.
  const host=t=>{ const top=[...document.querySelectorAll('dialog[open]')].pop()||document.body; if(t.parentElement!==top) top.append(t); };
  let tt; function toast(msg,action){ const t=$('toast'); host(t); t.replaceChildren(h('span',{},msg),action?h('button',{onclick:()=>{ action.fn(); t.classList.remove('show'); }},action.label):null); t.classList.add('show'); clearTimeout(tt); tt=setTimeout(()=>t.classList.remove('show'),action?9000:5000); }
  function dot(id,state,title){ const e=$('d-'+id); if(!e) return; e.className=state; if(title) e.title=title; }
  let pending=null;
  function confirm(q){
    return new Promise(res=>{
      const dlg=$('confirm'); $('confirm-q').textContent=q; const done=v=>{ clearTimeout(t); pending=null; if(dlg.open) dlg.close(); res(v); };
      const t=setTimeout(()=>done(false),60000); pending=done;
      $('confirm-yes').onclick=()=>done(true); $('confirm-no').onclick=()=>done(false); dlg.oncancel=e=>{ e.preventDefault(); done(false); };
      dlg.showModal();
    });
  }
  const answerConfirm=v=>pending?(pending(v),true):false;
  // ---------- tabs ----------
  const TABS=[['chat','Chat'],['memory','Memory'],['tasks','Tasks'],['files','Files'],['moves','Moves'],['log','Log'],['me','Me']];
  const row=(main,meta,...btns)=>h('div',{class:'row'},h('div',{class:'main'},h('div',{class:'t'},main),meta?h('div',{class:'m'},meta):null),h('div',{class:'btns'},...btns));
  const btn=(label,fn,title)=>h('button',{class:'sm',onclick:fn,title,'aria-label':title||label},label);
  const input=(ph,props={})=>h('input',{placeholder:ph,...props});
  const R={
    async chat(){
      const es=(await d.convo.all()).filter(e=>e.role!=='event').slice(-40);
      const log=h('div',{class:'chat'},es.length?es.map(e=>h('div',{class:'msg '+e.role},h('b',{},e.role==='user'?'You':'LOOI'),' ',e.text)):h('p',{class:'dim'},'No conversation yet.'));
      const txt=input('Type to LOOI…',{id:'chat-in',autocomplete:'off'});
      const send=()=>{ const v=txt.value.trim(); if(!v) return; txt.value=''; close(); d.typed(v); };
      txt.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); send(); } };
      queueMicrotask(()=>log.scrollTo(0,log.scrollHeight));
      return [log,h('div',{class:'add'},txt,btn('Send',send)),h('div',{class:'add'},
        btn('Save transcript as file',async()=>{ const r=await d.files.create({name:'conversation-'+new Date().toISOString().slice(0,10),format:'txt',content:(await d.convo.transcript())||'(empty)'}); toast(r.ok?'Saved '+r.name+' in Files':r.error); }),
        btn('Clear history',async()=>{ if(await confirm('Delete the whole conversation history?')){ await d.convo.clear(); render(); } }))];
    },
    async memory(){
      const state=R._m||(R._m={cat:'all',q:''}); const box=h('div',{});
      const chips=h('div',{class:'chips'},['all',...CATS,'seen'].map(c=>h('button',{class:'chip'+(state.cat===c?' on':''),onclick:()=>{ state.cat=c; render(); }},c==='seen'?'seen (camera)':c)));
      const q=input('Search memories…',{value:state.q}); q.oninput=()=>{ state.q=q.value; list(); };
      async function list(){
        box.replaceChildren();
        if(state.cat==='seen'){ const w=d.world(), ks=Object.keys(w).sort((a,b)=>w[b].n-w[a].n); box.append(...[h('p',{class:'dim'},'Objects the camera has seen around here (observed, not told). Delete any you don\'t want it to remember.'),ks.length?ks.map(k=>row(k,`seen ${w[k].n}×`,btn('🗑',()=>{ delete w[k]; d.saveWorld(); list(); },'Delete'))):h('p',{class:'dim'},'Nothing yet. Turn the camera on.')].flat()); return; }
        const items=(await d.memory.search(state.q,{limit:200,cat:state.cat==='all'?undefined:state.cat}));
        box.append(...[items.length?items.map(m=>row(m.text,`${m.cat} · ${m.source==='user-manual'?'typed by you':m.source==='user'?'you said it':m.source} · ${when(m.ts)}`,
          btn('✎',async()=>{ const v=prompt('Edit memory',m.text); if(v&&v.trim()){ const r=await d.memory.update(m.id,{text:v}); if(!r.ok) toast(r.error); list(); } },'Edit'),
          btn('🗑',async()=>{ await d.memory.remove(m.id); list(); },'Delete'))):h('p',{class:'dim'},'Nothing saved yet. Tell LOOI things about you, or add one below.')].flat());
      }
      await list(); const t=input('Add a memory…'), c=h('select',{},CATS.map(x=>h('option',{value:x},x)));
      const add=async()=>{ if(!t.value.trim()) return; const r=await d.memory.add({text:t.value,cat:c.value,source:'user-manual'}); if(!r.ok) toast(r.error); t.value=''; list(); };
      return [chips,q,box,h('div',{class:'add'},t,c,btn('Add',add)),h('div',{class:'add'},btn('Export JSON',async()=>download('looi-memory.json',await d.memory.export(),'application/json')),
        btn('Erase all',async()=>{ if(await confirm('Erase ALL memories?')){ await d.memory.clear(); render(); } }))];
    },
    async tasks(){
      const todos=await d.tasks.todos(), rems=(await d.tasks.reminders()).filter(r=>!r.fired), notes=await d.notes.all(), tIn=input('New to-do…'), rIn=input('Remind me to…'), rMin=input('min',{type:'number',min:'1',value:'10',style:'max-width:70px'});
      const addT=async()=>{ if(tIn.value.trim()){ await d.tasks.addTodo(tIn.value); render(); } }, addR=async()=>{ if(rIn.value.trim()){ const r=await d.tasks.addReminder(rIn.value,{in_seconds:Math.max(1,+rMin.value||10)*60}); if(!r.ok) toast(r.error); render(); } };
      return [h('h4',{},'To-dos'),todos.length?todos.map(t=>row(h('span',{class:t.done?'done':''},t.text),null,btn(t.done?'↩':'✓',async()=>{ await d.tasks.setDone(t.id,!t.done); render(); },'Toggle done'),btn('🗑',async()=>{ await d.tasks.removeTodo(t.id); render(); },'Delete'))):h('p',{class:'dim'},'No to-dos.'),
        h('div',{class:'add'},tIn,btn('Add',addT)),
        h('h4',{},'Reminders'),h('p',{class:'dim'},'Reminders fire only while this app is open.'),rems.length?rems.map(r=>row(r.text,'due '+fmt(r.due),btn('🗑',async()=>{ await d.tasks.cancelReminder(r.id); render(); },'Cancel'))):h('p',{class:'dim'},'No reminders.'),
        h('div',{class:'add'},rIn,rMin,btn('Add',addR)),
        h('h4',{},'Notes'),notes.length?notes.map(n=>row(n.title,n.text.slice(0,120),btn('🗑',async()=>{ await d.notes.remove(n.id); render(); },'Delete'))):h('p',{class:'dim'},'No notes. Ask LOOI to save one.')];
    },
    async files(){
      const fs=await d.files.list(), pick=h('input',{type:'file',accept:'.txt,.md,.csv,.json',style:'display:none'});
      pick.onchange=async()=>{ for(const f of pick.files){ const r=await d.files.import(f); if(!r.ok) toast(f.name+': '+r.error); } render(); };
      return [h('p',{class:'dim'},'Files LOOI makes appear here. Tap ⬇ to save to your phone.'),fs.length?fs.map(f=>row(f.name,`${kb(f.size)} · ${f.origin} · ${when(f.ts)}`,btn('⬇',()=>d.files.download(f.id),'Download'),btn('🗑',async()=>{ if(await confirm(`Delete ${f.name}?`)){ await d.files.remove(f.id); render(); } },'Delete'))):h('p',{class:'dim'},'No files yet. Try: “make a shopping list file”.'),
        h('div',{class:'add'},btn('Add file…',()=>pick.click()),pick)];
    },
    async moves(){
      const all=d.reg.all(), st=d.reg.stats(), groups=new Map(); for(const m of all){ if(!groups.has(m.cat)) groups.set(m.cat,[]); groups.get(m.cat).push(m); }
      const play=m=>btn(m.id.replace(/^(obj|gest|scene|prop)\./,''),()=>{ close(); setTimeout(()=>d.choreo.play(m.id,{force:true}),250); },m.id);
      return [h('p',{class:'dim'},`${st.moves} choreographed moves + ${st.legacy} emoji-prop reactions = ${st.total}. Tap to play.`),
        ...[...groups].map(([cat,ms])=>h('details',{open:!['object','gesture','scene','prop'].includes(cat)},h('summary',{},`${cat} (${ms.length})`),h('div',{class:'chips'},ms.map(play))))];
    },
    async log(){
      const a=await d.actionlog.recent(80);
      return [h('div',{class:'add'},btn('Refresh',render),btn('Clear log',async()=>{ await d.actionlog.clear(); render(); })),a.length?a.map(e=>row(h('span',{},h('span',{class:'badge '+e.status},e.status),' '+e.tool),`${when(e.ts)} · ${e.source}${e.result?' · '+e.result.slice(0,140):''}`)):h('p',{class:'dim'},'Nothing yet.')];
    },
    async me(){
      const s=d.mood.s, p=d.proactive, bar=(n,v)=>h('div',{class:'bar'},h('span',{},n),h('i',{style:`width:${Math.round(Math.max(0,Math.min(1,(v+(n==='valence'?1:0))/(n==='valence'?2:1)))*100)}%`}));
      const lv=h('select',{},['quiet','normal','chatty'].map(x=>h('option',{value:x,selected:p.cfg.level===x},x))); lv.onchange=async()=>{ await p.setLevel(lv.value); render(); };
      const q=p.cfg.quiet, qOn=h('input',{type:'checkbox',checked:q.on}), qf=h('input',{type:'time',value:q.from}), qt=h('input',{type:'time',value:q.to});
      const saveQ=async()=>{ await p.setQuiet({on:qOn.checked,from:qf.value||'22:00',to:qt.value||'07:00'}); render(); }; qOn.onchange=qf.onchange=qt.onchange=saveQ;
      const ps=p.state(), rel=d.mood.rel, ints=d.mood.interests();
      return [h('h4',{},'How LOOI feels'),h('p',{},`${d.mood.label()} · energy ${d.mood.energyLevel()} · known you ${d.mood.daysKnown} day(s) · ${rel.chats} chats`+(ints.length?' · into '+ints.join(', '):'')),
        bar('energy',s.energy),bar('valence',s.valence),bar('irritation',s.irritation),bar('social',s.social),bar('affection',s.affection),
        h('h4',{},'When LOOI may speak up'),h('label',{},'Activity level ',lv),h('p',{class:'dim'},`Interruption budget: ${ps.tokens} of ${ps.cap} available, refilling about ${ps.perHour} per hour${ps.quiet?' · quiet hours now':''}`),
        h('label',{class:'chk'},qOn,' Quiet hours ',qf,' to ',qt),
        h('div',{class:'add'},btn(ps.dnd?'Turn off Do Not Disturb':'Do Not Disturb 1 h',async()=>{ await p.setDnd(ps.dnd?0:60); render(); })),
        h('h4',{},'Storage'),h('p',{class:'dim'},d.stats())];
    },
  };
  d.extend?.({R,TABS,render,close,confirm,toast,h,row,btn,input}); // v5: Services tab plugs in here
  let rid=0; // only the newest render may touch the DOM, so a slow earlier render can't clobber what the user is typing
  async function render(){
    const my=++rid;
    tabs.replaceChildren(...TABS.map(([k,l])=>h('button',{class:'tab'+(k===cur?' on':''),onclick:()=>{ cur=k; render(); }},l)));
    let nodes; try{ nodes=await R[cur](); }catch(e){ console.error('[ui]',cur,e); nodes=[h('p',{class:'dim'},'Could not load: '+e.message)]; }
    if(my!==rid) return;
    // v5: a re-render of the SAME tab (a setting saved, a button pressed) keeps the scroll position; only switching tabs starts at the top
    const same=shown===cur&&sheet.open, y=body.scrollTop;
    body.replaceChildren(...[].concat(nodes).flat(Infinity).filter(Boolean)); body.scrollTop=same?y:0; shown=cur;
  }
  let shown=null; sheet.addEventListener?.('close',()=>{ shown=null; });
  function open(tab){ if(tab) cur=tab; if(!sheet.open) sheet.showModal(); render(); }
  function close(){ if(sheet.open) sheet.close(); }
  $('menu').onclick=()=>open(); $('sheet-close').onclick=close;
  bus.on('tasks:changed',()=>{ if(sheet.open&&cur==='tasks') render(); }); bus.on('files:changed',()=>{ if(sheet.open&&cur==='files') render(); });
  return {open,close,toast,dot,confirm,answerConfirm,get confirmPending(){ return !!pending; },render};
}
