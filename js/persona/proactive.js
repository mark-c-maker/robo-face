// Interruption policy. Anything that wants LOOI to speak up unprompted asks decide() first.
// Layers: do-not-disturb, quiet hours, activity level, per-topic cooldown, minimum gap, and an hourly "interruption budget" (token bucket).
// Priorities: 0 ambient chatter, 1 low, 2 normal (greetings), 3 critical (user-set reminders).
export const LEVELS={quiet:{perHour:2,minPri:2},normal:{perHour:6,minPri:1},chatty:{perHour:12,minPri:0}};
const toMin=s=>{ const [h,m]=String(s||'0:0').split(':').map(Number); return (h||0)*60+(m||0); };
export class Proactive{
  constructor({store=null,now=Date.now}={}){
    this.store=store; this.now=now;
    // aiChatter (v5.3, default OFF): when off, LOOI never asks the AI to make up something to say on its own (camera greetings, comments on
    // what it sees, nagging when ignored). Unprompted lines are then only fixed, useful ones: reminders, alerts, the rundown, heads-ups.
    this.cfg={level:'normal',dndUntil:0,quiet:{on:true,from:'22:00',to:'07:00'},aiChatter:false};
    this.tokens=Math.ceil(LEVELS.normal.perHour/3); this.tAt=now(); this.last=new Map(); this.lastSpeak=0; this.penaltyUntil=0;
  }
  async load(){ const c=this.store?await this.store.get('proactive',null):null; if(c) this.cfg={...this.cfg,...c,quiet:{...this.cfg.quiet,...(c.quiet||{})}}; this.tokens=this.cap(); this.tAt=this.now(); }
  async save(){ if(this.store) await this.store.set('proactive',this.cfg); }
  get level(){ return LEVELS[this.cfg.level]||LEVELS.normal; }
  pen(){ return this.now()<this.penaltyUntil?.5:1; }
  rate(){ return this.level.perHour*this.pen(); }                       // tokens refilled per hour
  cap(){ return Math.max(1,Math.ceil(this.level.perHour/3)*this.pen()); } // burst size: a third of the hourly rate, so it never machine-guns
  refill(){ const t=this.now(); this.tokens=Math.min(this.cap(),this.tokens+(t-this.tAt)/3600000*this.rate()); this.tAt=t; }
  dndActive(){ return this.cfg.dndUntil>this.now(); }
  async setDnd(minutes){ this.cfg.dndUntil=minutes>0?this.now()+minutes*60000:0; await this.save(); }
  async setLevel(l){ if(LEVELS[l]){ this.cfg.level=l; this.refill(); this.tokens=this.cap(); await this.save(); } }
  async setQuiet(q){ this.cfg.quiet={...this.cfg.quiet,...q}; await this.save(); }
  async setAiChatter(v){ this.cfg.aiChatter=!!v; await this.save(); }
  get chatter(){ return this.cfg.aiChatter===true; }
  inQuietHours(d=new Date(this.now())){
    const q=this.cfg.quiet; if(!q.on) return false; const m=d.getHours()*60+d.getMinutes(), a=toMin(q.from), b=toMin(q.to);
    return a===b?false:a<b?(m>=a&&m<b):(m>=a||m<b);
  }
  backOff(ms=2*3600000){ this.penaltyUntil=this.now()+ms; this.tokens=Math.min(this.tokens,this.cap()); } // user keeps ignoring us: halve the budget for a while
  // ev: {key, pri=1, cd=0 (ms per key), emote=false (allow a silent face reaction when speech is suppressed)}
  // -> {action:'speak'|'emote'|'drop', reason}
  decide(ev){
    const t=this.now(), pri=ev.pri??1, key=ev.key||'misc'; this.refill();
    const mute=why=>({action:ev.emote||pri>=2?'emote':'drop',reason:why});
    if(pri>=3){ if(this.dndActive()) return {action:'emote',reason:'dnd'}; this.lastSpeak=t; this.last.set(key,t); return {action:'speak',reason:'critical'}; }
    if(this.dndActive()) return mute('dnd');
    if(this.inQuietHours()) return mute('quiet-hours');
    if(t-(this.last.get(key)??-Infinity)<(ev.cd||0)) return {action:'drop',reason:'cooldown'};
    if(pri<this.level.minPri) return mute('activity-level');
    if(t-this.lastSpeak<45000) return mute('min-gap');
    const need=pri>=2?1:pri===1?2:3; if(this.tokens<need) return mute('budget');
    this.tokens-=1; this.lastSpeak=t; this.last.set(key,t); return {action:'speak',reason:'ok'};
  }
  state(){ this.refill(); return {level:this.cfg.level,dnd:this.dndActive(),quiet:this.inQuietHours(),tokens:+this.tokens.toFixed(1),cap:this.cap(),perHour:this.rate()}; }
}
