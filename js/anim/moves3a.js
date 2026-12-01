// v5 choreographed moves, set A: music, sports, mode switches, home lights. Same format as moves2.js (desc + trigger required);
// merged into the registry by registry.js after moves2 (skipped on an id/tag collision). Other features play these ids by name,
// so renaming one breaks a caller: add a new id instead. tests/moves3a.test.js checks each is distinct from every other move.
const CY=[120,220,255],GR=[125,255,200],AM=[255,200,100],PK=[255,170,200],YL=[255,210,90],RD=[255,70,70],BL=[130,150,255],PU=[190,110,255],LV=[255,100,150],GY=[110,150,190],WH=[230,245,255],OR=[255,160,80],SL=[70,100,130],GN=[110,230,100],IC=[170,230,255],MU=[200,200,140];
// new tints: team colours are lifted brighter than the real ones so they still read as glowing eyes on the black screen
const NV=[80,120,235],MG=[0,190,165],SV=[200,212,225],GD=[255,205,60],MA=[255,70,205],LM=[180,255,80],TL=[140,235,205],LB=[150,170,240],MO=[200,190,255],GS=[95,205,115],DR=[205,95,90],DU=[150,125,180],FL=[255,232,50],PW=[165,165,178];
const P=o=>({h:1,w:1,tilt:0,smile:0,y:0,droop:0,l:1,r:1,love:0,bob:0,shk:0,blush:0,mouth:0,c:CY,...o});
const K=(t,pose,ex={})=>({t,pose:P(pose),...ex});
const DEF={cat:'move',pri:3,cd:20000,groups:[],excl:[],needs:'any',interruptible:true,whileTalking:true,ai:false,queue:false};
const circle=(n,r=1)=>Array.from({length:n},(_,i)=>[Math.cos(i/n*6.283)*r,Math.sin(i/n*6.283)*r*.7]);
const RAINBOW=[RD,OR,YL,GN,CY,BL,PU,MA];
export function buildMoves3a(){
  const M=new Map(), A=(id,cat,desc,trigger,o)=>{ const kf=o.kf, dur=o.dur||kf[kf.length-1].t+.8; M.set(id,{...DEF,id,tag:id,cat,desc,trigger,...o,dur,kf}); };
  // Music dances are low priority (1-2) in the 'dance' group so any real reaction interrupts them; the quiet ones sit out while LOOI talks.
  const DN={needs:'awake',groups:['dance']};
  // ---------- music ----------
  A('beatbob','dance','Nods along to a steady beat: eyes squash on every downbeat and the glance shifts each bar.','music playing (beat detected)',{pri:2,cd:30000,...DN,whileTalking:false,
    kf:Array.from({length:10},(_,i)=>K(i*.46,{h:i%2?.82:.66,w:i%2?1:1.06,y:i%2?-.01:.035,smile:.45,c:TL,k:22},{...(i%4===0?{g:[i%8?-.35:.35,.15,500]}:{}),...(i===0?{fx:['notes',4.4]}:{})})),dur:4.8});
  A('headbang2','dance','Heavy slow-motion headbang: wind up, slam shut on each hit, then a dazed wobble seeing stars.','music playing (loud, heavy track)',{pri:2,cd:45000,...DN,
    kf:[...[0,1,2,3].flatMap(i=>[K(i*.6,{h:1.05,y:-.07,tilt:i%2?-.2:.2,mouth:.3,c:WH,k:10},i===0?{snd:'bass',hub:'nod'}:{}),K(i*.6+.22,{h:.3,y:.09,tilt:i%2?-.05:.05,droop:.2,mouth:.6,shk:.01,c:PU,k:55},{snd:'snare'})]),
      K(2.6,{h:.9,l:1.15,r:.8,tilt:.15,y:.02,c:WH,k:8},{fx:['stars',1.6],g:[.4,-.4,700]}),K(3.2,{h:.95,smile:.4,c:PU})],dur:3.6});
  const bar=[[0,.6],[-.75,.15],[.8,.15],[0,-.55]];   // a 4/4 conducting pattern: down, in, out, up
  A('conductor','dance','Conducts with a baton: the gaze traces a 4/4 beat pattern twice, then a blissful eyes-closed cut-off.','music playing (classical or orchestral track)',{pri:2,cd:60000,...DN,
    kf:[...Array.from({length:8},(_,i)=>{ const [x,y]=bar[i%4]; return K(i*.5,{h:.75,l:1.1,r:.85,tilt:x*.15,y:y*.03,smile:.3,c:GD,gk:16},{g:[x,y,300],...(i===0?{prop:['🪄','hold'],snd:'chime2',fx:['notes',4]}:{})}); }),
      K(4,{h:.25,smile:.75,y:-.03,c:GD,k:10},{snd:'ding',g:[0,-.2,500]})],dur:4.8});
  A('airguitar','dance','Shreds an air guitar: rock-face squint, vibrato wobble, three strums, then a wide-eyed fiery finale.','music playing (rock or guitar track)',{pri:2,cd:45000,...DN,
    kf:[K(0,{h:.35,tilt:.3,y:-.04,mouth:.5,c:OR,k:18},{prop:['🎸','hold'],snd:'beat',g:[.5,.4,400]}),K(.5,{h:.3,tilt:.35,y:-.05,mouth:.65,shk:.006,c:OR},{snd:'swoosh'}),K(1,{h:.35,tilt:.25,y:-.03,mouth:.5,c:YL},{snd:'swoosh'}),
      K(1.5,{h:.28,tilt:.4,y:-.06,mouth:.7,shk:.009,c:OR}),K(2.1,{h:.32,tilt:.3,y:-.04,mouth:.55,c:YL},{snd:'swoosh'}),K(2.7,{h:1.45,w:1.12,smile:.8,mouth:.6,y:-.05,c:YL,k:40},{snd:'roar',fx:['fire',1.8],g:[0,-.4,250]}),K(3.5,{h:1,smile:.6,c:OR})],dur:4.2});
  A('chillsway','dance','Lazy lidded drift: a barely-there sway, eyes half closed, gaze floating slowly upward. No sound.','music playing (slow or chill track)',{pri:1,cd:60000,...DN,whileTalking:false,
    kf:[K(0,{h:.45,droop:.35,smile:.35,tilt:-.12,c:LB,k:2,gk:2},{g:[-.3,-.2,2500]}),K(1.5,{h:.4,droop:.4,smile:.4,tilt:.12,y:.02,c:LB,k:2}),K(3,{h:.42,droop:.38,smile:.4,tilt:-.1,y:-.01,c:LB,k:2},{g:[.35,-.4,2500]}),K(4.5,{h:.45,droop:.35,smile:.45,tilt:.1,y:.015,c:LB,k:2})],dur:6});
  A('discospin','dance','Disco: the gaze spins a full circle through rainbow colours, then strikes the point-to-the-sky pose twice.','music playing (dance or disco track)',{pri:2,cd:45000,...DN,
    kf:[...circle(8,.9).map((g,i)=>K(i*.25,{h:.9,smile:.7,c:RAINBOW[i],k:30,gk:20},{g:[g[0],g[1],220],...(i===0?{hub:'spin',snd:'swoosh',fx:['stars',3]}:{})})),
      K(2.2,{h:1.1,tilt:-.35,smile:.8,y:-.04,l:1.2,r:.9,c:MA,k:35},{g:[.9,-.9,200],snd:'chime2'}),K(2.8,{h:.9,tilt:.2,smile:.7,y:.03,c:PU,k:35},{g:[-.6,.7,200]}),K(3.3,{h:1.1,tilt:-.35,smile:.85,y:-.04,l:1.2,r:.9,c:MA,k:35},{g:[.9,-.9,200]})],dur:4.2});
  A('songlove','music','Recognises a favourite song: eyes pop wide, melt into hearts and sway with notes and hearts.','music: a liked or saved track starts',{pri:3,cd:120000,
    kf:[K(0,{h:1.4,w:1.1,y:-.03,c:WH,k:35},{snd:'wow'}),K(.6,{love:1,tilt:-.2,blush:.4,c:LV,k:12},{fx:['hearts',3]}),K(1.6,{love:1,tilt:.2,blush:.5,bob:.012,c:PK},{fx:['notes',2.5],snd:'chirp'}),K(2.6,{love:1,tilt:-.18,blush:.5,bob:.012,c:LV}),K(3.4,{h:.8,smile:.8,blush:.3,c:PK})],dur:4.2});
  // not in the 'dance' group and pri 3, so it cuts straight into whatever dance was playing when the music stopped
  A('musicstop','music','Freezes mid-groove when the music cuts, then looks around puzzled as its colour drains.','music: playback stopped or paused',{pri:3,cd:10000,
    kf:[K(0,{h:.85,tilt:.22,y:-.03,smile:.6,c:PK,k:60},{snd:'click'}),K(.7,{h:.84,tilt:.22,y:-.03,smile:.58,c:PK}),K(1,{h:1.15,l:1.2,r:.85,tilt:.05,c:GY,k:14},{g:[-.8,-.1,350],fx:['question',1.8],snd:'hmm'}),K(1.6,{h:1.1,l:.85,r:1.2,c:GY},{g:[.8,-.1,350]}),K(2.2,{h:.9,droop:.2,c:GY},{g:[0,.2,500]})],dur:2.8});
  A('drumroll','music','Drumroll: a rapid jitter of tiny bounces and snares building up, then a ding and wide eyes for the reveal.','before a big reveal (score check, quiz answer); manual',{pri:3,cd:20000,
    kf:[...Array.from({length:12},(_,i)=>K(i*.15,{h:.55+i*.03,y:i%2?.02:-.01,shk:.002+i*.0005,c:AM,k:50},i%2===0?{snd:'snare'}:{})),K(1.9,{h:1.5,w:1.12,smile:.6,c:YL,k:40},{snd:'ding',fx:['exclaim',1.2]}),K(2.5,{h:1.1,smile:.5,c:YL})],dur:3});
  A('crowdsurf','dance','Crowd surfing: tipped back and carried left to right on bumpy hands, grinning the whole way.','music: an energetic live or concert track; manual',{pri:2,cd:60000,...DN,
    kf:[K(0,{h:.7,tilt:-.45,y:-.02,smile:.9,c:PK,k:10,gk:3},{g:[-.9,-.4,1200],snd:'cheer',hub:'wiggle'}),K(.6,{h:.65,tilt:-.35,y:.04,smile:1,c:YL}),K(1.2,{h:.7,tilt:-.5,y:-.04,smile:.9,c:PK},{g:[-.2,-.6,1200]}),K(1.9,{h:.6,tilt:-.3,y:.05,smile:1,mouth:.3,c:YL},{fx:['hearts',2]}),
      K(2.6,{h:.7,tilt:-.45,y:-.03,smile:.9,c:PK},{g:[.6,-.5,1200]}),K(3.3,{h:.65,tilt:-.4,y:.04,smile:1,c:YL}),K(3.9,{h:.9,smile:.8,c:PK},{g:[.9,0,600]})],dur:4.6});
  A('encore','music','Begs for an encore: big pleading eyes and four rhythmic claps, then lights up when the music comes back.','music: playback resumes after a pause; manual',{pri:3,cd:60000,
    kf:[K(0,{h:1.3,w:1.05,l:1.1,r:1.1,tilt:-.15,y:.02,c:IC,k:12},{g:[0,-.5,600]}),...Array.from({length:4},(_,i)=>K(.5+i*.4,{h:1.25,tilt:-.15,y:i%2?.04:0,c:IC,k:40},{snd:'snare'})),K(2.2,{h:1.35,tilt:-.2,mouth:.2,c:IC},{snd:'hmm'}),
      K(2.8,{h:.75,smile:1,bob:.04,c:YL,k:30},{snd:'cheer',fx:['notes',1.8]}),K(3.6,{h:.9,smile:.8,c:YL})],dur:4.2});
  A('micdrop','music','Mic drop: smug half-lidded stare holding a mic, eyes follow it plummeting, a bass thud, totally unbothered.','after a winning comeback or a perfect answer; manual',{pri:4,cd:60000,
    kf:[K(0,{h:.45,droop:.3,smile:.45,tilt:.12,c:PU,k:10},{prop:['🎤','hold'],g:[0,0,400]}),K(1.2,{h:.45,droop:.3,smile:.5,tilt:.12,c:PU},{snd:'snicker'}),K(1.7,{h:.6,droop:.2,smile:.4,y:.03,c:PU,gk:25},{g:[0,1,150],snd:'whoosh'}),
      K(2,{h:.6,droop:.2,smile:.4,y:.03,shk:.01,c:PU,k:60},{snd:'bass'}),K(2.3,{h:.4,droop:.35,smile:.55,tilt:-.12,c:GD,k:10},{g:[.5,-.1,500]})],dur:3.2});
  A('lullaby','dance','Lullaby: a slow pendulum rock under falling stars, lids getting heavier with every swing.','music: a slow, quiet track late at night',{pri:1,cd:120000,...DN,whileTalking:false,
    kf:[K(0,{h:.6,tilt:-.3,smile:.4,y:.02,c:MO,k:2},{snd:'chime2',fx:['stars',5]}),K(1.4,{h:.5,tilt:.3,smile:.45,y:.01,droop:.1,c:MO,k:2}),K(2.8,{h:.4,tilt:-.28,smile:.45,y:.03,droop:.2,c:MO,k:2},{g:[0,.3,2500]}),K(4.2,{h:.3,tilt:.25,smile:.5,y:.04,droop:.3,c:SL,k:2}),K(5.4,{h:.25,smile:.5,y:.05,droop:.35,c:SL,k:2})],dur:6});
  const RV=[MA,LM,CY,PU,YL,MA,BL,LM], spots=[[.7,-.4],[-.7,-.3],[.5,.4],[-.5,.3]];
  A('ravelights','dance','Rave strobes: hard-snapping neon colours, pulsing eyes and bass thumps, gaze jumping around the room.','music playing (electronic or fast track)',{pri:2,cd:45000,...DN,whileTalking:false,
    kf:[...Array.from({length:16},(_,i)=>K(i*.2,{h:i%2?.6:1.25,w:i%2?1.1:.95,c:RV[i%8],k:70},{...(i%3===0?{snd:'bass'}:{}),...(i%4===0?{g:[...spots[i/4],250]}:{})})),K(3.3,{h:1,smile:.5,c:MA})],dur:3.8});
  // ---------- sports (celebrations 5-6, a loss 4, nerves 3) ----------
  A('touchdown','sports','TOUCHDOWN: eyes shoot up tall like raised arms, horn and roar, confetti, then victory bounces.','sports: your team scores a touchdown',{pri:6,cd:10000,
    kf:[K(0,{h:.7,y:.05,c:WH,k:30},{snd:'horn'}),K(.4,{h:1.7,w:.75,y:-.08,smile:.6,c:YL,k:45},{fx:['confetti',4],snd:'roar',prop:['🏈','fly'],hub:'dance'}),K(1.4,{h:1.6,w:.78,y:-.07,smile:.8,c:WH}),
      K(2,{h:.8,w:1.1,smile:1,y:-.06,c:YL,k:30}),K(2.4,{h:.9,smile:1,y:.03,c:YL}),K(2.8,{h:.8,smile:1,y:-.06,c:GD},{snd:'cheer'}),K(3.2,{h:.9,smile:1,y:.03,c:GD}),K(3.6,{h:.8,smile:1,y:-.06,c:YL}),K(4.3,{h:.9,smile:.8,c:YL})],dur:5});
  A('fieldgoal_cheer','sports','Tracks the kick rising from the bottom of the screen to the top, squints, then eyes stand tall like goalposts: it is good!','sports: your team kicks a field goal',{pri:5,cd:10000,
    kf:[K(0,{h:1,c:GS},{g:[0,.9,200],snd:'boing'}),K(.3,{h:1.1,c:GS,gk:3},{g:[.1,-.9,1300],prop:['🏈','fly']}),K(1.5,{h:.4,tilt:.1,l:.9,r:.7,shk:.003,c:AM},{snd:'hmm'}),K(2.2,{h:1.6,w:.6,c:WH,k:40},{snd:'ding',g:[0,-.3,300]}),
      K(2.6,{h:1.3,w:.8,smile:.8,bob:.03,c:GD},{snd:'cheer',fx:['sparkles',2]}),K(3.6,{h:1,smile:.6,c:GD})],dur:4.2});
  A('safety_cheer','sports','Defensive slam: eyes lurch down for the tackle, a double-take, then two quick nods for two points.','sports: your team scores a safety',{pri:5,cd:10000,
    kf:[K(0,{h:.8,tilt:.3,y:-.04,c:GR,k:20},{g:[-.6,0,300]}),K(.35,{h:.4,w:1.2,y:.1,tilt:-.1,c:RD,k:60},{snd:'boing',g:[.2,.9,150]}),K(.9,{h:1.5,w:1.1,y:-.02,c:WH,k:30},{fx:['exclaim',1.2],snd:'gasp',g:[0,0,200]}),
      K(1.5,{h:1,smile:.8,y:.04,c:GR},{hub:'nod',snd:'tie'}),K(1.8,{h:1,smile:.8,y:-.03,c:GR}),K(2.1,{h:1,smile:.85,y:.04,c:GR}),K(2.4,{h:1.05,smile:.9,c:GR},{snd:'cheer'})],dur:3.2});
  A('score_cheer','sports','Points on the board: three springy hops with sparkles and a crowd cheer.','sports: your team scores (any other score)',{pri:5,cd:8000,
    kf:[K(0,{h:1.25,w:1.05,smile:.7,y:-.07,c:YL,k:28},{snd:'cheer',fx:['sparkles',2.4]}),K(.35,{h:.85,w:1.12,smile:.8,y:.03,c:YL,k:28}),K(.7,{h:1.25,smile:.8,y:-.07,c:GD,k:28}),K(1.05,{h:.85,w:1.12,smile:.8,y:.03,c:GD,k:28}),
      K(1.4,{h:1.25,smile:.9,y:-.07,c:YL,k:28},{g:[0,-.3,300]}),K(2.2,{h:1,smile:.7,c:YL})],dur:2.8});
  A('wearepennstate','sports','"WE ARE!" eyes swing left, wide and white; "PENN STATE!" swing right in blue with a bounce. Twice, then a proud nod.','sports: Penn State scores or wins',{pri:5,cd:20000,
    kf:[K(0,{h:1.35,w:1.08,mouth:.6,y:-.03,c:WH,k:30},{g:[-.85,-.2,250],snd:'horn'}),K(1,{h:1.1,smile:.9,mouth:.4,bob:.04,tilt:.15,c:NV,k:30},{g:[.85,-.2,250],snd:'roar'}),K(2.1,{h:1.35,w:1.08,mouth:.6,y:-.03,c:WH,k:30},{g:[-.85,-.2,250],snd:'horn'}),
      K(3.1,{h:1.1,smile:.9,mouth:.4,bob:.04,tilt:.15,c:NV,k:30},{g:[.85,-.2,250],snd:'roar',fx:['sparkles',2]}),K(4.2,{h:.9,smile:.8,y:.04,c:NV},{hub:'nod',g:[0,0,400]}),K(4.6,{h:.95,smile:.8,c:NV})],dur:5.4});
  A('flyeaglesfly','sports','An eagle soars by in midnight green: the gaze rides a wide swooping arc, then six quick E-A-G-L-E-S bops.','sports: the Eagles score or win',{pri:5,cd:20000,
    kf:[K(0,{h:.8,tilt:-.3,smile:.5,c:MG,k:12,gk:4},{prop:['🦅','fly'],snd:'whoosh',g:[-.9,.4,600]}),K(.8,{h:.9,tilt:-.1,smile:.6,y:-.04,c:SV},{g:[-.3,-.8,700]}),K(1.6,{h:.9,tilt:.25,smile:.7,y:-.05,c:MG},{g:[.6,-.6,700]}),K(2.4,{h:1,tilt:.3,smile:.7,c:MG},{g:[.9,.3,600],snd:'cheer'}),
      ...Array.from({length:6},(_,i)=>K(3+i*.3,{h:.85,smile:.9,y:i%2?-.02:.04,c:i%2?SV:MG,k:40},{snd:'tap',...(i===0?{g:[0,0,300]}:{})})),K(4.9,{h:1.2,smile:1,y:-.05,c:MG},{snd:'roar',fx:['confetti',2]})],dur:5.8});
  A('bigwin','sports','Final whistle and your team won: hoists a trophy to a fanfare, confetti, happy tears and fireworks.','sports: your team wins the game',{pri:6,cd:60000,
    kf:[K(0,{h:1.5,w:1.12,y:-.05,c:WH,k:35},{snd:'win',g:[0,-.3,400]}),K(.8,{h:.6,smile:1,bob:.06,y:-.03,c:GD,k:16},{prop:['🏆','hold'],fx:['confetti',4.5],snd:'fanfare',hub:'dance'}),K(2,{h:.55,smile:1,bob:.08,tilt:.15,c:YL}),
      K(2.8,{h:.5,smile:1,tilt:-.15,blush:.4,c:GD},{fx:['tears',2.2],snd:'cheer'}),K(4,{h:.6,smile:1,bob:.05,c:YL},{fx:['stars',1.8]}),K(5.2,{h:.8,smile:.8,c:GD})],dur:6});
  A('tough_loss','sports','Your team lost: colour drains, a slow sinking slump under a rain cloud, then a brave little smile.','sports: your team loses',{pri:4,cd:120000,
    kf:[K(0,{h:1,c:BL,k:6},{snd:'lose',g:[0,.2,1500]}),K(1,{h:.7,droop:.25,y:.04,tilt:-.15,c:GY,k:3},{fx:['rain',3]}),K(2.2,{h:.5,droop:.4,y:.08,tilt:-.25,c:SL,k:2},{g:[-.2,.8,2000]}),K(3.6,{h:.55,droop:.35,y:.07,c:SL},{snd:'sigh'}),K(4.4,{h:.7,smile:.3,droop:.15,y:.03,c:GY,k:5},{g:[0,0,800]})],dur:5.2});
  A('nailbiter','sports','Close-game jitters: trembling wide eyes dart between the game and you, one eye peeking, sweating.','sports: a one-score game late in the fourth quarter',{pri:3,cd:45000,
    kf:[K(0,{h:1.25,mouth:.1,shk:.006,c:AM,k:20},{fx:['sweat',3.4],g:[-.35,.15,250],snd:'tick'}),K(.6,{h:1.2,mouth:.15,shk:.006,c:AM},{g:[.35,.25,250]}),K(1.2,{h:.9,l:.35,r:1.2,tilt:-.15,shk:.004,c:BL},{g:[-.2,.1,400],snd:'tick'}),
      K(2,{h:1.25,mouth:.1,shk:.008,c:AM},{g:[.35,.15,250]}),K(2.6,{h:1.6,w:1.1,mouth:.4,c:WH,k:40},{snd:'gasp',g:[0,-.1,200]}),K(3.3,{h:1.1,shk:.004,c:AM})],dur:4});
  // the countdown sound beeps at 0 / .5 / 1 s and goes high at 1.5 s; the keyframes land on those beats
  A('kickoff_hype','sports','Kickoff: eyes narrow and focus on three countdown beeps, then blast wide with fire as the ball is booted.','sports: kickoff, the game is starting',{pri:4,cd:60000,
    kf:[K(0,{h:.5,tilt:.2,c:OR,k:20},{snd:'countdown',g:[0,.1,400]}),K(.5,{h:.45,tilt:.25,y:.02,c:OR}),K(1,{h:.4,tilt:.3,y:.03,c:RD}),K(1.5,{h:1.55,w:1.15,smile:.6,y:-.06,c:YL,k:50},{fx:['fire',1.8],hub:'wiggle',g:[0,-.7,200]}),
      K(2.3,{h:1.1,smile:.7,bob:.04,c:OR},{snd:'cheer'}),K(3.1,{h:1,smile:.5,c:OR})],dur:3.6});
  A('opp_scores','sports','The other team scores: a buzzer, an exasperated look to the ceiling, then a squinty huff.','sports: the opponent scores',{pri:4,cd:8000,
    kf:[K(0,{h:1.3,c:WH,k:30},{snd:'buzzer'}),K(.5,{h:.5,droop:.2,tilt:-.2,c:MU,k:8},{g:[-.4,-.9,700]}),K(1.4,{h:.35,droop:.35,tilt:.25,c:DR},{g:[.6,.3,500],snd:'huff',fx:['anger',1.2]}),K(2.2,{h:.7,droop:.2,c:MU})],dur:2.8});
  A('stadiumwave','sports','Does the stadium wave: the left eye rises then the right as the gaze sweeps across the crowd, twice.','sports: a big play or a lull in the game; manual',{pri:4,cd:30000,
    kf:[...[0,1].flatMap(j=>[K(j*1.5,{h:.9,c:SV,k:14},{g:[-.9,0,300],...(j===0?{snd:'roar'}:{})}),K(j*1.5+.4,{h:1,l:1.4,r:.8,y:-.04,smile:.5,c:YL,k:22},{g:[-.2,-.3,350]}),K(j*1.5+.8,{h:1,l:.8,r:1.4,y:-.04,smile:.6,c:YL,k:22},{g:[.6,-.3,350]}),K(j*1.5+1.15,{h:.85,y:.03,smile:.6,c:SV,k:18},{g:[.9,0,300]})]),
      K(3.2,{h:1,smile:.7,c:YL},{snd:'cheer'})],dur:3.8});
  A('chant','sports','"DE-FENSE!": two stomping drum beats and a pause, three times, eyes narrowing harder each round.','sports: the opponent has the ball on a key down',{pri:3,cd:40000,
    kf:[...[0,1,2].flatMap(j=>{ const h=.7-j*.1, c=j===2?RD:OR; return [K(j*1.2,{h,tilt:.2+j*.05,y:.05,mouth:.3,c,k:45},{snd:'drum',...(j===0?{g:[0,.1,300]}:{})}),K(j*1.2+.35,{h,tilt:-.1,y:.08,mouth:.4,c,k:45},{snd:'drum'}),K(j*1.2+.6,{h:h+.05,tilt:.1,y:-.02,c:OR,k:20})]; }),
      K(3.6,{h:.9,tilt:.1,c:OR})],dur:4.2});
  A('refwhistle','sports','Referee mode: two sharp whistle blasts, stern flat eyes flashing black-and-white stripes, a firm nod.','sports: a penalty or timeout is called',{pri:3,cd:20000,
    kf:[K(0,{h:.35,droop:.1,c:WH,k:40},{snd:'ref',g:[0,0,200]}),K(.25,{h:.35,droop:.1,c:GY,k:40}),K(.5,{h:.35,droop:.1,c:WH,k:40}),K(.75,{h:.35,droop:.1,c:GY,k:40}),K(1.2,{h:.4,y:.05,c:WH},{hub:'nod'}),K(1.6,{h:.4,y:-.02,c:WH}),K(2,{h:.9,c:CY})],dur:2.4});
  A('fistpump','sports','Three escalating fist pumps, eyes squeezing happier each time, capped with a level-up jingle.','AI tag [fistpump] for a personal win; sports: a big play',{pri:4,cd:15000,ai:true,
    kf:[K(0,{h:.8,smile:.4,y:.03,c:GR,k:30}),K(.3,{h:.6,smile:.6,y:-.03,c:GR,k:50},{snd:'beat'}),K(.6,{h:.8,smile:.6,y:.03,c:GR,k:30}),K(.9,{h:.5,smile:.8,y:-.06,c:LM,k:50},{snd:'beat'}),K(1.2,{h:.8,smile:.8,y:.03,c:LM,k:30}),
      K(1.5,{h:.35,smile:1,y:-.09,c:LM,k:55},{snd:'levelup',fx:['stars',1.4]}),K(2.1,{h:.9,smile:.7,c:GR})],dur:2.6});
  A('victorylap','sports','A victory lap: proud lidded eyes ride a full oval around the screen waving a chequered flag.','sports: your team clinches a playoff spot or title',{pri:5,cd:60000,
    kf:[...circle(10,1).map((g,i)=>K(i*.4,{h:.6,droop:.15,smile:.8,y:-.02,bob:.02,c:i%2?GR:GD,gk:5},{g:[g[0],g[1],420],...(i===0?{prop:['🏁','wave'],snd:'whoosh'}:{})})),K(4.1,{h:1.1,smile:.9,c:GD},{snd:'cheer',fx:['sparkles',1.5]})],dur:4.8});
  A('overtime','sports','Overtime nerves: glances up at the scoreboard and back, nibbling, holds its breath, then a squeaky gasp.','sports: the game goes to overtime',{pri:3,cd:60000,
    kf:[K(0,{h:.9,tilt:-.2,mouth:.1,blush:.2,c:BL,k:10},{g:[.6,-.85,500],fx:['sweat',3.5]}),K(.9,{h:.85,tilt:-.2,mouth:.18,c:BL},{g:[0,.2,500],snd:'hmm'}),K(1.5,{h:.85,tilt:-.25,mouth:.1,c:PU},{g:[.6,-.85,400]}),K(2.1,{h:.15,w:1.15,y:-.02,c:PU,k:6},{g:[0,0,300]}),
      K(3.3,{h:1.5,w:1.1,mouth:.45,c:WH,k:40},{snd:'gasp'}),K(3.9,{h:1.1,tilt:-.15,c:BL})],dur:4.4});
  A('flagdown','sports','Penalty flag: eyes snap sideways at the yellow flag with a warning tone, then an indignant squint.','sports: a penalty against your team',{pri:3,cd:15000,
    kf:[K(0,{h:1.4,c:FL,k:45},{g:[.9,.4,150],snd:'warn',fx:['exclaim',1.2]}),K(.8,{h:1.3,l:1.2,c:FL},{g:[.9,.3,300]}),K(1.4,{h:.4,tilt:.35,l:.8,r:.5,c:AM,k:12},{g:[0,0,400],snd:'huff'}),K(2.2,{h:.6,tilt:.2,c:AM})],dur:2.8});
  A('slowclap','sports','Sarcastic slow clap: flat deadpan lids staring at you, four slow claps with tiny nods.','sports: a costly mistake by your team; manual',{pri:3,cd:30000,
    kf:[K(0,{h:.45,droop:.25,c:PW,k:8},{g:[0,0,600]}),...Array.from({length:4},(_,i)=>K(.5+i*.7,{h:.42,droop:.27,y:.03,c:PW,k:40},{snd:'snare'})),K(3.2,{h:.4,droop:.3,tilt:.1,smile:.1,c:PW})],dur:3.6});
  // ---------- mode switches (user taps: cd 0, short, allowed while talking) ----------
  A('to_chat','mode','Switching to chat: a quick blink, then the eyes shrink and glance down at the conversation with a smile.','mode: chat view opened',{pri:4,cd:0,
    kf:[K(0,{h:.1,k:50},{snd:'swoosh'}),K(.15,{h:1,k:30}),K(.4,{h:.7,w:.85,smile:.4,y:.05,c:IC,k:14},{g:[0,.8,400]}),K(1,{h:.72,w:.85,smile:.45,y:.05,c:IC})],dur:1.4});
  A('to_eyes','mode','Back to the full face: eyes pop up from below, widen big, and look straight at you.','mode: eyes view opened',{pri:4,cd:0,
    kf:[K(0,{h:.5,w:.9,y:.12,c:IC,k:18},{g:[0,.5,200]}),K(.35,{h:1.35,w:1.1,y:-.04,c:WH,k:30},{snd:'boop2',g:[0,0,300]}),K(.8,{h:1.05,smile:.3,k:12})],dur:1.4});
  // ---------- home lights (Home Assistant events; short cooldown so a burst of state changes plays once) ----------
  A('light_flick','event','The lights flicker: eyes strobe bright and dim in time with clicks, then peer up at the ceiling.','Home Assistant: a light toggled rapidly or a flash effect',{pri:4,cd:3000,
    kf:[K(0,{h:1.3,c:WH,k:60},{snd:'click'}),K(.15,{h:.4,c:SL,k:60}),K(.3,{h:1.3,c:WH,k:60},{snd:'click'}),K(.45,{h:.4,c:SL,k:60}),K(.75,{h:1.3,c:WH,k:60},{snd:'click'}),K(1.1,{h:1.15,l:1.2,r:.9,tilt:.1,c:YL,k:12},{g:[.2,-.9,600],fx:['question',1.4]}),K(1.9,{h:1,c:YL})],dur:2.4});
  A('color_cycle','event','Eyes slide smoothly through a rainbow like a colour-loop light scene, delighted.','Home Assistant: a colour-loop or rainbow scene starts',{pri:4,cd:3000,
    kf:[...RAINBOW.map((c,i)=>K(i*.45,{h:1.05,smile:.55,bob:.008,c,k:4},i===0?{snd:'chime2',fx:['sparkles',3.2],g:[-.3,-.2,1500]}:i===4?{g:[.3,-.2,1500]}:{})),K(3.8,{h:1,smile:.6})],dur:4.4});
  A('dim_down','event','Lights dim: eyes step down in brightness and size, warm to amber to dusk, settling into a cosy smile.','Home Assistant: lights dimmed',{pri:4,cd:3000,
    kf:[K(0,{h:1,c:YL,k:3},{g:[0,-.5,800]}),K(.8,{h:.8,smile:.2,c:AM,k:3}),K(1.6,{h:.6,smile:.35,c:[200,150,110],k:3},{snd:'hum',g:[0,.1,1500]}),K(2.4,{h:.5,smile:.45,droop:.1,c:DU,k:3},{fx:['stars',1.8]})],dur:3.4});
  return M;
}
