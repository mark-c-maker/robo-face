// Quiet helper (v5.3): what makes LOOI worth keeping on the shelf, without talking much and without spending AI credits.
// Everything here is plain code (no AI call, so 0 tokens):
//   - glance line under the eyes: next calendar event, weather, important unread mail, print progress, live score
//   - a short spoken rundown when you come back (first time each day, or after 3+ hours away), made from real data only
//   - a heads-up when you walk away (lights still on, a print running, something on the calendar soon)
//   - reminders copied into Google Calendar, so the phone alerts you even when LOOI is closed (needs the Google permission)
//   - Me tab: AI credits used today / this week, a daily limit, and switches for all of the above
// It never says something happened unless the data says so; missing data is left out, never guessed.
import {meter,KINDS,fmtTokens,dayOf} from '../brain/meter.js';
import {fmtDur} from '../printer/moonraker.js';
import {view,sportOf} from '../sports/espn.js';

export const HDEF={glance:true,briefing:'speak',leaving:true,calReminders:true};
const CFG_KEY='looi.helper', CAL_KEY='looi.helper.cal', BRIEF_KEY='looi.helper.briefDay', MAP_KEY='looi.helper.remcal';
export const BRIEF_AWAY=3*36e5, MIN_CAL=10*60000, LEAVE_CD=20*60000, SOON=2*36e5;
const GOOGLE_EVERY=10*60000, WEATHER_EVERY=30*60000, PAINT_EVERY=30000;
const tm=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const clip=(s,n)=>String(s??'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
export const until=(ms,now)=>{ const m=Math.round((ms-now)/60000); if(m<=0) return 'now'; if(m<60) return `in ${m} min`; if(m<180){ const h=Math.floor(m/60), r=m%60; return `in ${h} h${r?' '+r+' min':''}`; } return 'at '+tm(ms); };
const startOfNextDay=now=>{ const d=new Date(now); return new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime(); };
// ---------- pure helpers (tested) ----------
export const nextEvent=(events,now)=>(events||[]).filter(e=>!e.allDay&&e.end>now).sort((a,b)=>a.start-b.start)[0]||null;
export const todayLeft=(events,now)=>(events||[]).filter(e=>!e.allDay&&e.end>now&&e.start<startOfNextDay(now)).sort((a,b)=>a.start-b.start);
export const weatherIcon=(c='',day=true)=>/thunder/.test(c)?'⛈️':/snow/.test(c)?'❄️':/rain|drizzle|shower/.test(c)?'🌧️':/fog/.test(c)?'🌫️':/clear/.test(c)?(day?'☀️':'🌙'):/overcast/.test(c)?'☁️':'⛅';
const SPORT_ICON={football:'🏈',basketball:'🏀',hockey:'🏒',baseball:'⚾',soccer:'⚽'};
// live and later-today games of followed teams, from the sports watcher's snapshot (what ESPN said, never guessed)
export function sportsLines(snap,now){
  const chips=[], say=[], seen=new Set(), end=startOfNextDay(now);
  for(const g of [...(snap?.games||[]),...(snap?.upcoming||[])]){
    const team=g.team; if(!team||seen.has(g.id)) continue; const icon=SPORT_ICON[sportOf(team.league)]||'🏟️';
    let v; try{ v=g.v||view(g,team.id); }catch{ continue; }
    if(g.state==='in'){ seen.add(g.id); const me=v.me?.abbr||team.name, op=v.op?.abbr||v.opponent||'them';
      chips.push(`${icon} ${me} ${v.us}–${v.them} ${op}${g.detail?' · '+clip(g.detail,18):''}`); say.push(`The ${team.name} game is on: ${v.us} to ${v.them}.`); }
    else if(g.state==='pre'&&g.start>now&&g.start<end){ seen.add(g.id); chips.push(`${icon} ${team.name} ${tm(g.start)}`); say.push(`The ${team.name} play at ${tm(g.start)}${v.opponent?' against '+v.opponent:''}.`); }
  }
  return {chips:chips.slice(0,2),say:say.slice(0,2)};
}
const printerView=p=>p&&!p.error&&p.state?{state:p.state,pct:p.progress==null?null:Math.round(p.progress*100),eta:p.eta==null?null:fmtDur(p.eta)}:null;
// d: {cal:{events,at}|null, mail:{count,more}|null, weather:{temp,conditions,icon,rain}|null, printer:moonraker state|null, sports:{chips}|null, google:'signin'|null}
export function glanceChips(d,now){
  const out=[], ev=d.cal&&nextEvent(d.cal.events,now);
  if(ev&&ev.start-now<12*36e5) out.push({k:'cal',text:ev.start<=now?`📅 Now: ${ev.title}`:`📅 ${ev.title} ${until(ev.start,now)}`});
  else if(d.cal&&dayOf(d.cal.at)===dayOf(now)&&!todayLeft(d.cal.events,now).length) out.push({k:'cal',text:'📅 Nothing else today'});
  if(d.weather) out.push({k:'weather',text:`${d.weather.icon} ${d.weather.temp}° ${d.weather.conditions}`});
  if(d.mail?.count>0) out.push({k:'mail',text:`📧 ${d.mail.count}${d.mail.more?'+':''} important`});
  const p=printerView(d.printer);
  if(p?.state==='printing') out.push({k:'printer',text:`🖨️ ${p.pct!=null?p.pct+'%':'printing'}${p.eta&&p.eta!=='—'?' · '+p.eta+' left':''}`});
  else if(p&&['paused','error'].includes(p.state)) out.push({k:'printer',text:`🖨️ ${p.state}`});
  for(const s of d.sports?.chips||[]) out.push({k:'sports',text:s});
  if(d.google==='signin') out.push({k:'google',text:'🔑 Refresh Google',btn:true});
  return out;
}
// the spoken rundown. Only facts from d; '' when there is nothing worth saying.
export function briefText(d,now,{firstToday=false}={}){
  const h=new Date(now).getHours(), parts=[];
  if(d.cal&&dayOf(d.cal.at)===dayOf(now)){ const L=todayLeft(d.cal.events,now), at=e=>e.start<=now?'right now':'at '+tm(e.start);
    parts.push(!L.length?'Nothing else on your calendar today.':L.length===1?`On your calendar: ${L[0].title} ${at(L[0])}.`:`${L.length} things on your calendar. First: ${L[0].title} ${at(L[0])}.`); }
  const R=d.reminders||[]; if(R.length===1) parts.push(`Reminder at ${tm(R[0].due)}: ${R[0].text}.`); else if(R.length>1) parts.push(`${R.length} reminders today, the next at ${tm(R[0].due)}.`);
  if(d.weather) parts.push(`It's ${d.weather.temp} degrees and ${d.weather.conditions}${d.weather.rain>=50?`, with a ${d.weather.rain} percent chance of rain`:''}.`);
  if(d.mail?.count>0) parts.push(`${d.mail.count}${d.mail.more?' or more':''} important unread email${d.mail.count>1||d.mail.more?'s':''}.`);
  const p=printerView(d.printer);
  if(p?.state==='printing') parts.push(`Your print is ${p.pct!=null?p.pct+' percent done':'running'}${p.eta&&p.eta!=='—'?`, about ${p.eta} left`:''}.`);
  else if(p?.state==='paused') parts.push('Your print is paused.');
  else if(d.printDone) parts.push('Your print finished while you were away.');
  parts.push(...(d.sports?.say||[]));
  if(!parts.length) return '';
  return [firstToday?(h<12?'Good morning.':h<17?'Good afternoon.':'Good evening.'):'Welcome back.',...parts].join(' ');
}
// the walk-away heads-up. items: {lights:[names], printer, next:{title,start}}
export function leaveText({lights=[],printer=null,next=null},now){
  const bits=[], p=printerView(printer);
  if(lights.length) bits.push(`${lights.length===1?'1 light is':lights.length+' lights are'} still on`);
  if(p?.state==='printing') bits.push(`your print has ${p.eta&&p.eta!=='—'?'about '+p.eta+' left':'not finished yet'}`);
  if(next) bits.push(`you have ${next.title} ${until(next.start,now)}`);
  if(!bits.length) return '';
  const said=bits.length>1?bits.slice(0,-1).join(', ')+', and '+bits.at(-1):bits[0];
  return `Heads up: ${said}.${lights.length?' Tap the screen if you want the lights off.':''}`;
}

export function installHelper(F,o={}){
  const {bus,pm,tasks,proactive}=F, env=F.env||{}, now=o.now||F.now||(()=>Date.now());
  const doc=o.doc!==undefined?o.doc:globalThis.document, storage=o.storage!==undefined?o.storage:(()=>{ try{ return globalThis.localStorage; }catch{ return null; } })();
  const timers=o.timers||{every:(f,ms)=>{ const t=setInterval(f,ms); try{ t?.unref?.(); }catch{} return t; },stop:id=>clearInterval(id)};
  const toast=(m,a)=>{ try{ (F.ui?.toast||env.toast)?.(m,a); }catch{} };
  const get=(k,d)=>{ try{ const v=JSON.parse(storage?.getItem(k)||'null'); return v??d; }catch{ return d; } };
  const put=(k,v)=>{ try{ storage?.setItem(k,JSON.stringify(v)); }catch{} };
  let cfg={...HDEF,...get(CFG_KEY,{})};
  const setCfg=p=>{ cfg={...cfg,...p}; if(!['speak','screen','off'].includes(cfg.briefing)) cfg.briefing='speak'; put(CFG_KEY,cfg); paint(); return {...cfg}; };
  const hidden=()=>{ try{ return !!doc?.hidden; }catch{ return false; } };
  const D={cal:get(CAL_KEY,null),mail:null,weather:null,google:null,at:{google:0,weather:0}};
  if(D.cal&&!(Array.isArray(D.cal.events)&&Number.isFinite(D.cal.at))) D.cal=null;
  let leftAt=0, lastLeave=0, printDoneAt=0, offs=[], ivs=[];

  // ---------- data (cheap reads only, never the AI) ----------
  const plugin=id=>{ try{ return pm?.get?.(id)||null; }catch{ return null; } };
  const allowed=(pl,perm)=>{ try{ return !!pl&&!pm.precheck(pl,perm?{perm}:{}); }catch{ return false; } };
  async function refreshGoogle(force=false){
    const g=plugin('google'); if(!g) return; if(!force&&now()-D.at.google<GOOGLE_EVERY) return; D.at.google=now();
    let st=null; try{ st=pm.status('google'); }catch{}
    D.google=st?.state==='needs-signin'&&pm.cfg?.google?.enabled!==false?'signin':null;
    if(allowed(g,'cal.read')){ const r=await g.api.upcoming?.(36); if(r?.ok){ D.cal={at:now(),events:r.events}; put(CAL_KEY,D.cal); } }
    if(D.cal&&now()-D.cal.at>24*36e5){ D.cal=null; put(CAL_KEY,null); }   // a day-old copy is too old to trust
    if(allowed(g,'mail.read')){ const r=await g.api.importantUnread?.(); D.mail=r?.ok?{count:r.count,more:r.more}:null; } else D.mail=null;
  }
  async function refreshWeather(force=false){
    const w=plugin('weather'); if(!w||!allowed(w)) return; if(!force&&now()-D.at.weather<WEATHER_EVERY) return; D.at.weather=now();
    const r=await w.api.get?.({days:1}); D.weather=r?.ok?{temp:r.now.temp,conditions:r.now.conditions,icon:weatherIcon(r.now.conditions,r.now.is_day),rain:r.days?.[0]?.rain_chance??null}:null;
  }
  const printerState=()=>{ try{ return F.printer?.api?.state?.moonraker||null; }catch{ return null; } };
  const sports=()=>{ try{ return F.sports?.snapshot?sportsLines(F.sports.snapshot(),now()):null; }catch{ return null; } };
  async function refresh(force=false){ try{ await Promise.all([refreshGoogle(force),refreshWeather(force)]); }catch(e){ console.warn('[helper] refresh',e); } paint(); }
  const data=()=>({...D,printer:printerState(),sports:sports()});

  // ---------- glance line ----------
  let el=null;
  if(doc?.createElement&&doc.body&&o.glance!==false){
    el=doc.createElement('div'); el.id='glance'; el.setAttribute('role','status'); el.setAttribute('aria-live','off'); doc.body.append(el);
  }
  function paint(){
    if(!el) return; const chips=cfg.glance?glanceChips(data(),now()):[];
    el.replaceChildren(...chips.map(c=>{ const b=doc.createElement(c.btn||c.k==='printer'?'button':'span'); b.className='gl gl-'+c.k; b.textContent=c.text;
      if(c.k==='google'){ b.type='button'; b.title='Sign in to Google again (one tap)'; b.onclick=async()=>{ b.disabled=true; const r=await pm.connect('google'); if(!r.ok&&!r.cancelled) toast(r.error); await refresh(true); }; }
      else if(c.k==='printer'){ b.type='button'; b.title='Open the Printer tab'; b.onclick=()=>{ try{ F.ui?.open?.('printer'); }catch{} }; }
      return b; }));
    el.hidden=!chips.length;
  }
  ivs.push(timers.every(()=>{ if(!hidden()) refresh(false); },60000), timers.every(()=>{ if(!hidden()) paint(); },PAINT_EVERY));
  if(doc?.addEventListener){ const vis=()=>{ if(!hidden()) refresh(false); }; doc.addEventListener('visibilitychange',vis); offs.push(()=>doc.removeEventListener('visibilitychange',vis)); }
  const on=(t,f)=>{ try{ const off=bus?.on?.(t,f); if(typeof off==='function') offs.push(off); }catch{} };
  on('printer:state',()=>paint()); on('plugin:changed',e=>{ if(!e?.id||e.id==='google'||e.id==='weather'){ D.at.google=D.at.weather=0; refresh(true); } });
  on('printer:alert',a=>{ if(a?.kind==='done') printDoneAt=now(); });

  // ---------- rundown when you come back ----------
  const quiet=()=>{ try{ return !!(proactive?.inQuietHours?.()||proactive?.dndActive?.()); }catch{ return false; } };
  async function todaysReminders(){ try{ const t=now(), end=startOfNextDay(t); return (await tasks.reminders()).filter(r=>!r.fired&&r.due>t&&r.due<end).map(r=>({text:clip(r.text,80),due:r.due})); }catch{ return []; } }
  async function rundown({firstToday=false,away=0}={}){
    await Promise.race([refresh(true),new Promise(r=>{ const t=setTimeout(r,5000); try{ t?.unref?.(); }catch{} })]);
    return briefText({...data(),reminders:await todaysReminders(),printDone:printDoneAt&&away&&printDoneAt>now()-away},now(),{firstToday});
  }
  function deliver(text,{speak}){
    toast('☀️ '+text);
    if(!speak) return;
    const p={cat:'alert',key:'briefing',importance:.75,text,emotion:'happy',move:'hello',cd:20*60000,ttl:20000};
    try{ if(F.arbiter?.offer) F.arbiter.offer(p); else if(!env.muted?.()) env.say?.(text,'happy'); }catch(e){ console.warn('[helper] rundown',e); }
  }
  // called by the director when the camera sees you arrive. true = handled here (the director then only waves, silently)
  function onArrive({away=0}={}){
    if(cfg.briefing==='off'||quiet()) return false;
    const t=now(), firstToday=get(BRIEF_KEY,'')!==dayOf(t)&&new Date(t).getHours()>=5;
    if(!firstToday&&away<BRIEF_AWAY) return false;
    put(BRIEF_KEY,dayOf(t));
    rundown({firstToday,away}).then(text=>{ if(text) deliver(text,{speak:cfg.briefing==='speak'}); }).catch(e=>console.warn('[helper] rundown',e));
    return true;
  }
  if(env&&typeof env==='object') env.arrived=a=>onArrive(a);

  // ---------- heads-up when you walk away ----------
  async function onLeave(fallback){
    if(!cfg.leaving) return fallback?.();
    const t=now(); leftAt=t; if(t-lastLeave<LEAVE_CD) return;
    const ha=plugin('homeassistant'); let lights=[];
    if(ha&&allowed(ha,'lights.control')) try{ lights=await ha.api.lightsOn(); }catch{}
    const pr=printerState(), next=D.cal?nextEvent(D.cal.events,t):null, soon=next&&next.start>t&&next.start-t<SOON?next:null;
    const text=leaveText({lights,printer:pr,next:soon},t); if(!text) return;
    lastLeave=t;
    const short=[lights.length?`💡 ${lights.length} on (${lights.slice(0,2).join(', ')}${lights.length>2?'…':''})`:null,printerView(pr)?.state==='printing'?'🖨️ printing':null,soon?`📅 ${soon.title} ${until(soon.start,t)}`:null].filter(Boolean).join(' · ');
    toast('👋 '+short,lights.length?{label:'Lights off',fn:async()=>{ const r=await ha.api.allOff(); toast(r.ok?'Turned them off':(r.error||'Could not turn them off'));
      try{ pm.note({id:'homeassistant',tool:'leave_prompt.all_off',text:(r.ok?'✓ ':'✗ ')+'lights off after you left (you tapped)',phase:'end',ok:r.ok}); }catch{} }}:undefined);
    const p={cat:'alert',key:lights.length?'ha:lights-nobody':'leaving',importance:.6,text,emotion:'curious',cd:30*60000,ttl:10000};
    try{ if(F.arbiter?.offer) F.arbiter.offer(p); else if(proactive?.decide?.({key:p.key,pri:2,cd:p.cd}).action==='speak'&&!env.muted?.()) env.say?.(text,'curious'); }catch(e){ console.warn('[helper] leave',e); }
    return text;
  }

  // ---------- reminders → Google Calendar ----------
  let map=get(MAP_KEY,{}); if(!map||typeof map!=='object') map={};
  const saveMap=()=>put(MAP_KEY,map);
  async function mirror(id){
    if(!cfg.calReminders) return null;
    const g=plugin('google'); if(!g) return null;
    let rem=null; try{ rem=(await tasks.reminders()).find(x=>x.id===id); }catch{} if(!rem||rem.fired||rem.due-now()<MIN_CAL) return null;   // short timers stay in LOOI only
    let bad=null; try{ bad=pm.precheck(g,{perm:'cal.events'}); }catch{ return null; }
    if(bad?.needs==='permission') return 'not added: the Google permission "Put LOOI reminders in your Google Calendar" is off, so this reminder only goes off while LOOI is open';
    if(bad?.needs==='signin'){
      toast('⏰ Reminder saved in LOOI. Google sign-in has expired, so it is not in your Google Calendar yet.',{label:'Add to Calendar',fn:async()=>{ const c=await pm.connect('google'); if(!c.ok){ if(!c.cancelled) toast(c.error); return; } const m=await mirror(id); toast(m?.startsWith('added')?'✓ Added to your Google Calendar.':'✗ '+(m||'Not added.')); }});
      return 'not added yet: Google sign-in expired. A button to add it is on the screen. Until then it only goes off while LOOI is open';
    }
    if(bad) return null;   // Google not set up or switched off: nothing to say
    if(map[id]) return 'added';
    const r=await g.api.addReminder({text:rem.text,due:rem.due}); if(!r?.ok) return 'not added: '+(r?.error||'Google did not answer');
    map[id]=r.id; saveMap(); return 'added: the phone will also alert you through Google Calendar, even when LOOI is closed';
  }
  async function unmirror(id){
    const ev=map[id]; if(!ev) return null; const g=plugin('google');
    if(!g||!allowed(g,'cal.events')) return 'the copy in Google Calendar was NOT removed (Google is not signed in); delete it there if needed';
    const r=await g.api.removeEvent(ev); if(!r?.ok) return 'the copy in Google Calendar was NOT removed: '+(r?.error||'no answer');
    delete map[id]; saveMap(); return 'removed from Google Calendar too';
  }
  const wrapped=[];
  function wrap(name,fn,note){ const d=F.tools?.t?.get?.(name); if(!d||d._helper) return; const run0=d.run, desc0=d.description; d._helper=true; if(note) d.description=desc0+note;
    d.run=async(a,ctx)=>{ const r=await run0(a,ctx); if(!r||r.ok===false) return r; let extra=null; try{ extra=await fn(a,r); }catch(e){ console.warn('[helper]',name,e); } return extra?{...r,google_calendar:extra}:r; };
    wrapped.push(()=>{ d.run=run0; d.description=desc0; delete d._helper; }); }
  wrap('set_reminder',(a,r)=>mirror(r.id),' If the result has google_calendar starting with "added", it ALSO alerts on the phone through Google Calendar; otherwise do not claim that.');
  wrap('cancel_reminder',a=>unmirror(a.id));
  on('reminder:due',r=>{ if(r?.id!=null&&map[r.id]){ delete map[r.id]; saveMap(); } });

  // ---------- credits: limit reached ----------
  meter.onOver=lim=>toast(`💳 LOOI used its daily AI limit (${fmtTokens(lim)} tokens). It will only use the AI when you talk to it until tomorrow. Change it in ☰ → Me.`);

  // ---------- Me tab ----------
  let meUi=null; const ext=F.ext;
  if(ext?.R&&ext.h&&o.ui!==false){
    const {R,h,btn,input}=ext, render=()=>ext.render?.(), me0=R.me;
    const chk=(on,label,fn,aria)=>{ const i=h('input',{type:'checkbox',checked:!!on,'aria-label':aria||label}); i.onchange=()=>fn(i.checked); return h('label',{class:'chk'},i,h('span',{},label)); };
    const creditSec=()=>{
      const t=meter.today(), wk=meter.days(7), max=Math.max(1,...wk.map(x=>x.tokens)), lim=meter.limit;
      const by=Object.entries(t.by).filter(([,v])=>v.calls).map(([k,v])=>`${KINDS[k]||k}: ${fmtTokens(v.tokens)} (${v.calls})`).join(' · ');
      const li=input('no limit',{type:'number',min:0,step:1000,value:lim?String(lim):'','aria-label':'Daily AI limit in tokens',class:'ps-num hp-lim'});
      li.onchange=()=>{ const r=meter.setLimit(li.value.trim()===''?0:li.value); toast(r.ok?(r.limit?`Daily limit: ${fmtTokens(r.limit)} tokens`:'No daily limit'):r.error); };
      return [h('h4',{},'AI credits'),
        h('p',{},`Today: ${fmtTokens(t.tokens)} tokens in ${t.calls} request${t.calls===1?'':'s'}${lim?` (limit ${fmtTokens(lim)})`:''}.`),
        by?h('p',{class:'dim'},by):null,
        h('div',{class:'hp-week','aria-label':'Tokens per day, last 7 days'},wk.map(x=>h('div',{class:'hp-day',title:`${x.day}: ${x.tokens} tokens, ${x.calls} requests`},h('i',{style:`height:${Math.max(x.tokens?4:0,Math.round(x.tokens/max*100))}%`}),h('small',{},new Date(x.day+'T12:00').toLocaleDateString([],{weekday:'narrow'}))))),
        h('label',{class:'fld'},'Daily limit for LOOI on its own (tokens) ',li),
        h('p',{class:'dim'},'Counted from the numbers Groq sends back. The limit only stops LOOI from using the AI by itself; it always answers you.'),
        chk(proactive?.cfg?.aiChatter,'Chatty mode: LOOI comments on what its camera sees and greets you with AI (uses credits)',async v=>{ await proactive.setAiChatter(v); toast(v?'Chatty mode on: LOOI will comment on its own (uses AI credits).':'Chatty mode off: LOOI only speaks up for things you need.'); render(); })];
    };
    const helperSec=()=>{
      const g=plugin('google'), gPerm=!!pm?.cfg?.google?.perms?.['cal.events'];
      const sel=h('select',{'aria-label':'Welcome-back rundown'},[['speak','Say it'],['screen','Show it only'],['off','Off']].map(([v,l])=>h('option',{value:v,selected:cfg.briefing===v},l)));
      sel.onchange=()=>{ setCfg({briefing:sel.value}); toast('Saved'); };
      const out=[h('h4',{},'Quiet helper'),h('p',{class:'dim'},'Useful things LOOI does by itself, without using AI credits.'),
        chk(cfg.glance,'Glance line under the eyes (next event, weather, mail, print, score)',v=>{ setCfg({glance:v}); render(); }),
        h('label',{class:'fld'},'Rundown when you come back (first time each day, or after 3+ hours away) ',sel),
        h('div',{class:'add'},btn('Play the rundown now',async b=>{ const text=await rundown({firstToday:true}); if(!text) return toast('Nothing to report yet: connect Google, Weather, the printer or a team first.'); toast('☀️ '+text); if(!env.muted?.()) env.say?.(text,'happy'); })),
        chk(cfg.leaving,'Heads-up when I walk away (lights on, print running, something soon)',v=>{ setCfg({leaving:v}); render(); }),
        chk(cfg.calReminders,'Copy my reminders into Google Calendar, so my phone alerts me even when LOOI is closed',v=>{ setCfg({calReminders:v}); render(); })];
      if(cfg.calReminders) out.push(h('p',{class:'dim'},!g?'Needs Google (☰ → Services).':gPerm?'Google permission is on. Reminders 10+ minutes away are copied.':'One more step: turn on "Put LOOI reminders in your Google Calendar" under ☰ → Services → Google, then approve Google\'s screen.'),
        !g||gPerm?null:h('div',{class:'add'},btn('Open Services',()=>{ try{ F.ui?.open?.('services'); }catch{} })));
      const P=F.printer?.api; if(P?.cfg){ const c=P.cfg(); out.push(chk(c.autoWatch,'Start watching the printer by itself when a print starts (needs Moonraker)',async v=>{ const r=await P.setCfg({autoWatch:v}); toast(r.ok?'Saved':r.error); render(); })); }
      return out;
    };
    const safe=(name,fn)=>{ try{ return fn(); }catch(e){ console.warn('[helper ui]',name,e); return [h('p',{class:'dim'},`${name}: could not load.`)]; } };
    R.me=async()=>{ let base=[]; try{ base=me0?[].concat(await me0()):[]; }catch(e){ console.warn('[helper ui] Me',e); }
      return [h('section',{class:'ps hp'},safe('Quiet helper',helperSec)),h('section',{class:'ps hp'},safe('AI credits',creditSec)),...base]; };
    meUi={uninstall(){ R.me=me0; }};
  }

  refresh(true);
  return {get cfg(){ return {...cfg}; },setCfg,onArrive,onLeave,rundown,refresh,paint,mirror,unmirror,data,el,
    stop(){ ivs.forEach(i=>timers.stop(i)); ivs=[]; offs.forEach(f=>{ try{ f(); }catch{} }); offs=[]; wrapped.forEach(f=>f()); try{ el?.remove(); }catch{} meUi?.uninstall(); if(env.arrived) delete env.arrived; if(meter.onOver) meter.onOver=null; }};
}
