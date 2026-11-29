// Mood + relationship engine. Pure state (no DOM, no AI): the app feeds it events and time; it answers with a mood label and a prompt line.
// The AI never edits this directly, so LOOI's mood is consistent and can't be talked into pretending.
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const DELTAS={ // valence, irritation, affection, energy
  speech:[.03,0,.004,0],praise:[.15,-.05,.01,.02],joke:[.15,0,.008,.02],greet:[.1,0,.005,.02],
  poke:[-.03,.12,0,0],poke_many:[-.1,.3,0,0],stroke:[.12,-.1,.01,0],scold:[-.2,.1,0,0],ignored:[-.05,.15,0,0],thumbs_down:[-.15,.05,0,0],
};
export class Mood{
  constructor({store=null,now=Date.now}={}){
    this.store=store; this.now=now;
    this.s={energy:.7,valence:.2,irritation:0,social:.3,affection:.2};
    this.rel={firstMet:0,chats:0,pokes:0,strokes:0,interests:{}};
    this.lastInteract=now(); this.lastTick=now(); this._saved=0;
  }
  async load(){
    const d=this.store?await this.store.get('persona',null):null;
    if(d){ Object.assign(this.s,d.s||{}); Object.assign(this.rel,d.rel||{}); }
    if(!this.rel.firstMet) this.rel.firstMet=this.now();
    this.lastInteract=this.now(); this.lastTick=this.now();
  }
  async save(){ if(this.store) await this.store.set('persona',{s:this.s,rel:this.rel}); this._saved=this.now(); }
  circadian(h){ return h<5?.1:h<7?.3:h<9?.6:h<20?.85:h<22?.6:.3; }
  tick(){
    const t=this.now(), dt=(t-this.lastTick)/1000; this.lastTick=t; if(dt<=0) return;
    const d=new Date(t), s=this.s;
    s.energy+=(this.circadian(d.getHours()+d.getMinutes()/60)-s.energy)*Math.min(1,dt/600);
    s.irritation=clamp(s.irritation-dt/900);
    s.valence+=(.15-s.valence)*Math.min(1,dt/900); s.valence=clamp(s.valence,-1,1);
    s.social=clamp(.3+Math.min(.6,(t-this.lastInteract)/3600000*.6));
    if(this.store&&t-this._saved>60000) this.save().catch(()=>{});
  }
  event(kind){
    const d=DELTAS[kind]; if(!d) return; const s=this.s;
    s.valence=clamp(s.valence+d[0],-1,1); s.irritation=clamp(s.irritation+d[1]); s.affection=clamp(s.affection+d[2]); s.energy=clamp(s.energy+d[3]);
    if(['speech','praise','joke','greet','stroke','poke','poke_many','scold'].includes(kind)) this.lastInteract=this.now();
    if(kind==='speech') this.rel.chats++; if(kind==='stroke') this.rel.strokes++; if(kind==='poke'||kind==='poke_many') this.rel.pokes++;
  }
  like(cat,n=1){ this.rel.interests[cat]=(this.rel.interests[cat]||0)+n; }
  interests(min=5){ return Object.entries(this.rel.interests).filter(([,n])=>n>=min).sort((a,b)=>b[1]-a[1]).slice(0,3).map(e=>e[0]); }
  get daysKnown(){ return Math.max(0,Math.floor((this.now()-(this.rel.firstMet||this.now()))/864e5)); }
  label(){
    const s=this.s;
    if(s.irritation>.55) return 'grumpy'; if(s.energy<.22) return 'sleepy'; if(s.valence>.5) return 'cheerful';
    if(s.valence<-.25) return 'down'; if(s.social>.8) return 'lonely'; return 'content';
  }
  energyLevel(){ return this.s.energy<.3?'low':this.s.energy<.65?'medium':'high'; }
  promptLine(){
    const bits=[`${this.label()}, energy ${this.energyLevel()}`];
    bits.push(this.daysKnown<1?'just met your owner today':`known your owner ${this.daysKnown} day${this.daysKnown===1?'':'s'}`);
    if(this.s.affection>.6) bits.push('fond of them'); const i=this.interests(); if(i.length) bits.push('into: '+i.join(', '));
    return bits.join('; ');
  }
}
