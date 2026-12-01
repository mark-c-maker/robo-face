// "Hungry for power": battery awareness. Event-driven only (BatteryManager levelchange/chargingchange), never polled.
// Honesty: the level comes only from navigator.getBattery(). If the browser doesn't offer it, state is {supported:false} and nothing is guessed.
// Each warning threshold fires once per discharge cycle (re-armed by charging, or by the level climbing 5 points above it); spoken warnings are 20 min apart
// (a face-only warning doesn't count). While LOOI is asleep, hungry/low show nothing and stay armed; only the critical line speaks.
// Low battery (< middle threshold, not charging) also makes LOOI look sleepy (energy cap) and slows the camera loop to 600 ms, unless a game needs it
// (a printer watch uses the printer's IP camera, never the phone camera loop, so it does not count).
export const DEFAULTS={enabled:true,thresholds:[25,15,5],saver:true};
export const WARN_CD=20*60000, SAVER_MS=600, ENERGY_CAP=.2;
export const LINES={
  hungry:{cat:'social',importance:.4,text:"I'm getting a little hungry for power.",emotion:'sleepy',move:['hungry_power','yawn']},
  low:{cat:'alert',importance:.6,text:'My battery is getting low. Could you plug me in soon?',emotion:'sad',move:['low_battery','exhausted']},
  critical:{cat:'alert',importance:.9,text:"I'm really running out of energy!",emotion:'surprise',move:['battery_critical','exhausted']},
  charging:{cat:'social',importance:.4,text:"Ahh, that's better.",emotion:'happy',move:['charging_up','relieved'],cd:5*60000},
  full:{cat:'social',importance:.35,text:'All fueled up!',emotion:'joy',move:['full_charge','triumph'],cd:30*60000},
};
const KIND=['hungry','low','critical'];
export function cleanThresholds(a){ // three distinct whole percentages, high -> low, 1..60
  const v=(Array.isArray(a)?a:[]).map(x=>Math.round(+x)).filter(x=>Number.isFinite(x)&&x>=1&&x<=60);
  const u=[...new Set(v)].sort((x,y)=>y-x); return u.length===3?u:null;
}
// F: bus, arbiter, mood, vision, store, pm, now. opts: nav (navigator), autostart
export function installBattery(F,opts={}){
  const now=F.now||(()=>Date.now()), nav=opts.nav!==undefined?opts.nav:globalThis.navigator, offs=[];
  let cfg={...DEFAULTS}, armed={}, lastWarn=-1e15, fullSaid=false, saver=false, ours=false, saved, pendingRestore=false, first=true;
  const S={state:{supported:false,pending:true}};
  const emit=()=>{ try{ F.bus?.emit?.('battery:change',{...S.state}); }catch{} };
  const offer=(kind,extra={})=>{ const L=LINES[kind], o={...L,key:'battery:'+kind,cd:L.cd??WARN_CD,ttl:60000,...extra};
    try{ return F.arbiter?.offer?.(o)||{action:'drop',reason:'no-arbiter'}; }catch(e){ console.warn('[battery] offer',e); return {action:'drop',reason:'error'}; } };
  const isAsleep=()=>{ try{ return F.env?.mode?.()==='asleep'; }catch{ return false; } };
  const visionNeeded=()=>!!(F.arbiter?.context?.gameActive||opts.visionNeeded?.());
  // ---- saver: sleepy look + slower camera loop ----
  // A game sets its own fast interval and later puts back whatever it found (our 600), so ownership is tracked across that hand-off.
  function applyVision(){
    const v=F.vision; if(!v) return;
    if(saver&&!visionNeeded()){
      if(ours) return;
      if(pendingRestore&&v.interval===SAVER_MS){ ours=true; pendingRestore=false; return; }      // the game handed our 600 back
      if((v.interval||280)<SAVER_MS){ saved=v.interval; v.interval=SAVER_MS; ours=true; pendingRestore=false; }
    }else if(ours){ if(v.interval===SAVER_MS) restore(v); else pendingRestore=true; ours=false; }
    else if(pendingRestore&&!saver&&v.interval===SAVER_MS){ restore(v); pendingRestore=false; }
  }
  // there was no override before us: remove ours instead of writing `undefined`, so Vision falls back to its own 280 ms
  function restore(v){ if(saved===undefined) delete v.interval; else v.interval=saved; }
  function capMood(){ try{ if(saver&&F.mood?.s) F.mood.s.energy=Math.min(F.mood.s.energy,ENERGY_CAP); }catch{} }
  function setSaver(on){ if(saver===on){ applyVision(); return; } saver=on; capMood(); applyVision(); }
  try{ const m=F.mood; if(m?.tick&&!m.__battery){ const t0=m.tick.bind(m); m.tick=(...a)=>{ const r=t0(...a); capMood(); return r; }; m.__battery=true; offs.push(()=>{ m.tick=t0; m.__battery=false; }); } }catch{} // mood drifts energy back up every tick
  // ---- the core: one reading ----
  function update(level,charging){
    if(!Number.isFinite(level)) return;
    const prev=S.state, was=prev.supported&&!prev.pending?prev:null; level=Math.max(0,Math.min(1,level)); charging=!!charging;
    S.state={supported:true,level,charging,ts:now()}; emit();
    const pct=Math.round(level*100), mid=cfg.thresholds[1], out=[];
    if(first){ first=false; if(charging&&level>=1) fullSaid=true; } // don't cheer about a state that was already true when LOOI started
    if(charging){ for(const t of cfg.thresholds) armed[t]=true; } else for(const t of cfg.thresholds) if(pct>=t+5) armed[t]=true;
    if(!cfg.enabled){ setSaver(false); return out; }
    if(charging&&was&&!was.charging) out.push(['charging',offer('charging')]);
    if(!charging) fullSaid=false;
    else if(level>=1&&!fullSaid){ fullSaid=true; out.push(['full',offer('full')]); }
    if(!charging){
      const hit=[...cfg.thresholds].reverse().find(t=>pct<=t&&armed[t]); // the most severe line crossed (dropping 30 -> 10 says only the 15% line)
      if(hit!=null){
        const kind=KIND[cfg.thresholds.indexOf(hit)], cool=now()-lastWarn<WARN_CD, asleep=isAsleep();
        // asleep: the hungry/low moves need open eyes, so show nothing and keep the line armed for after waking; only the critical line speaks (the arbiter wakes LOOI for it)
        if(asleep&&(kind!=='critical'||cool)) out.push([kind,{action:'drop',reason:'asleep'}]);
        else{ const extra=cool?{text:null,key:'battery:'+kind+':face'}:{}; if(asleep) extra.move=null;
          const r=offer(kind,extra);
          // disarm only once the line got through: a dropped one (e.g. critical while asleep in quiet hours / DND / muted) stays armed and is retried on the next reading
          if(r.action!=='drop') for(const t of cfg.thresholds) if(t>=hit) armed[t]=false;
          if(!cool&&(r.action==='speak'||r.action==='queued')) lastWarn=now(); // only a warning that actually (or will) talk starts the speech cooldown; a face-only one must not mute a more severe line
          out.push([kind,r]); }
      }
    }
    setSaver(cfg.saver&&!charging&&(saver?pct<mid+5:pct<mid)); // 5-point hysteresis so it doesn't flap at the edge
    return out;
  }
  function attach(b){ const f=()=>update(b.level,b.charging); b.addEventListener?.('levelchange',f); b.addEventListener?.('chargingchange',f); offs.push(()=>{ b.removeEventListener?.('levelchange',f); b.removeEventListener?.('chargingchange',f); }); f(); }
  async function start(){
    if(typeof nav?.getBattery!=='function'){ S.state={supported:false}; emit(); return S.state; }
    try{ attach(await nav.getBattery()); }catch(e){ console.warn('[battery] getBattery',e); S.state={supported:false}; emit(); }
    return S.state;
  }
  async function setCfg(p){
    if(p.thresholds!==undefined){ const t=cleanThresholds(p.thresholds); if(!t) return {ok:false,error:'Use three different percentages between 1 and 60, like 25, 15, 5.'}; p={...p,thresholds:t}; armed={}; for(const x of t) armed[x]=true; }
    cfg={...cfg,...p,enabled:p.enabled===undefined?cfg.enabled:!!p.enabled,saver:p.saver===undefined?cfg.saver:!!p.saver};
    try{ await F.store?.set?.('battery',cfg); }catch{}
    if(S.state.supported&&!S.state.pending){ if(!cfg.enabled||!cfg.saver) setSaver(false); else setSaver(!S.state.charging&&Math.round(S.state.level*100)<cfg.thresholds[1]); }
    return {ok:true,cfg:{...cfg}};
  }
  const status=()=>{ const s=S.state; if(!s.supported) return {ok:false,supported:false,error:s.pending?'Still checking the battery.':"This browser doesn't share the battery level, so I can't tell how much power I have."};
    const pct=Math.round(s.level*100); return {ok:true,supported:true,level_pct:pct,charging:s.charging,power_saver:saver,summary:`${pct}%${s.charging?', charging':''}`}; };
  offs.push(F.bus?.on?.('game:end',()=>applyVision())||(()=>{}), F.bus?.on?.('game:start',()=>applyVision())||(()=>{}));
  const plugin={id:'battery',name:'Battery',icon:'🔋',description:'how much power LOOI (this phone) has left',enabledByDefault:true,permissions:[],
    hint:/\b(?:battery|batteries|charg(?:e|ed|ing|er)|plugged in|unplug\w*|power (?:level|left)|how much (?:power|juice)|low on power)\b/i,
    tools:[{name:'battery_status',description:"This phone's battery level and charging state (only if the browser shares it).",parameters:{type:'object',properties:{}},activity:()=>'🔋 checking battery',run:()=>status()}]};
  try{ F.pm?.register(plugin); }catch(e){ console.warn('[battery] plugin',e); }
  const ready=(async()=>{ try{ const c=await F.store?.get?.('battery',null); if(c){ cfg={...DEFAULTS,...c}; cfg.thresholds=cleanThresholds(cfg.thresholds)||DEFAULTS.thresholds; } }catch{} for(const t of cfg.thresholds) armed[t]=true; if(opts.autostart!==false) await start(); })();
  const api={get state(){ return {...S.state}; },get cfg(){ return {...cfg,thresholds:[...cfg.thresholds]}; },get saver(){ return saver; },get armed(){ return {...armed}; },
    ready,start,update,setCfg,status,plugin,stop(){ offs.forEach(f=>f()); setSaver(false); }};
  return api;
}
