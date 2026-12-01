// Animation registry. Two kinds of entries:
//  - MOVES: new choreographed timelines (keyframes of full face poses + gaze + particles + sound + hub command).
//  - legacy entries: the existing emoji-prop reactions (objects, gestures, scenes, AI props) migrated onto the same rules.
// Every entry has: pri (1-9, higher wins), cd (ms cooldown), dur (s), groups/excl (mutual exclusion), needs (awake|asleep|any), interruptible, whileTalking, ai (model may pick it by tag).
import {OBJ,GEST,SCENE,PRESET,EMO,ACT,FXD} from '../data.js';
import {LIB} from '../audio/sfx.js';
import {buildMoves2} from './moves2.js'; import {buildMoves3a} from './moves3a.js'; import {buildMoves3b} from './moves3b.js';
export const POSE_KEYS=['h','w','tilt','smile','y','droop','l','r','love','bob','shk','blush','mouth','c','k','gk'];
const CY=[120,220,255],GR=[125,255,200],AM=[255,200,100],PK=[255,170,200],YL=[255,210,90],RD=[255,70,70],BL=[130,150,255],PU=[190,110,255],LV=[255,100,150],GY=[110,150,190],WH=[230,245,255],OR=[255,160,80],SL=[70,100,130],MU=[200,200,140];
const P=o=>({h:1,w:1,tilt:0,smile:0,y:0,droop:0,l:1,r:1,love:0,bob:0,shk:0,blush:0,mouth:0,c:CY,...o});
const K=(t,pose,ex={})=>({t,pose:P(pose),...ex});
const D={sip:2.6,munch:2.8,hold:2.6,wave:2.2,pop:2,fly:3};
const DEF={cat:'move',pri:3,cd:20000,groups:[],excl:[],needs:'any',interruptible:true,whileTalking:true,ai:false,queue:false};
const circle=(n,r=1)=>Array.from({length:n},(_,i)=>[Math.cos(i/n*6.283)*r,Math.sin(i/n*6.283)*r*.7]);

