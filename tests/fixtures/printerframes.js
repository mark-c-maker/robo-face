// Synthetic 96x72 printer-camera frames for tests/printer.test.js (no real camera needed).
// A textured, coloured bed, an orange part that grows, a dark toolhead, optional spaghetti strands, haze, lighting gain/offset and sensor noise.
export const rng=(seed=1)=>()=>{ seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
const hash=(x,y)=>{ let h=x*374761393+y*668265263; h=(h^(h>>>13))*1274126177; return ((h^(h>>>16))>>>0)/4294967296; };
export function frame({part=10,partX=36,partW=24,head=null,gain=1,offset=0,haze=0,spag=0,dark=false,noise=3,rand=Math.random,w=96,h=72}={}){
  const d=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    let r,g,b; const chk=((x>>3)+(y>>3))&1; r=70+chk*25; g=85+chk*25; b=120+chk*30;            // blue-grey textured bed
    if(y<20){ r=40; g=45; b=55; }                                                              // dark back wall
    if(x>=partX&&x<partX+partW&&y>=62-part&&y<62){ r=225; g=120; b=40; if((y&1)&&(x%3===0)){ r=200; g=105; b=35; } }  // part with layer lines
    if(spag>0&&x>=26&&x<70&&y>=30&&y<62&&hash(x,y)<spag){ r=250; g=160; b=70; }                // stringy strands
    if(head&&x>=head.x&&x<head.x+10&&y>=head.y&&y<head.y+8){ r=25; g=25; b=28; }               // toolhead
    const n=()=>noise?(rand()*2-1)*noise:0, f=v=>{ v=v*gain+offset; v=v*(1-haze)+215*haze; return dark?v*.03:v; };
    const p=(y*w+x)*4; d[p]=f(r)+n(); d[p+1]=f(g)+n(); d[p+2]=f(b)+n(); d[p+3]=255;
  }
  return {data:d,width:w,height:h};
}
