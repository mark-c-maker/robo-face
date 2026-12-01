// SceneTracker: event-based vision. Feed it the detector's boxes every frame; it keeps tracks (what is where, since when) and emits events only when something CHANGES.
// Pure logic, no camera or AI: the Groq model is never asked to describe frames. Frames never leave the phone.
export const CATS={drink:['cup','bottle','wine glass'],food:['banana','apple','sandwich','orange','broccoli','carrot','hot dog','pizza','donut','cake','bowl'],pet:['cat','dog','bird'],device:['cell phone','laptop','remote','keyboard','mouse','tv'],book:['book']};
const CAT=new Map(); for(const [c,l] of Object.entries(CATS)) for(const x of l) CAT.set(x,c);
export const catOf=l=>CAT.get(l)||(l==='person'?'person':'thing');
const D=(a,b)=>Math.hypot(a.cx-b.cx,a.cy-b.cy);
export class SceneTracker{
  constructor({now=Date.now,emit=()=>{},cfg={}}={}){
    this.now=now; this.emit_=emit; this.cfg={confirm:2,lostMs:3000,personLostMs:6000,matchDist:.3,moveThresh:.12,stillMs:4000,vanishMs:60000,heldArea:.14,minScore:.45,approachGain:1.35,reappearMs:15000,...cfg};
    this.tr=new Map(); this.ghosts=[]; this.nid=1; this.events=[]; this.people=0;
  }
  emit(type,o){ const e={type,t:this.now(),...o}; this.events.push(e); if(this.events.length>60) this.events.shift(); try{ this.emit_(e); }catch(err){ console.warn('[scene]',err); } }
  // dets: [{label,score,box:{x,y,w,h}}] in pixels of a frame {w,h}
  feed(dets,t=this.now(),frame={w:480,h:360}){
    const c=this.cfg, items=(dets||[]).filter(d=>d.score>=c.minScore&&d.box).map(d=>({label:d.label,cx:(d.box.x+d.box.w/2)/frame.w,cy:(d.box.y+d.box.h/2)/frame.h,area:(d.box.w*d.box.h)/(frame.w*frame.h),ht:d.box.h/frame.h}));
    // A gap in frames (camera stopped and restarted, hidden/throttled page): LOOI was blind, so nothing "just" vanished. Give every old track a fresh
    // grace window from now; one that is not seen again is dropped silently (see _miss), one that is keeps its age. Older ghosts are forgotten.
    if(this.lastFeed&&t-this.lastFeed>c.lostMs){ for(const tr of this.tr.values()){ tr.last=t; tr.stale=true; } this.ghosts=[]; }
    this.lastFeed=t;
    const used=new Set(), matched=new Set();
    for(const tr of [...this.tr.values()].sort((a,b)=>b.hits-a.hits)){ let best=-1,bd=c.matchDist; items.forEach((it,i)=>{ if(used.has(i)||it.label!==tr.label) return; const d=D(it,tr); if(d<bd){ bd=d; best=i; } }); if(best>=0){ used.add(best); matched.add(tr.id); this._update(tr,items[best],t); } }
    items.forEach((it,i)=>{ if(!used.has(i)) this._spawn(it,t); });
    for(const tr of [...this.tr.values()]) if(!matched.has(tr.id)&&tr.t0!==t) this._miss(tr,t);
    this.ghosts=this.ghosts.filter(g=>t-g.t<c.reappearMs); this._people(t);
  }
  _spawn(it,t){ // a lost track that comes back in about the same place is the same object (no new 'appear')
    const gi=this.ghosts.findIndex(g=>g.label===it.label&&D(g,it)<c2(this.cfg)); let tr;
    if(gi>=0){ tr=this.ghosts.splice(gi,1)[0].tr; tr.last=t; tr.miss=false; Object.assign(tr,{cx:it.cx,cy:it.cy,area:it.area,ht:it.ht}); this.tr.set(tr.id,tr); return; }
    tr={id:this.nid++,label:it.label,cat:catOf(it.label),cx:it.cx,cy:it.cy,area:it.area,ht:it.ht,first:t,t0:t,last:t,hits:1,present:false,anchor:{cx:it.cx,cy:it.cy,t},settled:false,moving:false,moveStill:0,held:false,hist:[[t,it.ht]],picked:false};
    this.tr.set(tr.id,tr);
  }
  _update(tr,it,t){
    const c=this.cfg; tr.hits++; tr.last=t; tr.miss=false; const prev={cx:tr.cx,cy:tr.cy}; Object.assign(tr,{cx:it.cx,cy:it.cy,area:it.area,ht:it.ht}); tr.t0=t;
    if(tr.stale){ tr.stale=false; if(D(tr,tr.anchor)>c.moveThresh){ tr.anchor={cx:tr.cx,cy:tr.cy,t}; tr.settled=false; tr.moving=false; tr.moveStill=0; tr.picked=false; } } // moved while blind: a fresh placement, not a 'pickup'
    if(!tr.present&&tr.hits>=c.confirm){ tr.present=true; tr.appeared=t; this.emit(tr.label==='person'?'person_enter':'appear',{id:tr.id,label:tr.label,cat:tr.cat,x:tr.cx,y:tr.cy}); }
    if(!tr.present||tr.label==='person') return;
    const disp=D(tr,tr.anchor);
    if(!tr.moving){
      if(disp>c.moveThresh){ const dwell=t-tr.anchor.t; if(tr.settled){ this.emit('pickup',{id:tr.id,label:tr.label,cat:tr.cat,dwellMs:dwell}); tr.picked=true; } tr.moving=true; tr.settled=false; tr.moveStill=0; tr.anchor={cx:tr.cx,cy:tr.cy,t}; }
      else if(disp>.04) tr.anchor={cx:tr.cx,cy:tr.cy,t};                                 // small drift: re-anchor, restart the stillness clock
      else if(!tr.settled&&t-tr.anchor.t>=c.stillMs) tr.settled=true;
    }else{
      if(D(tr,prev)<.02){ if(!tr.moveStill) tr.moveStill=t; if(t-tr.moveStill>=1000){ tr.moving=false; tr.anchor={cx:tr.cx,cy:tr.cy,t}; if(tr.picked){ this.emit('place',{id:tr.id,label:tr.label,cat:tr.cat,x:tr.cx,y:tr.cy}); tr.picked=false; } } }
      else{ tr.moveStill=0; tr.anchor={cx:tr.cx,cy:tr.cy,t}; }
    }
    if(!tr.held&&tr.area>=c.heldArea&&tr.cy>.2&&tr.cy<.8&&tr.hits>=3){ tr.held=true; this.emit('held_up',{id:tr.id,label:tr.label,cat:tr.cat}); } else if(tr.held&&tr.area<c.heldArea*.6) tr.held=false;
  }
  _miss(tr,t){ // a stale track (not seen since a gap in frames) changed while the camera was blind, not "just now": drop it silently
    const c=this.cfg, lost=tr.label==='person'?c.personLostMs:c.lostMs; if(t-tr.last<lost) return;
    this.tr.delete(tr.id); if(tr.stale||!tr.present) return; const dwell=t-(tr.appeared||tr.first), still=tr.settled&&!tr.picked&&t-tr.anchor.t>=c.vanishMs;
    if(tr.label==='person') return;                                                   // person_leave is decided by _people (all people gone)
    this.emit(still?'vanished':'disappear',{id:tr.id,label:tr.label,cat:tr.cat,dwellMs:dwell,afterPickup:tr.picked}); this.ghosts.push({tr,label:tr.label,cx:tr.cx,cy:tr.cy,t});
  }
  _people(t){
    const ps=[...this.tr.values()].filter(x=>x.label==='person'&&x.present), fresh=ps.filter(x=>!x.stale).length; const was=this.people;
    this.people=fresh||Math.min(ps.length,1);                                         // stale people (not re-seen since a gap) only hold off person_leave; they never make a 'group'
    for(const p of ps){ p.hist.push([t,p.ht]); while(p.hist.length&&t-p.hist[0][0]>2000) p.hist.shift(); const o=p.hist[0];
      if(!p.approaching&&p.ht>=.4&&o&&t-o[0]>=800&&p.ht/o[1]>=this.cfg.approachGain){ p.approaching=true; this.emit('approach',{id:p.id,x:p.cx}); } else if(p.approaching&&p.ht<.35) p.approaching=false; }
    if(was>0&&!ps.length) this.emit('person_leave',{});                              // tracks only vanish after personLostMs of absence, so this already waited
    if(fresh>=2&&was<2) this.emit('group',{count:fresh});
  }
  gaze(){ const ps=[...this.tr.values()].filter(x=>x.label==='person'&&x.present).sort((a,b)=>(!!a.stale-!!b.stale)||b.area-a.area); return ps[0]?{cx:ps[0].cx,cy:ps[0].cy}:null; }
  // short text for the AI prompt: what has been here a while vs what just showed up
  describe(t=this.now()){
    const ago=ms=>ms<90e3?'just now':ms<36e5?Math.round(ms/6e4)+' min':(ms/36e5).toFixed(ms<72e5?1:0)+' h';
    const xs=[...this.tr.values()].filter(x=>x.present&&x.label!=='person').sort((a,b)=>(a.appeared||0)-(b.appeared||0)).slice(0,6);
    const old=xs.filter(x=>t-x.appeared>=10*6e4).map(x=>`${x.label} (${ago(t-x.appeared)})`), fresh=xs.filter(x=>t-x.appeared<10*6e4).map(x=>`${x.label} (${ago(t-x.appeared)})`), held=xs.filter(x=>x.moving).map(x=>x.label);
    return [old.length&&`sitting here: ${old.join(', ')}`,fresh.length&&`new: ${fresh.join(', ')}`,held.length&&`being moved: ${held.join(', ')}`].filter(Boolean).join('; ');
  }
}
const c2=c=>c.matchDist;