export function buildMoves(){
  const M=new Map(), A=(id,cat,o)=>{ const kf=o.kf; const dur=o.dur||kf[kf.length-1].t+.8; M.set(id,{...DEF,id,tag:id,cat,...o,dur,kf}); };
  // ---------- emotions ----------
  A('laugh','emotion',{pri:4,cd:15000,ai:true,kf:[K(0,{h:.7,w:1.1,smile:.9,bob:.05,mouth:.6,c:YL,k:12},{snd:'laugh',fx:['sparkles',1.5]}),K(.6,{h:.62,w:1.12,smile:1,bob:.07,mouth:.7,tilt:-.1,c:YL}),K(1.3,{h:.66,w:1.1,smile:.95,bob:.06,mouth:.5,tilt:.1,c:YL}),K(1.9,{h:.8,smile:.7,bob:.03,mouth:.2,c:YL})],dur:2.4});
  A('giggle','emotion',{pri:3,cd:12000,ai:true,kf:[K(0,{h:.75,smile:.7,blush:.4,bob:.03,mouth:.3,c:PK,k:12},{snd:'giggle',g:[-.3,.3,1000]}),K(.5,{h:.7,smile:.8,blush:.5,bob:.04,mouth:.35,tilt:-.08,c:PK}),K(1.2,{h:.8,smile:.5,blush:.3,c:PK})],dur:1.8});
  A('cry','emotion',{pri:5,cd:20000,ai:true,groups:['sad'],excl:['consume'],kf:[K(0,{h:.8,tilt:-.55,droop:.1,y:.06,c:BL}),K(.4,{h:.7,tilt:-.6,droop:.2,y:.07,shk:.003,mouth:.15,c:BL},{fx:['tears',3.2],snd:'sob'}),K(1.8,{h:.68,tilt:-.62,droop:.22,y:.08,shk:.005,mouth:.25,c:BL},{snd:'sob'}),K(3,{h:.75,tilt:-.5,droop:.15,y:.06,shk:.002,c:BL})],dur:3.8});
  A('happycry','emotion',{pri:5,cd:20000,ai:true,groups:['sad'],excl:['consume'],kf:[K(0,{h:.75,smile:.9,tilt:-.2,blush:.3,bob:.02,c:PK},{fx:['tears',3],snd:'giggle'}),K(.8,{h:.7,smile:1,tilt:-.25,blush:.4,bob:.03,mouth:.3,shk:.002,c:PK}),K(2,{h:.75,smile:.9,tilt:-.2,blush:.35,bob:.02,c:PK},{snd:'sob'})],dur:3.2});
  A('blush','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.75,smile:.5,blush:1,y:.03,c:PK,k:7},{g:[-.7,.5,1800],snd:'chirp'}),K(1.2,{h:.7,smile:.6,blush:1,y:.04,c:PK})],dur:2.4});
  A('embarrassed','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.6,tilt:-.2,droop:.15,blush:.9,y:.05,c:PK},{g:[.8,.6,1600],fx:['sweat',2],snd:'oops'}),K(1.4,{h:.55,tilt:-.25,droop:.2,blush:1,y:.06,c:PK})],dur:2.8});
  A('startled','emotion',{pri:6,cd:4000,ai:true,kf:[K(0,{h:1.7,w:1.15,y:-.05,shk:.01,c:WH,k:35},{snd:'gasp',fx:['exclaim',1]}),K(.5,{h:1.55,w:1.1,shk:.004,c:WH,k:12}),K(1,{h:1.2,c:CY})],dur:1.4});
  A('gasp','emotion',{pri:4,cd:10000,ai:false,kf:[K(0,{h:1.6,w:1.1,c:WH,k:30,mouth:.5},{snd:'gasp'}),K(.8,{h:1.5,w:1.1,c:WH,mouth:.3})],dur:1.8});
  A('suspicious','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.5,tilt:.3,r:.75,c:AM,k:7},{g:[-.8,0,800]}),K(1,{h:.45,tilt:.33,l:.8,r:.55,c:AM},{g:[.8,0,800],snd:'hmm'}),K(2,{h:.5,tilt:.3,l:.75,r:.6,c:AM},{g:[-.5,.1,700]})],dur:3});
  A('confused','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:1.05,l:.8,r:1.25,tilt:-.1},{fx:['question',2.5],snd:'hmm'}),K(.9,{h:1.05,l:1.25,r:.8,tilt:.1},{g:[.5,-.3,800]}),K(1.8,{h:1.05,l:.85,r:1.2,tilt:-.1},{g:[-.5,-.3,800]})],dur:3});
  A('rage','emotion',{pri:6,cd:20000,ai:true,kf:[K(0,{h:.8,w:1.05,tilt:.6,shk:.014,c:RD,k:15},{snd:'growl',fx:['anger',2.5]}),K(1,{h:.75,w:1.08,tilt:.65,shk:.018,mouth:.3,bob:.02,c:RD}),K(2.2,{h:.8,tilt:.55,shk:.008,c:RD})],dur:2.8});
  A('huff','emotion',{pri:3,cd:12000,ai:true,kf:[K(0,{h:.65,tilt:.15,droop:.4,c:MU},{g:[.8,.2,1500],snd:'huff'}),K(1.1,{h:.6,tilt:.2,droop:.45,c:MU},{snd:'huff'})],dur:2.2});
  A('offended','emotion',{pri:4,cd:60000,ai:true,kf:[K(0,{h:.55,tilt:.2,droop:.3,y:.03,c:[200,170,200],k:6},{g:[.9,.1,2500],snd:'hmm'}),K(1.6,{h:.5,tilt:.25,droop:.35,y:.04,c:[200,170,200]},{snd:'huff'})],dur:3.2});
  A('grin','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.8,tilt:.3,smile:.5,l:1.1,r:.55,c:PU},{snd:'snicker'}),K(1,{h:.75,tilt:.35,smile:.6,l:1.1,r:.5,bob:.01,c:PU},{g:[.7,-.1,900]}),K(2,{h:.8,tilt:.3,smile:.5,l:1.1,r:.55,c:PU})],dur:2.6});
  A('scheming','emotion',{pri:3,cd:25000,kf:[K(0,{h:.6,tilt:.35,smile:.4,r:.6,c:PU},{g:[-.8,-.2,1000]}),K(1.1,{h:.58,tilt:.38,smile:.45,l:1.1,r:.55,c:PU},{g:[.8,-.2,1000],snd:'snicker'}),K(2.4,{h:.6,tilt:.35,smile:.4,r:.6,c:PU})],dur:3.4});
  A('proud','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.85,smile:.7,y:-.03,c:YL},{fx:['sparkles',2],snd:'sparkle'}),K(1.4,{h:.82,smile:.75,y:-.04,bob:.01,c:YL})],dur:2.4});
  A('disappointed','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.75,tilt:-.35,droop:.25,y:.05,c:BL,k:6},{snd:'sigh'}),K(1.5,{h:.7,tilt:-.4,droop:.3,y:.06,c:BL})],dur:2.8});
  A('worried','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:1.1,tilt:-.4,y:.02,c:BL},{fx:['sweat',2.4]}),K(.8,{h:1.1,tilt:-.45,l:1.15,r:.9,c:BL},{g:[-.6,.3,700]}),K(1.6,{h:1.1,tilt:-.4,l:.9,r:1.15,c:BL},{g:[.6,.3,700]})],dur:2.6});
  A('excited','emotion',{pri:4,cd:15000,ai:true,kf:[K(0,{h:1.15,w:1.1,smile:.7,bob:.06,c:YL,k:14},{fx:['stars',2.5],snd:'tada'}),K(.8,{h:1.1,w:1.1,smile:.8,bob:.08,tilt:-.1,c:YL}),K(1.6,{h:1.15,w:1.1,smile:.75,bob:.07,tilt:.1,c:YL})],dur:2.8});
  A('celebrate','emotion',{pri:5,cd:20000,ai:true,kf:[K(0,{h:.85,smile:.9,bob:.07,c:YL,k:14},{fx:['confetti',3.5],snd:'fanfare'}),K(1,{h:.8,smile:1,bob:.09,tilt:.12,c:PK}),K(2,{h:.85,smile:1,bob:.09,tilt:-.12,c:YL}),K(3,{h:.9,smile:.9,bob:.05,c:YL})],dur:3.8});
  A('inlove','emotion',{pri:4,cd:20000,ai:true,kf:[K(0,{love:1,bob:.015,c:LV},{fx:['hearts',3.2],snd:'chirp'}),K(1.7,{love:1,bob:.02,blush:.5,c:LV})],dur:3.4});
  A('kiss','emotion',{pri:4,cd:20000,ai:true,kf:[K(0,{h:.9,smile:.4,l:.08,mouth:.2,blush:.5,c:PK},{snd:'kiss',prop:['😘','fly']}),K(.9,{h:.9,smile:.5,l:.08,blush:.6,c:PK},{fx:['hearts',2]})],dur:3});
  A('cheeky','emotion',{pri:3,cd:10000,ai:true,kf:[K(0,{h:.9,smile:.5,l:.08,c:AM},{snd:'chirp'}),K(.7,{h:.85,smile:.6,l:.08,c:AM})],dur:1.4});
  A('smug','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:.6,smile:.4,droop:.3,tilt:.1,l:.7,r:.7,c:AM},{snd:'snicker'}),K(1.3,{h:.58,smile:.45,droop:.32,tilt:.1,l:.7,r:.7,c:AM})],dur:2.6});
  A('triumph','emotion',{pri:5,cd:20000,kf:[K(0,{h:.8,smile:.9,tilt:.3,bob:.06,c:YL},{snd:'tada',fx:['stars',2.5],hub:'nod'}),K(1,{h:.75,smile:1,tilt:.35,bob:.08,c:YL}),K(2,{h:.8,smile:.9,tilt:.3,bob:.06,c:YL})],dur:3});
  A('relieved','emotion',{pri:3,cd:15000,kf:[K(0,{h:.7,droop:.2,smile:.5,y:.03,c:GR},{snd:'sigh',fx:['sparkles',2]}),K(1.3,{h:.8,smile:.6,c:GR})],dur:2.6});
  A('determined','emotion',{pri:3,cd:15000,kf:[K(0,{h:.65,tilt:.4,c:OR,k:8},{snd:'drum'}),K(1.2,{h:.6,tilt:.45,bob:.01,c:OR})],dur:2.8});
  A('awe','emotion',{pri:3,cd:15000,ai:true,kf:[K(0,{h:1.45,w:1.15,smile:.2,c:WH,k:8},{snd:'wow',fx:['sparkles',2.5]}),K(1.5,{h:1.4,w:1.15,smile:.3,c:WH})],dur:3});
  A('nervous','emotion',{pri:3,cd:15000,kf:[K(0,{h:1.15,tilt:-.3,shk:.004,c:BL},{g:[-.8,0,500],fx:['sweat',2]}),K(.9,{h:1.15,tilt:-.3,shk:.004,c:BL},{g:[.8,0,500]}),K(1.8,{h:1.15,tilt:-.3,shk:.004,c:BL},{g:[-.4,.2,500]})],dur:2.8});
  A('sulk','emotion',{pri:2,cd:60000,kf:[K(0,{h:.5,tilt:-.3,droop:.3,y:.06,c:[150,140,200]},{g:[.9,.5,3000]}),K(2,{h:.45,tilt:-.35,droop:.35,y:.07,c:[150,140,200]},{snd:'sigh'})],dur:4});
  A('boop','touch',{pri:5,cd:0,kf:[K(0,{h:1.3,w:1.05,c:WH,k:30},{snd:'pop'}),K(.4,{h:1.1,c:CY,k:12})],dur:1});
  A('ticklish','touch',{pri:5,cd:6000,kf:[K(0,{h:.6,smile:.9,blush:.4,shk:.008,mouth:.4,c:PK,k:20},{snd:'giggle'}),K(.7,{h:.6,smile:.9,blush:.5,shk:.01,tilt:.12,mouth:.4,c:PK}),K(1.4,{h:.6,smile:.9,blush:.5,shk:.01,tilt:-.12,mouth:.4,c:PK})],dur:2.4});
  A('flinch','touch',{pri:6,cd:3000,kf:[K(0,{h:.35,tilt:.1,y:.03,c:WH,k:40},{snd:'blip'}),K(.5,{h:1,c:CY,k:10})],dur:1.2});
  // ---------- attention / thinking ----------
  A('lookaround','attention',{pri:1,cd:8000,ai:true,groups:['idle'],kf:[K(0,{h:1.1},{g:[-1,0,900]}),K(1.1,{h:1.1},{g:[1,-.1,900]}),K(2.2,{h:1.15},{g:[0,-.6,900]}),K(3.3,{h:1.05},{g:[.3,.2,700]})],dur:4.4});
  A('peek','attention',{pri:2,cd:20000,kf:[K(0,{h:.4,droop:.35,k:7},{g:[.9,.2,800]}),K(.9,{h:.45,droop:.3},{g:[.9,.2,500]}),K(1.3,{h:1.25,w:1.05,k:16},{g:[0,0,600],snd:'blip'})],dur:2.6});
  A('doubletake','attention',{pri:3,cd:20000,ai:true,kf:[K(0,{h:1},{g:[.9,0,500]}),K(.6,{h:1},{g:[-1,0,350]}),K(1,{h:1.6,w:1.1,c:WH,k:30,gk:20},{g:[.9,0,700],snd:'gasp'})],dur:2.2});
  A('tilt','attention',{pri:2,cd:10000,groups:['idle'],kf:[K(0,{h:1.1,l:.85,r:1.2,tilt:-.1},{g:[.7,-.3,1500],snd:'hmm'}),K(1.2,{h:1.1,l:.8,r:1.25})],dur:2.4});
  A('ponder','attention',{pri:2,cd:15000,ai:true,kf:[K(0,{h:.6,tilt:.25,y:-.08,l:1.1,r:.8,c:AM},{g:[.7,-.6,2800],snd:'hmm'}),K(1.6,{h:.58,tilt:.22,y:-.08,l:1.1,r:.75,c:AM},{g:[-.5,-.7,1400]})],dur:3.2});
  A('daydream','attention',{pri:1,cd:60000,ai:true,groups:['idle'],kf:[K(0,{h:.7,smile:.3,droop:.15,bob:.006,c:[190,160,230],k:5},{g:[.6,-.6,4500],fx:['stars',4.5]}),K(2.5,{h:.65,smile:.35,droop:.2,bob:.008,c:[190,160,230]},{snd:'hum'})],dur:5});
  A('eureka','attention',{pri:4,cd:15000,ai:true,kf:[K(0,{h:1.4,w:1.1,y:-.04,c:YL,k:25},{snd:'ding',prop:['💡','pop'],fx:['sparkles',2]}),K(1,{h:1.2,smile:.5,c:YL})],dur:2.4});
  A('agree','attention',{pri:3,cd:3000,ai:true,kf:[K(0,{h:1,smile:.3,y:.04,c:GR},{hub:'nod'}),K(.3,{h:1,smile:.3,y:-.03,c:GR}),K(.6,{h:1,smile:.3,y:.04,c:GR}),K(.9,{h:1,smile:.3,y:-.02,c:GR})],dur:1.6});
  A('disagree','attention',{pri:3,cd:3000,ai:true,kf:[K(0,{h:.9,tilt:.15,c:AM},{hub:'shake',g:[-.8,0,300]}),K(.3,{h:.9,tilt:.15,c:AM},{g:[.8,0,300]}),K(.6,{h:.9,tilt:.15,c:AM},{g:[-.8,0,300]}),K(.9,{h:.9,tilt:.15,c:AM},{g:[.8,0,300]}),K(1.2,{h:1,c:CY},{g:[0,0,300]})],dur:1.6});
  A('shrug','attention',{pri:3,cd:8000,ai:true,kf:[K(0,{h:.8,tilt:-.2,y:.03},{g:[0,.4,400],snd:'hmm'}),K(.6,{h:.85,tilt:.2,y:-.02},{g:[0,-.1,300]}),K(1.4,{h:1})],dur:2.2});
  A('focus','attention',{pri:1,cd:120000,groups:['idle'],kf:[K(0,{h:.55,tilt:.08,c:[150,200,255],k:5},{g:[0,.4,3500]}),K(2.5,{h:.5,tilt:.08,c:[150,200,255]})],dur:4});
  A('deadpan','attention',{pri:2,cd:20000,kf:[K(0,{h:.5,c:[150,170,190]},{g:[0,0,2000]}),K(1.4,{h:.08,c:[150,170,190]}),K(1.7,{h:.5,c:[150,170,190]})],dur:2.2});
  A('peekaboo','attention',{pri:3,cd:30000,kf:[K(0,{h:.04,k:14}),K(1.3,{h:.04}),K(1.4,{h:1.5,w:1.1,smile:.5,c:YL,k:40},{snd:'tada',fx:['sparkles',1.5]}),K(2.4,{h:1,smile:.6,c:YL})],dur:3.4});
  A('wiggle','attention',{pri:2,cd:10000,kf:[K(0,{tilt:-.3,k:14}),K(.3,{tilt:.3,k:14}),K(.6,{tilt:-.3,k:14}),K(.9,{tilt:.3,k:14}),K(1.2,{tilt:0})],dur:1.6});
  // ---------- body / idle ----------
  A('yawn','body',{pri:2,cd:90000,ai:true,needs:'awake',groups:['idle'],kf:[K(0,{h:.7,droop:.2,c:GY,k:6}),K(.6,{h:.3,droop:.5,y:-.03,mouth:.95,c:GY,k:5},{snd:'yawn',fx:['zzz',2]}),K(2.1,{h:.35,droop:.5,mouth:.9,y:-.03,c:GY}),K(2.6,{h:.5,droop:.35,c:GY})],dur:3.4});
  A('stretch','body',{pri:2,cd:120000,ai:true,needs:'awake',groups:['idle'],kf:[K(0,{h:.12,y:.02,k:6}),K(.5,{h:.1,y:-.06,w:1.1,mouth:.5},{snd:'yawn'}),K(1.8,{h:.12,y:-.07,w:1.1,mouth:.5}),K(2.3,{h:1.1,k:10},{snd:'blip'})],dur:3.4});
  A('wakeup','body',{pri:6,cd:5000,kf:[K(0,{h:.16,y:.05,c:SL,k:3}),K(.8,{h:.4,droop:.4,c:GY,k:3}),K(1.4,{h:.15,droop:.2,c:GY,k:10}),K(1.9,{h:.7,droop:.2,k:5}),K(2.6,{h:1.15,k:8},{snd:'blip'})],dur:3.6});
  A('fallasleep','body',{pri:4,cd:5000,groups:['sleep'],excl:['consume'],end:'asleep',kf:[K(0,{h:.8,k:6}),K(.8,{h:.5,droop:.35,y:.03,c:GY,k:3}),K(1.8,{h:.3,droop:.5,y:.05,c:GY,k:4}),K(2.4,{h:.7,droop:.2,y:-.03,k:18}),K(3.2,{h:.35,droop:.5,y:.04,c:GY,k:3}),K(4.4,{h:.16,y:.05,c:SL,k:3},{fx:['zzz',3]})],dur:6});
  A('snore','body',{pri:1,cd:20000,needs:'asleep',groups:['sleep'],kf:[K(0,{h:.14,y:.05,bob:.006,c:SL,k:4},{fx:['zzz',4]}),K(.5,{h:.14,y:.055,bob:.012,c:SL},{snd:'snore'}),K(2.5,{h:.14,y:.05,bob:.008,c:SL})],dur:4.4});
  A('nodoff','body',{pri:2,cd:60000,needs:'awake',groups:['idle'],kf:[K(0,{h:.5,droop:.3,y:.02,c:GY,k:4}),K(.8,{h:.3,droop:.5,y:.07,c:GY,k:4}),K(1.4,{h:.7,droop:.2,y:-.02,k:20}),K(2.2,{h:.45,droop:.3,y:.03,c:GY,k:4})],dur:3.4});
  A('shiver','body',{pri:3,cd:20000,kf:[K(0,{h:.9,shk:.012,c:[150,200,255],k:14},{snd:'shiver',fx:['snow',2]}),K(1.6,{h:.9,shk:.004,c:[150,200,255]})],dur:2.2});
  const dz=circle(8,1);
  A('dizzy','body',{pri:3,cd:20000,kf:dz.map((g,i)=>K(i*.4,{l:i%2?.8:1.2,r:i%2?1.2:.8,tilt:i%2?.15:-.15,c:CY},{g:[g[0],g[1],450],...(i===0?{fx:['swirl',3]}:{})})),dur:3.4});
  A('sneeze','body',{pri:3,cd:60000,kf:[K(0,{h:.9},{g:[0,-.3,500]}),K(.3,{h:.5,w:1.05,y:-.03,k:10}),K(.6,{h:.2,tilt:.2,k:14},{snd:'sneeze'}),K(.85,{h:1.5,w:1.1,shk:.012,c:WH,k:40,mouth:.6}),K(1.3,{h:.9,k:9})],dur:2});
  A('hiccup','body',{pri:2,cd:60000,kf:[K(0,{h:1}),K(.4,{h:1.35,y:-.04,k:40},{snd:'hic'}),K(.65,{h:1,k:10}),K(1.2,{h:1.35,y:-.04,k:40},{snd:'hic'}),K(1.45,{h:1,k:10}),K(2.1,{h:1.3,y:-.04,k:40},{snd:'hic'}),K(2.3,{h:1,k:10})],dur:2.8});
  A('sigh','body',{pri:2,cd:30000,ai:true,kf:[K(0,{h:.85,droop:.15,y:.02,k:6}),K(.6,{h:.6,droop:.3,y:.05,k:5},{snd:'sigh'}),K(1.8,{h:.9,droop:.1,k:5})],dur:2.6});
  A('bored','body',{pri:1,cd:120000,groups:['idle'],kf:[K(0,{h:.55,droop:.35,c:GY,k:5},{g:[-.7,.3,1500],snd:'sigh'}),K(1.7,{h:.5,droop:.4,c:GY},{g:[.7,.2,1500]})],dur:3.4});
  A('whistle','body',{pri:2,cd:90000,ai:true,groups:['idle'],kf:[K(0,{h:.9,smile:.3,mouth:.2},{g:[.4,-.5,2500],snd:'whistle',fx:['notes',2.8]}),K(1,{h:.9,smile:.35,mouth:.22,bob:.01}),K(2,{h:.9,smile:.3,mouth:.2,bob:.01})],dur:3});
  A('hum','body',{pri:1,cd:120000,ai:true,groups:['idle'],kf:[K(0,{h:.8,smile:.5,bob:.015,c:PK},{fx:['notes',3.4],snd:'hum'}),K(1.8,{h:.78,smile:.55,bob:.02,c:PK})],dur:3.6});
  A('groove','dance',{pri:3,cd:10000,needs:'awake',groups:['dance'],kf:Array.from({length:10},(_,i)=>K(i*.5,{h:.85,smile:.8,bob:.05,tilt:i%2?.2:-.2,y:i%2?.02:-.02,c:i%2?YL:PK},i===0?{hub:'dance',fx:['notes',5]}:{})),dur:5.2});
  A('twirl','dance',{pri:3,cd:15000,needs:'awake',groups:['dance'],kf:circle(12,1).map((g,i)=>K(i*.33,{h:.8,smile:.8,bob:.05,c:i%2?YL:PK,gk:14},{g:[g[0],g[1],350],...(i===0?{hub:'spin',fx:['sparkles',3.5],snd:'whoosh'}:{})})),dur:4.2});
  // ---------- alerts / social ----------
  A('alarm','alert',{pri:9,cd:0,interruptible:false,whileTalking:true,kf:[K(0,{h:1.4,w:1.1,c:AM,k:30,shk:.006},{snd:'alarm',fx:['exclaim',3]}),K(.5,{h:1.4,w:1.1,c:WH,k:30,shk:.006}),K(1,{h:1.4,w:1.1,c:AM,k:30,shk:.006}),K(1.5,{h:1.4,w:1.1,c:WH,k:30,shk:.006},{snd:'alarm'}),K(2,{h:1.4,w:1.1,c:AM,k:30,shk:.006}),K(2.5,{h:1.4,w:1.1,c:WH,k:30,shk:.006}),K(3,{h:1.2,c:AM})],dur:3.6});
  A('hello','social',{pri:5,cd:8000,kf:[K(0,{h:1.1,smile:.7,bob:.02,c:YL,k:12},{snd:'hello',prop:['👋','wave'],fx:['sparkles',2]}),K(1.2,{h:.9,smile:.8,bob:.03,c:YL})],dur:2.6});
  A('goodbye','social',{pri:3,cd:8000,kf:[K(0,{h:.85,tilt:-.25,smile:.2,c:BL},{snd:'bye',prop:['👋','wave']}),K(1.4,{h:.8,tilt:-.3,c:BL})],dur:2.6});
  return M;
}

export function buildRegistry(){
  const reg=new Map(), byTag=new Map();
  for(const [id,d] of buildMoves()){ reg.set(id,d); byTag.set(d.tag,id); }
  for(const [id,d] of [...buildMoves2(),...buildMoves3a(),...buildMoves3b()]){ if(reg.has(id)||byTag.has(d.tag)){ console.warn('[registry] v5 move skipped (name taken):',id); continue; } reg.set(id,d); byTag.set(d.tag,id); }
  const L=(id,cat,tag,[emo,glyph,motion,fx],o)=>{ reg.set(id,{...DEF,id,tag,cat,legacy:[emo,glyph,motion,fx||null],dur:D[motion]||2,groups:motion==='sip'||motion==='munch'?['consume']:[],whileTalking:false,...o,kf:[]}); };
  for(const [k,v] of OBJ) L('obj.'+k,'object',null,v,{pri:3,cd:25000});
  for(const [k,v] of GEST) L('gest.'+k,'gesture',null,v,{pri:6,cd:25000});
  for(const [k,v] of Object.entries(SCENE)) L('scene.'+k,'scene',null,v,{pri:5,cd:25000});
  for(const [k,v] of PRESET){ L('prop.'+k,'prop',k,v,{pri:4,cd:3000,ai:true,whileTalking:true}); byTag.set(k,'prop.'+k); }
  return {
    get:id=>reg.get(id), has:id=>reg.has(id), byTag:t=>byTag.get(t), all:()=>[...reg.values()],
    aiTags:()=>[...reg.values()].filter(d=>d.ai&&d.kf.length).map(d=>d.tag),
    stats(){ const a=[...reg.values()]; const moves=a.filter(d=>d.kf.length).length; return {total:a.length,moves,legacy:a.length-moves}; },
  };
}

// Returns a list of problems (empty = healthy). Run by the test-suite and on startup.
export function validateRegistry(reg){
  const errs=[], reserved=new Set([...EMO,...ACT,...Object.keys(FXD),...PRESET.keys()]);
  for(const d of reg.all()){
    if(d.kf.length){
      if(reserved.has(d.tag)) errs.push(`${d.id}: tag collides with emotion/action/effect/prop`);
      let prev=-1; for(const k of d.kf){
        if(k.t<prev) errs.push(`${d.id}: keyframes out of order`); prev=k.t;
        if(k.t>d.dur) errs.push(`${d.id}: keyframe at ${k.t}s past dur ${d.dur}s`);
        for(const key of Object.keys(k.pose)) if(!POSE_KEYS.includes(key)) errs.push(`${d.id}: bad pose key ${key}`);
        if(!Array.isArray(k.pose.c)||k.pose.c.length!==3) errs.push(`${d.id}: bad colour`);
        const fx=k.fx&&(Array.isArray(k.fx)?k.fx[0]:k.fx); if(fx&&!FXD[fx]) errs.push(`${d.id}: unknown fx ${fx}`);
        if(k.snd&&!LIB[k.snd]) errs.push(`${d.id}: unknown sound ${k.snd}`);
        if(k.prop&&!D[k.prop[1]]) errs.push(`${d.id}: unknown prop motion ${k.prop[1]}`);
      }
    }else if(d.legacy){ const [emo,,motion,fx]=d.legacy; if(!EMO.includes(emo)) errs.push(`${d.id}: bad emotion ${emo}`); if(!D[motion]) errs.push(`${d.id}: bad motion ${motion}`); if(fx&&!FXD[fx]) errs.push(`${d.id}: bad fx ${fx}`); }
    else errs.push(`${d.id}: no keyframes or legacy spec`);
  }
  return errs;
}
