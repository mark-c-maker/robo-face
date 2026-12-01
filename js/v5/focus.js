// Focus buddy (Pomodoro). focus_start {minutes=25, break=5} -> focus phase (proactive Do-Not-Disturb for its length, 'focus_mode' face),
// then a break announced through the arbiter (cat 'alert', so it gets through music but still respects the rules), then idle.
// If the camera is on and the owner walks out of view, the focus clock pauses until they come back (scene person_leave / person_enter).
// One setTimeout per phase end (no polling). Lights are never touched automatically; dimming a desk light is only offered as an idea.
export const LIMITS={min:[1,180],brk:[0,60]};
const MIN=60000, CAM_CHECK=30000;
// F: pm, proactive, arbiter, choreo, env, now. opts: timers {set,clear}
export function installFocus(F,opts={}){
  const now=F.now||(()=>Date.now()), timers=opts.timers||{set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)}, P=F.proactive;
  let S={phase:'idle',minutes:25,brk:5,endsAt:0,left:0,paused:false,why:'',round:0,focusStart:0,focusedMs:0}, t=null, camT=null, dndPrev=null, dndOurs=null;
  const subs=new Set(), changed=()=>{ for(const f of subs) try{ f(snapshot()); }catch{} };
  const play=ids=>{ if(F.env?.mode?.()==='off') return false; for(const id of ids){ let r; try{ r=F.choreo?.play?.(id,{src:'app',silent:!!F.env?.muted?.()||undefined}); }catch{ r=null; } if(r?.ok) return id; if(r?.reason!=='unknown') return false; } return false; };
  const offer=o=>{ try{ return F.arbiter?.offer?.(o)||{action:'drop'}; }catch(e){ console.warn('[focus] offer',e); return {action:'drop'}; } };
  // ---- DND: ours only while focusing; never clobber a DND the user set or changed meanwhile ----
  // The DND we set is saved (proactive cfg) but the session isn't, so we also save a small 'focus_dnd' record and undo our DND on the next load (review: a reload mid-session left DND on with no session to stop).
  const mark=async v=>{ try{ await F.store?.set?.('focus_dnd',v); }catch{} };
  async function dndOn(until){ if(!P?.cfg) return; if(dndOurs!=null&&P.cfg.dndUntil!==dndOurs) return; if(dndPrev==null) dndPrev=P.cfg.dndUntil||0; const u=Math.max(until,dndPrev); P.cfg.dndUntil=u; dndOurs=u; await mark({ours:u,prev:dndPrev}); try{ await P.save?.(); }catch{} }
  async function dndOff(){ if(!P?.cfg||dndPrev==null) return; if(P.cfg.dndUntil===dndOurs){ P.cfg.dndUntil=dndPrev>now()?dndPrev:0; try{ await P.save?.(); }catch{} } dndPrev=null; dndOurs=null; await mark(null); }
  const restored=(async()=>{ const m=await F.store?.get?.('focus_dnd',null); if(!m) return;
    if(P?.cfg&&P.cfg.dndUntil===m.ours){ P.cfg.dndUntil=m.prev>now()?m.prev:0; try{ await P.save?.(); }catch{} } // only our DND; a user DND set before/changed during the session stays
    await mark(null); })().catch(e=>console.warn('[focus] restore',e));
  const clear=()=>{ if(t!=null) timers.clear(t); t=null; if(camT!=null) timers.clear(camT); camT=null; };
  const arm=()=>{ clear(); t=timers.set(()=>{ t=null; phaseEnd().catch(e=>console.warn('[focus]',e)); },Math.max(0,S.endsAt-now())); };
  async function phaseEnd(){
    if(S.phase==='focus'){
      S.focusedMs+=now()-S.focusStart; S.round++; await dndOff();               // DND off first, or the break line itself would be muted
      if(S.brk>0){ S.phase='break'; S.endsAt=now()+S.brk*MIN; arm();
        offer({cat:'alert',key:'focus:break:'+S.round+':'+S.endsAt,importance:.7,text:`Time for a ${S.brk}-minute break! Stand up, stretch, maybe drink some water.`,emotion:'happy',move:['break_time','stretch'],ttl:5*MIN});
      }else{ S.phase='idle'; offer({cat:'alert',key:'focus:done:'+S.round+':'+now(),importance:.6,text:'Focus session done. Nice work!',emotion:'happy',move:['break_time','proud'],ttl:5*MIN}); }
    }else if(S.phase==='break'){ S.phase='idle';
      offer({cat:'alert',key:'focus:breakend:'+S.round+':'+now(),importance:.5,text:"Break's over. Want another focus round?",emotion:'curious',move:['focus_mode','focus'],ttl:5*MIN}); }
    changed();
  }
  async function start({minutes=25,break:brk=5}={}){
    const dflt=(v,d)=>v==null||(typeof v==='string'&&!v.trim())?d:v;  // null / empty field = default (review: the AI may send null, the Me tab an empty Break box)
    const m=Math.round(+dflt(minutes,25)), b=Math.round(+dflt(brk,5));
    if(!Number.isFinite(m)||m<LIMITS.min[0]||m>LIMITS.min[1]) return {ok:false,error:`Focus time must be ${LIMITS.min[0]}-${LIMITS.min[1]} minutes.`};
    if(!Number.isFinite(b)||b<LIMITS.brk[0]||b>LIMITS.brk[1]) return {ok:false,error:`Break must be ${LIMITS.brk[0]}-${LIMITS.brk[1]} minutes.`};
    await restored; clear(); await dndOff();                                  // finish the reload clean-up first, or it could wipe this session's record
    S={...S,phase:'focus',minutes:m,brk:b,endsAt:now()+m*MIN,left:0,paused:false,why:'',focusStart:now(),focusedMs:0}; arm(); await dndOn(S.endsAt); // a new session counts from zero
    const moved=play(['focus_mode','focus']); changed();
    const ha=F.pm?.status?.('homeassistant')?.state==='connected';
    return {ok:true,minutes:m,break_minutes:b,interruptions:'muted until the break',pauses_when_away:!!F.env?.camera?.(),face:moved||'none',
      summary:`Focus for ${m} min, then a ${b}-min break`,...(ha?{idea:'If the owner wants, offer to set the desk light to the focus preset (only if they say yes).'}:{})};
  }
  async function stop(){
    if(S.phase==='idle') return {ok:true,was:'idle',summary:'No focus session was running'};
    const was=S.phase, ms=S.focusedMs+(was==='focus'&&!S.paused?now()-S.focusStart:0); clear(); await dndOff();
    S={...S,phase:'idle',paused:false,why:'',left:0,focusedMs:0}; changed();
    return {ok:true,was,focused_minutes:Math.round(ms/MIN),summary:'Focus session stopped'};
  }
  function pause(why='manual'){
    if(S.phase!=='focus'||S.paused) return false;
    S.left=Math.max(0,S.endsAt-now()); S.focusedMs+=now()-S.focusStart; S.paused=true; S.why=why; clear();
    if(why==='away') camT=timers.set(function chk(){ camT=null; if(!S.paused||S.why!=='away') return; if(!F.env?.camera?.()) resume(); else camT=timers.set(chk,CAM_CHECK); },CAM_CHECK); // camera off: we can't see them come back
    changed(); return true;
  }
  function resume(){
    if(S.phase!=='focus'||!S.paused) return false;
    S.paused=false; S.why=''; S.endsAt=now()+S.left; S.focusStart=now(); arm(); dndOn(S.endsAt); changed(); return true;
  }
  // scene events from the camera tracker (boot forwards them here)
  function onScene(e){
    if(!e||S.phase!=='focus') return;
    if(e.type==='person_leave'&&!S.paused&&F.env?.camera?.()) pause('away');
    else if(e.type==='person_enter'&&S.paused&&S.why==='away') resume();
  }
  function snapshot(){ const left=S.phase==='idle'?0:S.paused?S.left:Math.max(0,S.endsAt-now());
    return {phase:S.phase,paused:S.paused,paused_reason:S.why||null,remaining_ms:left,minutes:S.minutes,break_minutes:S.brk,rounds_done:S.round}; }
  function status(){ const s=snapshot(), mm=Math.ceil(s.remaining_ms/MIN);
    return {ok:true,...s,remaining_min:mm,summary:s.phase==='idle'?'No focus session running':`${s.phase==='focus'?'Focus':'Break'}: ${mm} min left${s.paused?' (paused'+(s.paused_reason==='away'?', you stepped away)':')'):''}`}; }
  const plugin={id:'focus',name:'Focus timer',icon:'🍅',description:'Pomodoro focus sessions with breaks',enabledByDefault:true,permissions:[],
    hint:/\b(?:focus|pomodoro|concentrat\w*|deep work|study (?:session|timer)|work (?:session|sprint)|break timer|tomato timer)\b/i,
    tools:[
      {name:'focus_start',description:'Start a Pomodoro focus session (mutes interruptions), then a break.',parameters:{type:'object',properties:{minutes:{type:'integer',description:'focus length, default 25'},break:{type:'integer',description:'break length, default 5'}}},
        activity:a=>`🍅 focus ${a.minutes||25} min`,run:a=>start(a)},
      {name:'focus_stop',description:'Stop the focus session.',parameters:{type:'object',properties:{}},run:()=>stop()},
      {name:'focus_status',description:'Time left in the focus session or break.',parameters:{type:'object',properties:{}},run:()=>status()},
    ]};
  try{ F.pm?.register(plugin); }catch(e){ console.warn('[focus] plugin',e); }
  return {start,stop,pause,resume,onScene,status,ready:restored,get state(){ return snapshot(); },on(f){ subs.add(f); return ()=>subs.delete(f); },plugin,uninstall(){ clear(); dndOff(); subs.clear(); }};
}
