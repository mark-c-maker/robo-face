// Camera: MediaPipe gesture + object detection (runs on-device), light level, and a small "world memory".
const CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14', M='https://storage.googleapis.com/mediapipe-models/';
export class Vision{
  constructor(cb){ this.cb=cb; this.on=false; this.now=[]; this.gesture=''; this.light='normal'; this.cnt=new Map(); this.miss=new Map(); this.st=new Set();
    this.world=JSON.parse(localStorage.world||'{}'); this.personAt=0; this.left=false; this.dk=0; this.br=0; this.crowd=false; }
  async start(){
    const {FilesetResolver,GestureRecognizer,ObjectDetector}=await import(CDN+'/vision_bundle.mjs'), fs=await FilesetResolver.forVisionTasks(CDN+'/wasm');
    const mk=async(C,path,o)=>{ for(const d of ['GPU','CPU']){ try{ return await C.createFromOptions(fs,{baseOptions:{modelAssetPath:M+path,delegate:d},runningMode:'VIDEO',...o}); }catch(e){ if(d==='CPU') throw e; } } };
    this.gr=await mk(GestureRecognizer,'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',{numHands:1});
    this.od=await mk(ObjectDetector,'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',{scoreThreshold:.45,maxResults:8});
    this.v=document.createElement('video'); this.v.playsInline=true; this.v.muted=true;
    this.v.srcObject=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:480,height:360},audio:false}); await this.v.play();
    this.on=true; this.loop();
  }
  stop(){ this.on=false; this.v?.srcObject?.getTracks().forEach(t=>t.stop()); this.now=[]; this.gesture=''; }
  describe(){ const fam=Object.entries(this.world).filter(([k,v])=>v.n>=3&&k!=='person').sort((a,b)=>b[1].n-a[1].n).slice(0,5).map(e=>e[0]);
    return `sees ${this.now.join(', ')||'nothing notable'}${this.gesture?`; hand: ${this.gesture}`:''}; light ${this.light}${fam.length?`; familiar around here: ${fam.join(', ')}`:''}`; }
  loop=()=>{
    if(!this.on) return;
    try{
      const ts=performance.now(), g=this.gr.recognizeForVideo(this.v,ts).gestures?.[0]?.[0], o=this.od.detectForVideo(this.v,ts).detections, n=Date.now();
      const gest=g&&g.score>.6&&g.categoryName!=='None'?g.categoryName:''; if(gest&&gest!==this.gesture) this.cb({type:'gesture',name:gest}); this.gesture=gest;
      const names=o.map(d=>d.categories[0].categoryName), labels=new Set(names), np=names.filter(x=>x==='person').length;
      for(const l of labels){ this.miss.set(l,0); const c=(this.cnt.get(l)||0)+1; this.cnt.set(l,c);
        if(c>=2&&!this.st.has(l)){ this.st.add(l); if(l!=='person'){ const w=this.world[l]||(this.world[l]={n:0,last:0}); if(n-w.last>30000) w.n++; w.last=n;
          localStorage.world=JSON.stringify(this.world); this.cb({type:'object',label:l,first:w.n===1}); } } }
      for(const l of [...this.st]) if(!labels.has(l)){ const m=(this.miss.get(l)||0)+1; this.miss.set(l,m); if(m>=4){ this.st.delete(l); this.cnt.delete(l); } }
      this.now=[...this.st];
      if(np){ if(n-this.personAt>20000) this.cb({type:'arrive'}); this.personAt=n; this.left=false;
        if(np>=2&&!this.crowd){ this.crowd=true; this.cb({type:'crowd'}); } if(np<2) this.crowd=false; }
      else if(this.personAt&&!this.left&&n-this.personAt>60000){ this.left=true; this.cb({type:'leave'}); }
      const c=this.lc||(this.lc=document.createElement('canvas').getContext('2d')); c.drawImage(this.v,0,0,16,12); const d=c.getImageData(0,0,16,12).data; let s=0;
      for(let i=0;i<d.length;i+=4) s+=d[i]*.3+d[i+1]*.6+d[i+2]*.1; const lum=s/192;
      this.light=lum<35?'dark':lum>210?'very bright':'normal'; this.dk=lum<35?this.dk+1:0; this.br=lum>210?this.br+1:0;
      if(this.dk===8) this.cb({type:'dark'}); if(this.br===8) this.cb({type:'bright'});
      this.cb({type:'tick'});
    }catch(e){ console.warn('[vision]',e); }
    setTimeout(this.loop,this.interval||280); // v5: battery saver / printer watch may slow this
  };
}
