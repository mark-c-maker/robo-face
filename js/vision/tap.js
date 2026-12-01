// VisionTap: one shared view of what the camera models produced on the latest frame, so v5 features (scene tracker, gesture games,
// teach-an-object, printer-free gaze...) reuse the SAME MediaPipe models v4 already runs instead of loading duplicates.
// boot.js calls tap.attach(vision) after vision.start(); it wraps the two detector calls without changing their results.
//   tap.dets     [{label,score,box:{x,y,w,h}}]    pixels of tap.frame
//   tap.hands    [[{x,y,z} x21], ...]             normalized 0..1 (MediaPipe hand landmarks; x is NOT mirrored)
//   tap.gesture  {name,score}|null                 top canned gesture ('None' is reported as null)
//   tap.frame    {w,h}   tap.ts  ms (Date.now())   tap.video  the <video> element
//   tap.on(fn)   fn(tap) after every processed frame; returns an unsubscribe function
//   tap.grab({x,y,w,h}=whole frame, {w:outW,h:outH}) -> ImageData of the current frame region (null if no camera / not ready)
export class VisionTap{
  constructor({now=Date.now}={}){ this.now=now; this.dets=[]; this.hands=[]; this.gesture=null; this.frame={w:480,h:360}; this.ts=0; this.video=null; this.subs=new Set(); this._c=null; }
  on(fn){ this.subs.add(fn); return ()=>this.subs.delete(fn); }
  get live(){ return !!this.video&&this.now()-this.ts<3000; }
  // feeders (also used directly by tests)
  feedDets(dets,frame){ this.dets=dets; if(frame) this.frame=frame; this.ts=this.now(); for(const f of [...this.subs]){ try{ f(this); }catch(e){ console.warn('[tap]',e); } } }
  feedHands(res){
    this.hands=(res?.landmarks||res?.handLandmarks||[]).map(h=>h.map(p=>({x:p.x,y:p.y,z:p.z||0})));
    const g=res?.gestures?.[0]?.[0]; this.gesture=g&&g.categoryName&&g.categoryName!=='None'?{name:g.categoryName,score:g.score??0}:null;
  }
  attach(vision){
    this.video=vision.v||null;
    const od=vision.od, gr=vision.gr;
    if(gr&&!gr.__tapped){ const f=gr.recognizeForVideo.bind(gr); gr.recognizeForVideo=(v,ts)=>{ const r=f(v,ts); try{ this.feedHands(r); }catch(e){ console.warn('[tap] hands',e); } return r; }; gr.__tapped=true; }
    if(od&&!od.__tapped){ const f=od.detectForVideo.bind(od); od.detectForVideo=(v,ts)=>{ const r=f(v,ts); try{
        this.feedDets((r.detections||[]).map(d=>({label:d.categories?.[0]?.categoryName,score:d.categories?.[0]?.score??0,box:{x:d.boundingBox?.originX,y:d.boundingBox?.originY,w:d.boundingBox?.width,h:d.boundingBox?.height}})),{w:v.videoWidth||480,h:v.videoHeight||360});
      }catch(e){ console.warn('[tap] dets',e); } return r; }; od.__tapped=true; }
    return this;
  }
  // hand bounding box in frame pixels (union of all hands), or null
  handBox(pad=0){ if(!this.hands.length) return null; const {w,h}=this.frame; let x0=1,y0=1,x1=0,y1=0; for(const hd of this.hands) for(const p of hd){ x0=Math.min(x0,p.x); y0=Math.min(y0,p.y); x1=Math.max(x1,p.x); y1=Math.max(y1,p.y); }
    const bw=(x1-x0)*w, bh=(y1-y0)*h, px=bw*pad, py=bh*pad; return clampBox({x:x0*w-px,y:y0*h-py,w:bw+2*px,h:bh+2*py},this.frame); }
  grab(box=null,out={w:64,h:48}){
    const v=this.video; if(!v||!v.videoWidth||typeof document==='undefined') return null;
    const b=clampBox(box||{x:0,y:0,w:v.videoWidth,h:v.videoHeight},{w:v.videoWidth,h:v.videoHeight}); if(b.w<2||b.h<2) return null;
    const c=this._c||(this._c=document.createElement('canvas').getContext('2d',{willReadFrequently:true})); c.canvas.width=out.w; c.canvas.height=out.h;
    try{ c.drawImage(v,b.x,b.y,b.w,b.h,0,0,out.w,out.h); return c.getImageData(0,0,out.w,out.h); }catch{ return null; }
  }
}
export const clampBox=(b,f)=>{ const x=Math.max(0,b.x), y=Math.max(0,b.y); return {x,y,w:Math.max(0,Math.min(f.w,b.x+b.w)-x),h:Math.max(0,Math.min(f.h,b.y+b.h)-y)}; };
