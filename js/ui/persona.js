// Me tab additions (wraps the v4 R.me, appends): personality, what gets through the arbiter (and why), battery, focus timer.
// Everything is built with the sheet's h() helper (text nodes only): joke text and artist names are user/API text.
import {CATS} from '../persona/arbiter.js';
import {TRAITS} from '../persona/profile.js';
const CAT_LABEL={safety:'Safety (printer problems)',alert:'Alerts (reminders, battery, focus)',sports:'Sports',music:'Music',social:'Social (greetings, objects)',idle:'Idle chatter'};
const hourName=h=>`${(h%12)||12} ${h<12?'am':'pm'}`;
const mmss=ms=>{ const s=Math.max(0,Math.ceil(ms/1000)); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; };
// F: ext {R,render,h,row,btn,input,toast,confirm}. parts: {arbiter,profile,battery,focus} (any may be missing). opts.timers for the live focus clock.
export function installPersonaUI(F,parts={},opts={}){
  const ext=F.ext; if(!ext?.R) return null;
  const {R,render,h,row,btn,input}=ext, toast=ext.toast||(()=>{}), ask=q=>(ext.confirm||F.ui?.confirm||(async()=>true))(q);
  // arrow wrappers: browsers throw 'Illegal invocation' when setInterval is called as a method of a plain object (review)
  const timers=opts.timers||{every:(f,ms)=>setInterval(f,ms),stop:id=>clearInterval(id)};
  const {arbiter:A,profile:P,battery:B,focus:Fo}=parts;
  const bar=(label,v)=>h('div',{class:'bar ps-bar'},h('span',{},label),h('i',{style:`width:${Math.round(Math.max(0,Math.min(1,v))*100)}%`}));
  const safe=(name,fn)=>{ try{ return fn(); }catch(e){ console.warn('[persona ui]',name,e); return h('p',{class:'dim'},`${name}: could not load.`); } };

  function profileSec(){
    const out=[h('h4',{},'Who LOOI is becoming')];
    if(P.serious){ const why=P.d.seriousWhy; out.push(h('div',{class:'ps-serious',role:'status'},h('span',{},`Serious mode${why?` (${why})`:''}: no jokes for ${Math.ceil(P.seriousLeftMs/60000)} more min.`),btn('Lighten up',()=>{ P.lighten(); toast('Okay, jokes are back on.'); render(); }))); }
    const t=P.traits; out.push(h('div',{class:'ps-traits'},TRAITS.map(k=>bar(k,t[k]))),h('p',{class:'dim'},`Traits drift slowly: jokes and praise make LOOI more playful, pokes make it sassier, questions more curious.`));
    const j=P.jokes; out.push(h('h5',{},'Running jokes'));
    out.push(...j.length?j.map(x=>row(x.text,x.quote?`you said: "${x.quote}"`:null,btn('Delete',async()=>{ if(await ask(`Forget the running joke "${x.text}"?`)){ await P.removeJoke(x.id); render(); } },'Delete running joke'))):[h('p',{class:'dim'},'None yet. When something becomes an inside joke, LOOI can remember it (only with your own words as proof).')]);
    const fa=P.favoriteArtists(5); out.push(h('h5',{},'Favourite artists'),h('p',{class:fa.length?'':'dim'},fa.length?fa.join(', '):'Not enough listening yet (needs music from a connected service).'));
    const g=P.games, gl=Object.entries(g).map(([k,s])=>`${k}: ${s.played} played${s.ownerWins!=null||s.looiWins!=null?`, you won ${s.ownerWins||0}, LOOI won ${s.looiWins||0}`:''}${s.best!=null?`, best ${s.best}`:''}`);
    if(gl.length) out.push(h('h5',{},'Games'),h('p',{},gl.join(' · ')));
    const hs=P.hours, tot=hs.reduce((a,b)=>a+b,0); if(tot>=5){ const top=hs.indexOf(Math.max(...hs)); out.push(h('p',{class:'dim'},`You chat most around ${hourName(top)} (${tot} messages counted).`)); }
    return out;
  }
  function arbiterSec(){
    const out=[h('h4',{},'What gets LOOI talking'),h('p',{class:'dim'},'Turn a kind of interruption up or down. Lower = speaks less, more often just a face. Safety can never be switched off.')];
    for(const c of CATS){ const w=A.weights[c]??1;
      out.push(h('div',{class:'row ps-w'},h('div',{class:'main'},h('div',{class:'t'},CAT_LABEL[c]||c),h('div',{class:'m'},w<=0?'off':`× ${w.toFixed(2)}`)),
        h('div',{class:'btns'},btn('−',async()=>{ await A.setWeight(c,w-.25); render(); },`Less ${c}`),btn('+',async()=>{ await A.setWeight(c,w+.25); render(); },`More ${c}`)))); }
    const ctx=A.context, flags=[ctx.musicPlaying||ctx.micMusic?'music playing':null,ctx.gameActive?'game on':null,A.q.length?`${A.q.length} waiting`:null].filter(Boolean);
    out.push(h('h5',{},'Recent decisions'),flags.length?h('p',{class:'dim'},'Now: '+flags.join(' · ')):null);
    const L=A.log.slice(-12).reverse();
    out.push(L.length?h('div',{class:'ps-log'},L.map(e=>h('div',{class:'ps-d '+e.action},h('b',{},e.action),` ${e.cat} · ${e.key}`,h('small',{},` ${e.reason}${e.score!=null?' · '+e.score.toFixed(2):''} · ${new Date(e.ts).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`)))):h('p',{class:'dim'},'Nothing has asked to speak up yet.'));
    return out;
  }
  function batterySec(){
    const out=[h('h4',{},'Battery')], s=B.state, c=B.cfg;
    if(!s.supported){ out.push(h('p',{class:'dim'},s.pending?'Checking the battery…':"Battery awareness isn't supported in this browser.")); return out; }
    out.push(h('p',{},`${Math.round(s.level*100)}%${s.charging?' · charging':''}${B.saver?' · power saver on (sleepy look, slower camera)':''}`));
    const en=h('input',{type:'checkbox',checked:c.enabled,'aria-label':'Battery reactions'}), sv=h('input',{type:'checkbox',checked:c.saver,'aria-label':'Power saver'});
    en.onchange=async()=>{ await B.setCfg({enabled:en.checked}); render(); }; sv.onchange=async()=>{ await B.setCfg({saver:sv.checked}); render(); };
    const th=input('25, 15, 5',{value:c.thresholds.join(', '),inputmode:'numeric','aria-label':'Warning levels in percent'});
    th.onchange=async()=>{ const r=await B.setCfg({thresholds:th.value.split(/[,\s]+/).filter(Boolean)}); toast(r.ok?'Saved':r.error); }; // no redraw: change fires on blur, i.e. when you tap the next button
    out.push(h('label',{class:'chk'},en,' Tell me when I get hungry for power'),h('label',{class:'chk'},sv,' Power saver when low (sleepier, camera slower)'),h('label',{class:'fld'},'Warn at (%)',th));
    return out;
  }
  function focusSec(){
    const out=[h('h4',{},'Focus timer')], s=Fo.state, clock=h('div',{class:'ps-clock','aria-live':'off'});
    const paint=()=>{ const x=Fo.state; clock.textContent=x.phase==='idle'?'Not running':`${x.phase==='focus'?'Focus':'Break'} ${mmss(x.remaining_ms)}${x.paused?(x.paused_reason==='away'?' · paused (you stepped away)':' · paused'):''}`; };
    paint();
    // only while the tab is open: sheet.close() hides the dialog but keeps the nodes connected, so also stop when the dialog is closed or the session ended (review)
    if(s.phase!=='idle'&&!s.paused){ const iv=timers.every(()=>{ const dlg=clock.closest?.('dialog'); if(!clock.isConnected||(dlg&&!dlg.open)||Fo.state.phase==='idle'){ if(clock.isConnected) paint(); return timers.stop(iv); } if(!globalThis.document?.hidden) paint(); },1000); }
    out.push(clock);
    if(s.phase==='idle'){
      const m=input('25',{type:'number',min:1,max:180,value:String(s.minutes||25),'aria-label':'Focus minutes',class:'ps-num'}), b=input('5',{type:'number',min:0,max:60,value:String(s.break_minutes??5),'aria-label':'Break minutes',class:'ps-num'});
      out.push(h('div',{class:'add ps-focus'},h('label',{},'Focus ',m,' min'),h('label',{},'Break ',b,' min'),btn('Start',async()=>{ const r=await Fo.start({minutes:+m.value||25,break:b.value.trim()===''?5:+b.value}); /* empty Break box = the default 5 min (0 must be typed) */ toast(r.ok?r.summary:r.error); render(); })));
    }else out.push(h('div',{class:'add'},s.phase==='focus'?btn(s.paused?'Resume':'Pause',()=>{ s.paused?Fo.resume():Fo.pause('manual'); render(); }):null,btn('Stop',async()=>{ await Fo.stop(); render(); })));
    out.push(h('p',{class:'dim'},'Interruptions are muted while you focus. With the camera on, the clock pauses when you leave and resumes when you come back. Idea: ask LOOI to set the lights to "focus" too.'));
    return out;
  }
  const me0=R.me;
  R.me=async()=>{
    let base=[]; try{ base=me0?[].concat(await me0()):[]; }catch(e){ console.warn('[persona ui] v4 Me',e); }
    const add=[];
    if(P) add.push(h('section',{class:'ps'},safe('Personality',profileSec)));
    if(A) add.push(h('section',{class:'ps'},safe('Interruptions',arbiterSec)));
    if(B) add.push(h('section',{class:'ps'},safe('Battery',batterySec)));
    if(Fo) add.push(h('section',{class:'ps'},safe('Focus',focusSec)));
    return [...base,...add];
  };
  return {uninstall(){ R.me=me0; }};
}
