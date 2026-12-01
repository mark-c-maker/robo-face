// Printer camera heuristics. Pure functions over small RGBA frames (96x72 by default): no DOM, no clock (callers pass ts), so tests feed synthetic frames.
// What this CAN'T do: tell a good print from a bad one. It only notices "something changed in a way worth a look", so every finding carries a
// modest confidence and wording that admits uncertainty. Lighting is handled by normalising each frame (z-scores / Weber contrast), so a lamp
// flickering or auto-exposure drifting doesn't look like the print changing.
export const FW=96; export const FH=72;
export const SENS={low:1.5,normal:1,high:.7};            // multiplies thresholds: high sensitivity = lower thresholds
export const MIN=60000;
const STALL_MIN={low:15,normal:10,high:6};               // minutes without motion while Moonraker says "printing"
export const clampRoi=r=>{
  const n=v=>Number.isFinite(+v)?Math.max(0,Math.min(1,+v)):0;
  let x=n(r?.x), y=n(r?.y), w=n(r?.w??1), h=n(r?.h??1);
  w=Math.max(.1,Math.min(1,w)); h=Math.max(.1,Math.min(1,h)); x=Math.min(x,1-w); y=Math.min(y,1-h);   // keep the size, slide the box inside
  return {x:+x.toFixed(4),y:+y.toFixed(4),w:+w.toFixed(4),h:+h.toFixed(4)};
};
// Per-frame numbers. img = {data:Uint8ClampedArray RGBA, width, height} (an ImageData or a plain object).
export function features(img,roi={x:0,y:0,w:1,h:1}){
  const {data,width:w,height:h}=img, n=w*h, gray=new Float32Array(n); let sum=0,sum2=0,sat=0;
  for(let i=0,p=0;i<n;i++,p+=4){ const r=data[p],g=data[p+1],b=data[p+2], y=.299*r+.587*g+.114*b, mx=Math.max(r,g,b), mn=Math.min(r,g,b);
    gray[i]=y; sum+=y; sum2+=y*y; sat+=mx?(mx-mn)/mx:0; }
  const mean=sum/n, contrast=Math.sqrt(Math.max(0,sum2/n-mean*mean));
  const R=clampRoi(roi), x0=Math.floor(R.x*w), y0=Math.floor(R.y*h), x1=Math.max(x0+3,Math.min(w,Math.ceil((R.x+R.w)*w))), y1=Math.max(y0+3,Math.min(h,Math.ceil((R.y+R.h)*h)));
  const rw=x1-x0, rh=y1-y0, z=new Float32Array(rw*rh); let rs=0,rs2=0;
  for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){ const v=gray[y*w+x]; rs+=v; rs2+=v*v; }
  const rn=rw*rh, rmean=rs/rn, rstd=Math.sqrt(Math.max(0,rs2/rn-rmean*rmean)), sd=Math.max(rstd,10);
  for(let y=y0,k=0;y<y1;y++) for(let x=x0;x<x1;x++,k++) z[k]=(gray[y*w+x]-rmean)/sd;     // gain/offset-free picture of the ROI
  // edge density: share of ROI pixels whose local gradient is large RELATIVE to brightness (Weber), so dimmer/brighter light doesn't change it
  let edges=0; const wb=Math.max(rmean,20);
  for(let y=y0;y<y1-1;y++) for(let x=x0;x<x1-1;x++){ const v=gray[y*w+x]; if((Math.abs(gray[y*w+x+1]-v)+Math.abs(gray[(y+1)*w+x]-v))/wb>.18) edges++; }
  return {w,h,gray,mean,contrast,sat:sat/n,roi:R,rw,rh,z,rmean,rstd,edge:edges/((rw-1)*(rh-1))};
}
// share of ROI pixels that changed by more than `t` (in z units) between two feature sets
export const changed=(a,b,t=.6)=>{ if(!a||!b||a.z.length!==b.z.length) return 1; let c=0; for(let i=0;i<a.z.length;i++) if(Math.abs(a.z[i]-b.z[i])>t) c++; return c/a.z.length; };
// raw mean absolute difference over the whole picture: exactly ~0 only when the camera keeps sending the SAME image (real sensors always have noise)
export const rawDiff=(a,b)=>{ if(!a||!b||a.gray.length!==b.gray.length) return 255; let s=0; for(let i=0;i<a.gray.length;i++) s+=Math.abs(a.gray[i]-b.gray[i]); return s/a.gray.length; };
const ema=(o,v,k)=>o==null?v:o+(v-o)*k;

