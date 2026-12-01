// Always-on recognition (wake word + conversation) and male-voice TTS. Chrome on Android over HTTPS.
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
const ERR={'not-allowed':'Mic blocked. Allow the microphone for this site in Chrome settings.','service-not-allowed':'Mic blocked. Allow the microphone for this site in Chrome settings.','audio-capture':'No microphone found.'};
const M=/\bmale\b|guy|david|mark|daniel|james|george|ryan|eric|roger|brian|andrew|christopher|steffan|davis|jason|tony|jacob|aaron|thomas|fred|alex|oliver|arthur|ronan|liam|william|en-us-x-(iol|iom|tpd)|en-gb-x-(gbb|gbd|rjs|fis)|en-au-x-(aub|aud)/i;
const F=/female|zira|samantha|susan|jenny|aria|sara|emma|libby|sonia|hazel|karen|moira|tessa|victoria|allison|ava|nicole|amy|joanna|salli|kimberly|ivy|kendra/i;
// emotion -> [rate, pitch]
const STYLE={joy:[1.1,1],happy:[1.03,.97],sad:[.88,.8],angry:[1.08,.82],surprise:[1.12,1.05],curious:[1,1],mischief:[1,.88],love:[.95,.93],sleepy:[.82,.82],annoyed:[1,.86],wink:[1.03,.95]};
export class Voice{
  constructor(){ this.on=false; this.speaking=false; this.cb=()=>{}; this.onerr=()=>{}; }
  static problem(){ return !isSecureContext?'Needs HTTPS. Open the GitHub Pages URL.':!SR?'Speech recognition unsupported. Use Chrome on Android.':''; }
  start(){ if(this.on) return; this.on=true; this.spawn(); }
  stop(){ this.on=false; try{ this.rec?.abort(); }catch{} speechSynthesis.cancel(); }
  spawn(){
    if(!this.on) return; const r=this.rec=new SR(); r.lang=navigator.language||'en-US'; r.continuous=true; r.interimResults=true;
    r.onresult=e=>{ for(let i=e.resultIndex;i<e.results.length;i++) this.cb(e.results[i][0].transcript.trim(),e.results[i].isFinal); };
    r.onerror=e=>{ if(ERR[e.error]){ this.on=false; this.onerr(ERR[e.error]); } };
    r.onend=()=>setTimeout(()=>this.spawn(),300); // Chrome ends sessions on its own; restart
    try{ r.start(); }catch{ setTimeout(()=>this.spawn(),800); }
  }
  unlock(){ if(this._u) return; this._u=1; const u=new SpeechSynthesisUtterance(' '); u.volume=0; speechSynthesis.speak(u); }
  pick(){
    const vs=speechSynthesis.getVoices(), want=localStorage.voice, lang=navigator.language||'en-US';
    if(want){ const v=vs.find(v=>v.name===want); if(v) return v; }
    const id=v=>v.name+' '+v.voiceURI, sc=v=>(M.test(id(v))?6:0)-(F.test(id(v))?8:0)+(/neural|natural|online|network/i.test(id(v))?3:0)+(v.lang===lang?1:0);
    return vs.filter(v=>v.lang.startsWith(lang.slice(0,2))).sort((a,b)=>sc(b)-sc(a))[0];
  }
  speak(text,mood){
    return new Promise(res=>{
      const u=new SpeechSynthesisUtterance(text.replace(/\blooi\b/gi,'Louie').replace(/[*_#`]/g,'')); // say it LOO-ee
      const v=this.pick(); if(v){ u.voice=v; u.lang=v.lang; }
      [u.rate,u.pitch]=STYLE[mood]||[1,.92]; const k=this.styleFn?.(mood); if(k){ u.rate*=k.rate||1; u.pitch*=k.pitch||1; } // v5: personality (calmer in serious mode)
      const done=()=>{ clearTimeout(t); this.speaking=false; res(); }, t=setTimeout(done,Math.max(6000,text.length*120));
      u.onend=done; u.onerror=done; this.speaking=true; speechSynthesis.speak(u);
    });
  }
  stopSpeaking(){ speechSynthesis.cancel(); }
}