const MSG={
  dark:'The printer camera picture is almost black. The light may be off, or the camera lost its view.',
  frozen:m=>`The printer camera picture hasn't changed at all for about ${m} minutes. The camera feed may be frozen, so I can't really see the printer.`,
  stall:m=>`Your printer says it's printing, but I haven't seen anything move for about ${m} minutes. It might be stuck, or the camera can't see the moving parts. Please take a look.`,
  changed:'Your print looks unusual. I think something may have detached or moved, but I can\'t confirm it.',
  spaghetti:'Your print looks unusual. The area around it got messy-looking much faster than normal, which can mean stringy "spaghetti", but I can\'t confirm it.',
  smoke:'The printer camera picture suddenly went hazy and washed out. That could possibly be smoke, or just fog on the lens or a light change. Please check the printer now.',
  finished:'The printer has been still for 5 minutes after moving. It looks finished, but I can\'t be sure.',
};
// Rolling analyser. push(img,ts,{printing,mr}) -> {m: metrics, found:[{kind,severity,confidence,message}]}
// printing: Moonraker says a print is running. mr: Moonraker is configured and answering (then the "looks finished?" guess is left to Moonraker).
export class PrintAnalyzer{
  constructor({sensitivity='normal',roi}={}){ this.sens=sensitivity; this.roi=clampRoi(roi||{}); this.reset(); }
  setRoi(r){ this.roi=clampRoi(r); this.reset(); }
  setSensitivity(s){ if(SENS[s]) this.sens=s; }
  reset(){ Object.assign(this,{prev:null,base:null,g:null,n:0,lastMotion:null,active:0,dark:0,frozen:0,frozenSince:null,dev:0,devN:null,haze:0,spag:0,edges:[],t0:null}); }
  push(img,ts,{printing=false,mr=false}={}){
    const s=SENS[this.sens]||1, f=features(img,this.roi), out=[], m={ts,n:++this.n,mean:+f.mean.toFixed(1),contrast:+f.contrast.toFixed(1),sat:+f.sat.toFixed(3),edge:+f.edge.toFixed(3),motion:0,dev:0};
    const P=this.prev, add=(kind,severity,confidence,message)=>out.push({kind,severity,confidence:+confidence.toFixed(2),message});
    if(this.t0==null){ this.t0=ts; this.lastMotion=ts; }
    // --- camera lost / dark ---
    if(f.mean<15&&f.contrast<8){ if(++this.dark===2) add('dark','warning',.7,MSG.dark); this.prev=f; return {m:{...m,dark:true},found:out}; }
    this.dark=0;
    // --- frozen feed: identical frames ---
    if(P&&rawDiff(P,f)<.15){ this.frozen++; this.frozenSince??=P.ts??ts; const mins=(ts-this.frozenSince)/MIN;
      if(this.frozen>=4&&mins>=2&&!this.frozenSaid){ this.frozenSaid=true; add('frozen','warning',.6,MSG.frozen(Math.round(mins))); }
      f.ts=ts; this.prev=f; return {m:{...m,frozen:true},found:out}; }   // nothing else is trustworthy on a frozen picture
    this.frozen=0; this.frozenSince=null; this.frozenSaid=false; f.ts=ts;
    // --- lighting jump: re-learn instead of alarming (lamp switched on/off, auto-exposure) ---
    const hazeLike=this.g&&f.mean>this.g.mean&&f.contrast<this.g.contrast*.8&&(this.g.sat<=.05||f.sat<this.g.sat*.8);
    if(this.g&&!hazeLike&&Math.abs(f.mean-this.g.mean)/Math.max(this.g.mean,20)>.3){
      this.base=Float32Array.from(f.z); this.g={mean:f.mean,contrast:f.contrast,sat:f.sat}; this.prev=f; this.haze=0; return {m:{...m,relit:true},found:out}; }
    // --- motion in the ROI ---
    const motion=P?changed(P,f):0; m.motion=+motion.toFixed(3);
    if(P&&motion>.008*s){ this.lastMotion=ts; this.active++; }
    const still=(ts-this.lastMotion)/MIN;
    // --- haze (possible smoke): contrast drops AND it brightens AND colour washes out, over several frames ---
    const G=this.g; let hazy=false;
    if(G&&this.n>3){ const cDrop=1-f.contrast/Math.max(G.contrast,1), bright=f.mean/Math.max(G.mean,1)-1, colour=G.sat>.05?1-f.sat/G.sat:null;
      hazy=cDrop>.35*s&&bright>.08*s&&(colour==null?cDrop>.5*s:colour>.3*s); }
    if(hazy){ if(++this.haze===3) add('smoke','critical',.35,MSG.smoke); } else this.haze=0;
    // --- sudden lasting change vs the rolling baseline (possible detachment / object moved) ---
    if(this.base&&!hazy){
      let c=0; for(let i=0;i<f.z.length;i++) if(Math.abs(f.z[i]-this.base[i])>.6) c++; const dev=c/f.z.length; m.dev=+dev.toFixed(3);
      const lim=Math.max(.12*s,(this.devN??0)*2.5+.05);         // adaptive: a bed-slinger always differs from its blurred average; only an outlier counts
      if(this.n>6&&dev>lim){ if(++this.dev===3){ add('changed','warning',.45,MSG.changed); this.base=Float32Array.from(f.z); this.dev=0; } }
      else { this.dev=0; this.devN=ema(this.devN,dev,.15); }
    }
    // --- edge density growing far faster than the print's own normal growth (possible spaghetti) ---
    this.edges.push({t:ts,e:f.edge}); while(this.edges.length>200) this.edges.shift();
    if(!hazy&&ts-this.t0>=6*MIN){ const back=[...this.edges].reverse().find(x=>x.t<=ts-3*MIN), first=this.edges[0];
      if(back&&back.t>first.t){ const jump=f.edge-back.e, rate=jump/((ts-back.t)/MIN), baseRate=Math.max(.004,(back.e-first.e)/((back.t-first.t)/MIN));
        if(jump>.1*s&&rate>4*baseRate){ if(++this.spag===2) add('spaghetti','warning',.4,MSG.spaghetti); } else this.spag=0; } }
    // --- stall: Moonraker says printing, camera sees nothing moving ---
    const sm=STALL_MIN[this.sens]||10;
    if(printing&&still>=sm&&!this.stallSaid){ this.stallSaid=true; add('stall','warning',.5,MSG.stall(Math.round(still))); }
    if(!printing||still<sm) this.stallSaid=false;
    // --- "looks finished?" only without Moonraker (Moonraker's own 'complete' is the strong signal) ---
    if(!mr&&this.active>=3&&still>=5){ add('finished','info',.3,MSG.finished); this.active=0; }
    // learn slowly while calm, so normal print growth becomes the new normal
    if(!hazy){ this.g={mean:ema(G?.mean,f.mean,.1),contrast:ema(G?.contrast,f.contrast,.1),sat:ema(G?.sat,f.sat,.1)};
      if(!this.base) this.base=Float32Array.from(f.z); else if(!this.dev) for(let i=0;i<f.z.length;i++) this.base[i]+=(f.z[i]-this.base[i])*.1; }
    this.prev=f; m.still=+still.toFixed(1); return {m,found:out};
  }
}
