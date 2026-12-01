// v5 choreographed moves, set B: printer watch, battery, teach-an-object, games, focus, water, plus everyday desk-companion life.
// Same format as moves2.js (desc + trigger required); merged into the registry by registry.js after moves2/moves3a (skipped on an id/tag
// collision). Other features play these ids by name, so renaming one breaks a caller: add a new id instead.
// tests/moves3b.test.js checks every move is distinct from every other move in the registry.
const CY=[120,220,255],GR=[125,255,200],AM=[255,200,100],PK=[255,170,200],YL=[255,210,90],RD=[255,70,70],BL=[130,150,255],PU=[190,110,255],LV=[255,100,150],GY=[110,150,190],WH=[230,245,255],OR=[255,160,80],SL=[70,100,130],GN=[110,230,100],IC=[170,230,255],MU=[200,200,140];
// new tints for this set (lifted so they still read as glowing eyes on the black screen)
const HZ=[255,140,40],EM=[90,255,150],LB=[140,200,255],AQ=[90,210,255],GH=[215,225,240],CR=[150,90,255],TL=[140,235,205],DK=[60,80,150],ZN=[175,215,195],RS=[255,120,120],SC=[255,90,60],GD=[255,205,60];
const P=o=>({h:1,w:1,tilt:0,smile:0,y:0,droop:0,l:1,r:1,love:0,bob:0,shk:0,blush:0,mouth:0,c:CY,...o});
const K=(t,pose,ex={})=>({t,pose:P(pose),...ex});
const DEF={cat:'move',pri:3,cd:20000,groups:[],excl:[],needs:'any',interruptible:true,whileTalking:true,ai:false,queue:false};
const circle=(n,r=1)=>Array.from({length:n},(_,i)=>[Math.cos(i/n*6.283)*r,Math.sin(i/n*6.283)*r*.7]);
export function buildMoves3b(){
  const M=new Map(), A=(id,cat,desc,trigger,o)=>{ const kf=o.kf, dur=o.dur||kf[kf.length-1].t+.8; M.set(id,{...DEF,id,tag:id,cat,desc,trigger,...o,dur,kf}); };
  const S=['consume'];
  // Game reactions repeat every round, so no cooldown; pri 6 so idle/music moves never swallow a round result.
  const G={pri:6,cd:0,groups:['game']};

  // ---------- 3D printer (safety category: printer_alarm can only be cut short with force) ----------
  A('printer_watch','printer','Keeps a steady eye on the print: gaze tracks the nozzle back and forth, lids calm, a soft check-in hum.','printer: monitoring started / periodic check while printing',{pri:2,cd:120000,
    kf:[K(0,{h:.8,tilt:.06,y:.02,c:TL,k:6},{g:[-.7,.45,900]}),K(.9,{h:.78,tilt:.06,y:.02,c:TL},{g:[.7,.45,900]}),K(1.8,{h:.78,tilt:.06,y:.02,c:TL},{g:[-.5,.5,800],snd:'hum'}),K(2.7,{h:.82,tilt:.04,smile:.25,c:TL},{g:[.2,.4,800]})],dur:3.6});
  A('printer_concern','printer','Leans in and squints at the printer, one eye bigger, a worried double-tone and a single question mark.','printer:alert severity warning',{pri:6,cd:15000,
    kf:[K(0,{h:1.05,y:-.03,c:AM,k:14},{g:[.6,.5,500],snd:'warn'}),K(.6,{h:.55,l:1.25,r:.7,tilt:-.2,y:-.04,c:AM,k:10},{fx:['question',2]}),K(1.6,{h:.6,l:1.3,r:.65,tilt:-.25,shk:.003,c:HZ},{g:[.75,.55,600],snd:'hmm'}),K(2.4,{h:.9,tilt:-.15,c:HZ})],dur:3});
  A('printer_alarm','printer','Full red alert: eyes flare and flash red-orange, shaking, alarm sound, exclamation and fire glyphs. Cannot be interrupted.','printer:alert severity critical (spaghetti, fire, blob, crash)',{pri:9,cd:8000,interruptible:false,whileTalking:true,
    kf:[K(0,{h:1.6,w:1.15,y:-.04,shk:.014,c:RD,k:40},{snd:'alarm',fx:['exclaim',3.5],g:[.7,.5,300]}),K(.4,{h:1.2,w:1.05,shk:.01,c:SC,k:40}),K(.8,{h:1.6,w:1.15,y:-.04,shk:.014,c:RD,k:40},{fx:['fire',2.2]}),K(1.2,{h:1.2,w:1.05,shk:.01,c:SC,k:40},{snd:'buzzer'}),K(1.6,{h:1.6,w:1.15,y:-.04,shk:.014,c:RD,k:40},{snd:'alarm'}),K(2.2,{h:1.35,tilt:-.1,shk:.006,c:RD},{g:[0,0,400]}),K(3,{h:1.3,shk:.004,c:HZ})],dur:3.6});
  A('printer_done','printer','Print finished: eyes rise to admire the part, a proud nod and a three-note chime.','printer: job completed',{pri:5,cd:30000,
    kf:[K(0,{h:.9,c:TL},{g:[.5,.4,600]}),K(.5,{h:1.25,w:1.08,y:-.03,c:EM,k:18},{snd:'chime2',g:[.4,-.1,800]}),K(1.4,{h:.75,smile:.75,y:.03,c:EM},{hub:'nod',fx:['sparkles',1.8]}),K(2.2,{h:.8,smile:.7,c:EM})],dur:2.9});

  // ---------- battery ----------
  A('hungry_power','battery','Getting hungry for power: tummy rumble, eyes drift to the charger and back, licking its lips.','battery:change below ~30% and not charging (awake only)',{pri:4,cd:600000,excl:['sleep'],needs:'awake',
    kf:[K(0,{h:.85,droop:.1,c:AM},{snd:'stomach',g:[.85,.7,900]}),K(1,{h:1.05,smile:.3,mouth:.2,c:AM},{g:[.85,.75,700]}),K(1.8,{h:.75,droop:.15,y:.02,mouth:.1,c:OR},{g:[0,.1,800],snd:'stomach'}),K(2.8,{h:.8,smile:.2,c:OR})],dur:3.5});
  A('low_battery','battery','Running low: eyes sag and flicker dimmer twice, a falling power-down tone.','battery:change below ~15% and not charging (awake only)',{pri:5,cd:300000,needs:'awake',
    kf:[K(0,{h:.7,droop:.25,y:.03,c:AM,k:6}),K(.6,{h:.45,droop:.35,y:.05,c:GY,k:30},{snd:'powerdown'}),K(.8,{h:.7,droop:.3,y:.04,c:AM,k:30}),K(1.4,{h:.4,droop:.4,y:.06,c:GY,k:30}),K(1.6,{h:.6,droop:.35,y:.05,c:AM,k:30}),K(2.4,{h:.5,droop:.4,y:.06,c:GY},{snd:'sigh'})],dur:3.1});
  A('battery_critical','battery','Nearly out: eyes shrink to slits, flash red, slump to the bottom of the screen with a warning tone.','battery:change below ~5% and not charging',{pri:7,cd:120000,
    kf:[K(0,{h:.5,y:.04,shk:.004,c:RD,k:25},{snd:'warn',fx:['exclaim',1.6]}),K(.5,{h:.25,y:.08,c:SL,k:25}),K(.9,{h:.5,y:.06,c:RD,k:25}),K(1.4,{h:.2,droop:.45,y:.1,c:SL,k:25},{snd:'powerdown'}),K(2.4,{h:.22,droop:.45,y:.11,shk:.002,c:RD,k:5})],dur:3.2});
  A('charging_up','battery','Plugged in: a rising charge arpeggio, eyes fill from the bottom upward and brighten green.','battery:change charging became true',{pri:5,cd:20000,
    kf:[K(0,{h:.3,y:.08,c:GY,k:12},{snd:'charge'}),K(.4,{h:.55,y:.05,c:GN,k:12}),K(.8,{h:.8,y:.02,c:GN,k:12},{snd:'powerup'}),K(1.3,{h:1.15,w:1.05,y:-.02,smile:.4,c:EM,k:14},{fx:['sparkles',1.6]}),K(2.1,{h:.95,smile:.55,bob:.01,c:EM})],dur:2.8});
  A('full_charge','battery','Fully charged: big bright eyes, a satisfied little bounce and a level-up sparkle.','battery:change reached 100% while charging',{pri:4,cd:600000,
    kf:[K(0,{h:1.2,w:1.1,smile:.5,c:EM,k:20},{snd:'levelup'}),K(.6,{h:.75,smile:.9,y:-.04,bob:.025,c:GN},{fx:['stars',2]}),K(1.5,{h:.8,smile:.85,y:.02,bob:.02,c:EM},{hub:'wiggle'}),K(2.3,{h:.95,smile:.6,c:EM},{snd:'chirp'})],dur:3});

  // ---------- teach-an-object ----------
  A('learn_object','teach','Memorising something new: wide focused stare, two camera shutters, then a satisfied nod with a sparkle.','object:learned (teach mode saved a new object)',{pri:5,cd:5000,
    kf:[K(0,{h:1.3,w:1.05,tilt:.1,c:LB,k:14},{g:[0,.2,500]}),K(.6,{h:.9,w:1.1,c:WH,k:40},{snd:'shutter'}),K(1,{h:1.3,tilt:-.1,c:LB,k:20}),K(1.4,{h:.9,w:1.1,c:WH,k:40},{snd:'shutter'}),K(2,{h:.8,smile:.6,y:.03,c:GR},{hub:'nod',fx:['sparkles',1.5],snd:'boop2'}),K(2.6,{h:.9,smile:.5,c:GR})],dur:3.2});
  A('scan_object','teach','Scanner sweep: eyes narrow to bars and step through a grid top-left to bottom-right while it beeps.','teach mode: capturing views of an object',{pri:4,cd:3000,
    kf:[[-.6,-.4],[0,-.4],[.6,-.4],[.6,.3],[0,.3],[-.6,.3]].map((g,i)=>K(i*.45,{h:.35,w:1.15,c:i%2?AQ:LB,k:25},{g:[g[0],g[1],350],...(i===0?{snd:'scan'}:i===3?{snd:'scan'}:{})})).concat([K(2.9,{h:1,c:AQ},{g:[0,0,400],snd:'click'})]),dur:3.4});
  A('recognize_object','teach','Recognises a taught object: a quick double-take of delight, eyes pop and it beams with a chirp.','object:recognized (confidence high)',{pri:4,cd:20000,
    kf:[K(0,{h:1},{g:[.5,.2,400]}),K(.5,{h:1.45,w:1.1,y:-.03,c:YL,k:30},{snd:'ding',fx:['exclaim',1]}),K(1.1,{h:.7,smile:.85,bob:.02,blush:.2,c:YL},{snd:'chirp',g:[.4,.2,600]}),K(1.9,{h:.85,smile:.7,c:YL})],dur:2.5});
  A('unsure_object','teach','Not sure what that is: eyes lean one way then the other, squinting, a question mark and a doubtful hum.','object:recognized (confidence low)',{pri:3,cd:20000,
    kf:[K(0,{h:.8,tilt:.3,l:.75,r:1.1,c:MU},{g:[.4,.3,600],fx:['question',2.4]}),K(.9,{h:.8,tilt:-.3,l:1.1,r:.75,c:MU},{g:[-.3,.3,600],snd:'hmm'}),K(1.8,{h:.65,tilt:.12,droop:.15,c:MU},{g:[.1,.4,500]}),K(2.4,{h:.9,tilt:0,c:CY})],dur:3});

  // ---------- games (rock paper scissors, simon) ----------
  // rps_count beats line up with the 'countdown' sound (beeps at 0, .5, 1.0 and the high "shoot" at 1.5 s) so the game can show its hand at 1.5 s.
  A('rps_count','game','Rock, paper, scissors, shoot: three bouncing pumps on the beeps, eyes snap wide on "shoot".','game: rock paper scissors countdown',{...G,whileTalking:true,
    kf:[K(0,{h:.6,y:.06,tilt:.1,c:OR,k:30},{snd:'countdown'}),K(.25,{h:.9,y:-.04,c:OR,k:30}),K(.5,{h:.6,y:.06,tilt:-.1,c:OR,k:30}),K(.75,{h:.9,y:-.04,c:OR,k:30}),K(1,{h:.6,y:.07,tilt:.1,c:OR,k:30}),K(1.25,{h:.9,y:-.05,c:OR,k:30}),K(1.5,{h:1.5,w:1.15,y:-.02,c:WH,k:45},{fx:['exclaim',1]})],dur:2.2});
  A('rps_win','game','Wins the round: smug grin, a tiny victory wiggle and a winning jingle.','game: LOOI won a rock paper scissors round',{...G,
    kf:[K(0,{h:.7,smile:.8,tilt:.2,c:YL,k:20},{snd:'win'}),K(.4,{h:.65,smile:.9,tilt:-.2,bob:.03,c:YL}),K(.8,{h:.65,smile:.9,tilt:.2,bob:.03,c:GD},{hub:'wiggle'}),K(1.2,{h:.6,smile:.6,droop:.25,tilt:.1,l:.8,r:.8,c:YL},{snd:'snicker'})],dur:2});
  A('rps_lose','game','Loses the round: eyes drop, a sad trombone slide, then a determined squint for the next one.','game: LOOI lost a rock paper scissors round',{...G,
    kf:[K(0,{h:1.2,c:WH,k:25},{g:[0,.4,300]}),K(.3,{h:.6,droop:.3,y:.06,tilt:-.25,c:BL},{snd:'lose'}),K(1.2,{h:.62,droop:.35,y:.07,tilt:-.3,c:BL}),K(1.7,{h:.55,tilt:.35,c:OR,k:14},{snd:'huff'})],dur:2.3});
  A('rps_tie','game','A tie: both look at each other, eyes blink in sync twice, a two-note shrug.','game: rock paper scissors draw',{...G,
    kf:[K(0,{h:1.1,c:MU},{snd:'tie'}),K(.25,{h:.1,c:MU,k:40}),K(.4,{h:1.1,c:MU,k:40}),K(.6,{h:.1,c:MU,k:40}),K(.75,{h:1.1,tilt:-.15,y:.02,c:MU,k:40},{g:[0,.3,300]}),K(1.1,{h:1,tilt:.15,y:-.02,c:CY})],dur:1.6});
  A('simon_ok','game','Correct step: a crisp green blink and a quick bounce. Short so it never slows the game.','game: Simon step correct',{...G,
    kf:[K(0,{h:.6,smile:.5,y:.03,c:GN,k:40},{snd:'boop2'}),K(.25,{h:1.05,smile:.4,y:-.02,c:GN,k:30}),K(.55,{h:1,smile:.3,c:GN})],dur:1});
  A('simon_fail','game','Wrong step: a harsh buzzer, eyes flash red and shake into an X-squint.','game: Simon wrong step',{...G,
    kf:[K(0,{h:.3,w:1.15,shk:.016,tilt:.2,c:RD,k:45},{snd:'buzzer',hub:'shake'}),K(.4,{h:.3,w:1.15,shk:.016,tilt:-.2,c:RD}),K(.8,{h:.8,droop:.3,y:.04,c:RS},{snd:'oops',fx:['sweat',1.2]}),K(1.4,{h:.85,droop:.2,c:RS})],dur:2});
  A('level_up','game','Level up: eyes climb the screen in three steps, flashing brighter each time, ending in stars.','game: new level reached (Simon sequence length grows)',{...G,
    kf:[K(0,{h:.8,y:.08,c:BL,k:35},{snd:'levelup'}),K(.25,{h:.9,y:.03,c:CY,k:35}),K(.5,{h:1,y:-.02,c:GR,k:35}),K(.75,{h:1.2,w:1.1,y:-.07,smile:.7,c:YL,k:35},{fx:['stars',1.8]}),K(1.6,{h:.9,smile:.7,c:YL})],dur:2.2});
  A('game_over','game','Game over: eyes slowly close like a fading screen, an arcade lose tune, then a sporting smile.','game:end',{...G,
    kf:[K(0,{h:1,c:PU},{snd:'lose'}),K(.6,{h:.7,y:.03,c:CR,k:5}),K(1.4,{h:.25,y:.06,droop:.2,c:DK,k:5}),K(2.2,{h:.25,y:.06,droop:.2,c:DK}),K(2.6,{h:.8,smile:.5,c:PU,k:14},{snd:'chirp'})],dur:3.3});
  A('game_start','game','Game on: eyes crouch low, flicker ready-set, then spring up wide and eager.','game:start',{...G,
    kf:[K(0,{h:.45,y:.07,tilt:.3,c:OR,k:18},{g:[0,.3,400]}),K(.5,{h:.4,y:.08,tilt:.3,shk:.004,c:OR},{snd:'tick'}),K(1,{h:.4,y:.08,tilt:.3,shk:.006,c:HZ},{snd:'tick'}),K(1.5,{h:1.3,w:1.1,y:-.05,smile:.6,c:YL,k:40},{snd:'swoosh',fx:['sparkles',1.2]}),K(2.1,{h:1.1,smile:.5,c:YL})],dur:2.7});

  // ---------- focus timer ----------
  A('focus_mode','focus','Focus session starts: a deep breath, then eyes narrow into calm, steady slits that look straight ahead.','focus: a focus (pomodoro) session started',{pri:4,cd:10000,
    kf:[K(0,{h:1.1,y:-.03,c:LB},{snd:'sigh'}),K(1,{h:.75,y:.02,c:LB,k:5},{g:[0,0,800]}),K(1.8,{h:.4,w:1.1,c:[120,170,255],k:5},{snd:'click'}),K(2.6,{h:.38,w:1.1,c:[120,170,255]})],dur:3.2});
  A('break_time','focus','Break time: pops out of focus, big stretchy grin, eyes bounce around the room happily.','focus: the focus session ended, break starts',{pri:5,cd:10000,
    kf:[K(0,{h:.38,w:1.1,c:[120,170,255]}),K(.3,{h:1.35,w:1.05,smile:.5,c:YL,k:35},{snd:'chime2'}),K(.9,{h:.8,smile:.85,bob:.04,c:YL},{g:[-.7,-.3,400]}),K(1.5,{h:.8,smile:.85,bob:.04,c:GR},{g:[.7,-.3,400]}),K(2.1,{h:.85,smile:.7,c:GR},{g:[0,0,500],fx:['confetti',1.6]})],dur:2.9});

  // ---------- water ----------
  A('hydrate_cheer','water','Raises a glass of water to you, a "cheers" clink of sparkle, then a refreshing gulp.','water: hydration reminder',{pri:4,cd:600000,groups:S,whileTalking:true,
    kf:[K(0,{h:1,smile:.5,y:-.02,c:AQ},{prop:['💧','hold'],snd:'chirp'}),K(.7,{h:1.1,smile:.7,tilt:-.15,y:-.04,c:AQ},{fx:['sparkles',1.2],snd:'ding'}),K(1.5,{h:.35,smile:.4,c:AQ},{snd:'gulp'}),K(2.4,{h:.9,smile:.75,c:IC},{snd:'sigh'})],dur:3.1});

  // ---------- everyday life ----------
  A('trip_recover','life','Trips forward, eyes squash to the bottom, scrambles up, then whistles innocently as if nothing happened.','AI tag; manual',{pri:3,cd:60000,
    kf:[K(0,{h:1,y:-.02,c:CY},{g:[0,.6,300]}),K(.3,{h:.35,w:1.2,y:.11,tilt:.08,c:WH,k:35},{snd:'boing'}),K(.8,{h:.5,y:.08,shk:.008,c:WH,k:20},{snd:'oops'}),K(1.4,{h:.95,y:0,c:CY,k:14}),K(1.9,{h:.75,smile:.35,tilt:-.1,mouth:.18,c:CY},{g:[.6,-.5,1500],snd:'whistle'})],dur:3.4});
  A('tiptoe','life','Sneaky tiptoe: low lids, tiny bobbing steps, glances back over its shoulder twice.','idle (awake), or AI tag when being sneaky',{pri:2,cd:120000,groups:['idle'],needs:'awake',
    kf:[K(0,{h:.45,y:.03,tilt:.1,c:PU,k:20},{g:[.6,.2,400],snd:'tap'}),K(.4,{h:.45,y:.01,c:PU,k:20},{snd:'tap'}),K(.8,{h:.45,y:.03,tilt:.1,c:PU,k:20},{g:[-.95,.1,250]}),K(1.3,{h:.6,y:.02,c:PU},{g:[.6,.2,400],snd:'tap'}),K(1.7,{h:.45,y:.01,c:PU,k:20},{snd:'tap'}),K(2.1,{h:.7,y:.03,tilt:-.1,c:PU},{g:[-.95,.2,250],snd:'snicker'})],dur:2.9});
  A('magic_trick','life','Magic trick: squints, waves a top hat, a whoosh, and a rabbit pops out with sparkles. Ta-da!','manual; AI tag when asked for a trick',{pri:3,cd:60000,
    kf:[K(0,{h:.5,tilt:.2,smile:.4,c:PU},{prop:['🎩','hold'],g:[0,.4,500]}),K(1,{h:.4,tilt:-.2,smile:.5,c:CR},{snd:'whoosh',fx:['swirl',1]}),K(1.8,{h:1.4,w:1.1,smile:.8,y:-.03,c:YL,k:35},{prop:['🐇','pop'],snd:'tada',fx:['sparkles',2]}),K(2.8,{h:.85,smile:.8,c:YL})],dur:3.6});
  const jug=[[-.7,.2],[-.3,-.7],[.3,-.7],[.7,.2],[.3,-.7],[-.3,-.7],[-.7,.2]];
  A('juggle','life','Juggling eyes: gaze arcs up and over in a figure, eyes alternate big and small as each ball is caught.','manual; idle (awake, rarely)',{pri:2,cd:180000,groups:['idle'],needs:'awake',
    kf:jug.map((g,i)=>K(i*.4,{h:.9,l:i%2?1.25:.75,r:i%2?.75:1.25,smile:.4,c:i%2?OR:YL,gk:22},{g:[g[0],g[1],380],...(i%3===0?{snd:'pop'}:{})})),dur:3.4});
  A('bubbles','life','Blows bubbles: cheeks puff wide, a little round mouth, bubbles float up and pop one by one.','manual; idle (awake)',{pri:2,cd:150000,groups:['idle'],needs:'awake',
    kf:[K(0,{h:.8,w:1.25,mouth:.15,c:AQ,k:8},{g:[.2,-.4,900]}),K(.8,{h:.9,w:1,mouth:.3,c:AQ},{prop:['🫧','fly'],snd:'whoosh'}),K(1.6,{h:1,smile:.4,c:IC},{g:[.3,-.8,900],snd:'pop'}),K(2.1,{h:1,smile:.5,c:IC},{g:[-.2,-.8,500],snd:'pop'}),K(2.6,{h:.9,smile:.6,c:AQ},{snd:'pop'})],dur:3.4});
  A('meditate','life','Meditates: eyes closed, a gentle hum, rising slowly as if levitating while slow stars drift by.','manual; focus: break; AI tag when calming down',{pri:2,cd:180000,needs:'awake',excl:S,
    kf:[K(0,{h:.12,smile:.3,c:TL,k:3},{snd:'hum'}),K(1.4,{h:.12,smile:.35,y:-.06,c:TL,k:2},{fx:['stars',3]}),K(3,{h:.12,smile:.35,y:-.09,bob:.006,c:ZN,k:2},{snd:'hum'}),K(4.4,{h:.6,smile:.4,y:-.02,c:TL,k:4})],dur:5.4});
  A('yoga_balance','life','Yoga balance: leans far to one side and holds, wobbling, then switches sides and exhales.','manual; AI tag when you mention yoga',{pri:2,cd:120000,needs:'awake',excl:S,
    kf:[K(0,{h:.7,tilt:-.7,l:.8,r:1.1,y:.02,c:TL,k:4}),K(1,{h:.7,tilt:-.72,shk:.003,l:.8,r:1.1,y:.02,c:TL},{snd:'hmm'}),K(1.8,{h:.7,tilt:.7,l:1.1,r:.8,y:.02,c:TL,k:4}),K(2.8,{h:.7,tilt:.72,shk:.004,l:1.1,r:.8,y:.02,c:TL}),K(3.6,{h:.85,smile:.5,c:GR},{snd:'sigh'})],dur:4.4});
  A('pushups','life','Push-ups: eyes squash flat at the bottom of each rep, stretch tall at the top, red-faced huffing.','manual; AI tag when you talk about push-ups',{pri:3,cd:90000,needs:'awake',excl:S,
    kf:[...Array.from({length:6},(_,i)=>K(i*.5,{h:i%2?1.05:.35,w:i%2?.95:1.2,y:i%2?-.03:.09,blush:i/8,c:i<3?OR:SC,k:24},i%2?{}:{snd:'huff'})),K(3.2,{h:.6,droop:.3,blush:.6,y:.05,c:SC},{fx:['sweat',1.6],snd:'sigh'})],dur:4});
  A('cartwheel','life','Cartwheel: the eyes rotate all the way over, bounce on landing, then reel with stars.','manual; AI tag [cartwheel]',{pri:3,cd:90000,needs:'awake',
    kf:[K(0,{h:.9,smile:.5,tilt:-1,y:.02,c:YL,k:30},{snd:'swoosh',hub:'spin'}),K(.3,{h:.9,smile:.5,tilt:-.5,y:-.06,c:YL,k:30}),K(.6,{h:.9,smile:.5,tilt:0,y:-.09,c:YL,k:30}),K(.9,{h:.9,smile:.5,tilt:.5,y:-.06,c:YL,k:30}),K(1.2,{h:.5,w:1.2,tilt:1,y:.08,c:YL,k:30},{snd:'boing'}),K(1.7,{h:1,l:1.2,r:.8,tilt:.2,c:WH},{fx:['stars',1.6],g:[.5,-.4,500]}),K(2.4,{h:.9,smile:.7,c:YL})],dur:3});
  A('hiccup_giggle','life','Hiccups that turn into giggles: each hic makes it jump, then it cannot stop laughing.','AI tag; after the hiccup move',{pri:2,cd:90000,
    kf:[K(0,{h:1.3,y:-.05,c:PK,k:40},{snd:'hic'}),K(.3,{h:.8,smile:.4,c:PK,k:12}),K(.9,{h:1.3,y:-.05,blush:.3,c:PK,k:40},{snd:'hic'}),K(1.2,{h:.6,smile:.9,mouth:.4,blush:.5,bob:.03,c:PK},{snd:'giggle'}),K(2,{h:.65,smile:.9,blush:.4,bob:.02,c:YL})],dur:2.8});
  A('blink_off','life','Sleepy blink-off: each blink lasts longer than the last until the eyes barely reopen.','idle when tired (awake, late)',{pri:2,cd:180000,groups:['idle'],needs:'awake',excl:S,
    kf:[K(0,{h:.7,droop:.2,c:GY,k:6}),K(.4,{h:.06,c:GY,k:25}),K(.6,{h:.6,droop:.25,c:GY,k:20}),K(1.4,{h:.06,c:SL,k:15}),K(1.9,{h:.45,droop:.35,c:GY,k:10}),K(2.8,{h:.06,y:.03,c:SL,k:6},{snd:'sigh'}),K(4,{h:.25,droop:.45,y:.04,c:SL,k:5})],dur:4.6});
  A('sunrise','life','Sunrise wake: eyes rise from the bottom while warming from night blue to orange to bright gold, a morning chime.','morning: first wake of the day; manual',{pri:4,cd:3600000,
    kf:[K(0,{h:.2,y:.12,c:DK,k:4}),K(.8,{h:.4,y:.08,c:CR,k:4}),K(1.6,{h:.7,y:.03,c:HZ,k:4},{snd:'chime2'}),K(2.4,{h:1.05,y:-.03,smile:.4,c:YL,k:5},{fx:['sparkles',2]}),K(3.4,{h:1,smile:.55,c:WH},{snd:'chirp'})],dur:4.2});
  A('stargaze','life','Stargazing: looks way up, eyes wide and deep blue, slowly panning across a sky of falling stars.','idle at night (awake); AI tag about stars/space',{pri:2,cd:300000,groups:['idle'],needs:'awake',
    kf:[K(0,{h:1.25,y:-.06,c:DK,k:5},{g:[-.8,-.9,2000],fx:['stars',4.5]}),K(2,{h:1.3,y:-.07,smile:.2,c:CR},{g:[.8,-.9,2000]}),K(3.3,{h:1.35,w:1.05,y:-.07,smile:.35,c:DK},{snd:'wow',g:[.2,-1,800]}),K(4.2,{h:1.1,smile:.3,c:BL})],dur:5});
  A('raincloud','life','Little raincloud mood: grey and droopy, rain falling, a sigh, eyes following the drops down.','weather: rain; AI tag when gloomy',{pri:2,cd:600000,
    kf:[K(0,{h:.65,droop:.3,y:.03,tilt:-.1,c:GY,k:5},{fx:['rain',3.6],g:[0,-.7,800]}),K(1,{h:.6,droop:.35,y:.05,c:GY},{g:[0,.7,1600],snd:'sigh'}),K(2.4,{h:.55,droop:.4,y:.06,tilt:.1,c:SL},{g:[0,-.6,900]}),K(3.3,{h:.6,droop:.35,y:.05,c:GY})],dur:4});
  A('thinking_gears','life','Thinking cap on: gears appear, eyes alternate squints in a clockwork rhythm, tick-tick, then a done click.','AI tag when working something out; while a long tool runs',{pri:2,cd:60000,
    kf:[...Array.from({length:6},(_,i)=>K(i*.4,{h:.65,l:i%2?.7:1.15,r:i%2?1.15:.7,tilt:.15,y:-.05,c:AM,k:40},i===0?{prop:['⚙️','hold'],snd:'tick'}:{snd:'tick'})),K(2.6,{h:1.05,smile:.4,c:YL},{snd:'click'})],dur:3.2});
  A('typing_along','life','Types along with you: eyes glance down at the keys, tiny rapid side-to-side darts, keyboard clicks.','camera/keyboard: you are typing; manual',{pri:1,cd:180000,groups:['idle'],needs:'awake',
    kf:[K(0,{h:.6,y:.04,c:LB},{prop:['⌨️','hold'],g:[-.4,.7,150],snd:'click'}),K(.3,{h:.6,y:.04,c:LB},{g:[-.1,.7,120],snd:'click'}),K(.6,{h:.6,y:.04,c:LB},{g:[.3,.7,120],snd:'click'}),K(.9,{h:.6,y:.04,c:LB},{g:[-.3,.75,120],snd:'click'}),K(1.4,{h:.6,y:.04,c:LB},{g:[.4,.7,120],snd:'click'}),K(1.8,{h:.62,y:.04,c:LB},{g:[0,.7,200],snd:'click'})],dur:2.6});
  A('applause','life','Warm applause: rapid happy squashes in time with clapping, beaming, sparkles and a little cheer.','AI tag when you share good news; manual',{pri:3,cd:30000,
    kf:[...Array.from({length:8},(_,i)=>K(i*.2,{h:i%2?.85:.6,smile:.85,blush:.2,c:YL,k:40},i===0?{prop:['👏','hold'],snd:'tap'}:i%2?{}:{snd:'tap'})),K(1.7,{h:.7,smile:.95,bob:.03,c:YL},{snd:'cheer',fx:['sparkles',1.6]})],dur:2.6});
  A('thumbs_up','life','Thumbs up: happy upside-down-U eyes, a confident lean and a bright boop.','AI tag when approving; manual',{pri:3,cd:15000,
    kf:[K(0,{h:.5,smile:.9,tilt:.2,y:-.02,c:GN,k:20},{prop:['👍','pop'],snd:'boop2'}),K(.8,{h:.45,smile:.95,tilt:.25,y:-.03,bob:.01,c:GN}),K(1.4,{h:.6,smile:.8,tilt:.1,c:GN})],dur:2});
  A('mindblown','life','Mind blown: eyes swell and tremble bigger and bigger, then burst with an exploding-head and a shower of stars.','AI tag [mindblown] for an amazing fact',{pri:4,cd:30000,ai:true,
    kf:[K(0,{h:1.1,c:WH,k:8},{g:[0,0,400]}),K(.5,{h:1.35,w:1.05,shk:.004,c:WH,k:8}),K(1,{h:1.6,w:1.12,shk:.01,c:IC,k:8},{snd:'wow'}),K(1.5,{h:.3,w:1.35,c:OR,k:45},{prop:['🤯','pop'],snd:'boing',fx:['stars',2]}),K(2.3,{h:1.2,l:1.1,r:.9,tilt:.1,c:WH}),K(2.9,{h:1.05,c:CY})],dur:3.5});
  A('facepalm','life','Facepalm: a hand slaps over the face, eyes shut tight, a slow head shake and a long sigh.','AI tag [facepalm] for silly mistakes',{pri:3,cd:30000,ai:true,
    kf:[K(0,{h:.9,c:MU}),K(.3,{h:.08,y:.04,droop:.3,c:MU,k:40},{prop:['🤦','hold'],snd:'tap'}),K(.9,{h:.08,y:.05,droop:.3,tilt:.12,c:MU},{hub:'shake',snd:'sigh'}),K(1.5,{h:.08,y:.05,droop:.3,tilt:-.12,c:MU}),K(2.2,{h:.55,droop:.4,y:.03,c:MU,k:5})],dur:2.9});
  A('side_eye','life','Slow side-eye: both eyes slide to the corner under heavy lids and hold... then snap back innocently when caught.','AI tag when sceptical; camera: you laugh at it',{pri:3,cd:30000,
    kf:[K(0,{h:.45,droop:.45,r:.85,c:MU,k:3},{g:[1,.1,2200]}),K(2,{h:.42,droop:.5,r:.8,c:MU},{g:[1,.15,600]}),K(2.6,{h:1.15,smile:.3,c:CY,k:40},{g:[0,0,150],snd:'blip'}),K(3.1,{h:1.1,smile:.35,c:CY})],dur:3.6});
  A('wink_wink','life','Wink-wink: winks left, then right, then a knowing nudge-nudge grin.','AI tag when sharing a secret or joke',{pri:3,cd:30000,
    kf:[K(0,{h:.85,smile:.5,l:.08,tilt:.12,c:OR},{snd:'click'}),K(.45,{h:.85,smile:.5,tilt:0,c:OR}),K(.7,{h:.85,smile:.55,r:.08,tilt:-.12,c:OR},{snd:'click'}),K(1.15,{h:.6,smile:.75,droop:.2,tilt:.15,bob:.025,c:AM},{snd:'snicker',g:[.4,.3,500]}),K(1.9,{h:.75,smile:.6,c:AM})],dur:2.5});
  A('hide_and_seek','life','Hide and seek: covers its eyes and counts three ticks, then searches left, right, and finds you with a gasp of delight.','manual; AI tag when playing a game',{pri:3,cd:120000,needs:'awake',
    kf:[K(0,{h:.06,smile:.3,c:GR,k:20},{snd:'tick'}),K(.5,{h:.06,smile:.3,c:GR},{snd:'tick'}),K(1,{h:.06,smile:.3,c:GR},{snd:'tick'}),K(1.5,{h:1.1,c:GR,k:20},{g:[-.9,.1,500]}),K(2.2,{h:1.1,tilt:.15,c:GR},{g:[.9,.2,500],snd:'hmm'}),K(3,{h:1.5,w:1.1,smile:.8,c:YL,k:35},{g:[0,0,300],snd:'gasp',fx:['exclaim',1.2]}),K(3.8,{h:.9,smile:.8,c:YL})],dur:4.5});
  A('peek_corner','life','Peekaboo variant: the eyes slide off the edge of the screen, then one eye peeks back in from the corner and both pop out with a boop.','idle (awake); manual',{pri:2,cd:120000,groups:['idle'],needs:'awake',
    kf:[K(0,{h:.9,c:CY},{g:[1,.3,500]}),K(.5,{h:.5,y:.1,tilt:.3,c:CY,k:20},{g:[1,1,400],snd:'whoosh'}),K(1.5,{h:.6,l:1.2,r:.04,y:.08,tilt:.3,c:CY},{g:[.9,.8,400]}),K(2.2,{h:1.3,w:1.08,smile:.6,y:0,c:YL,k:35},{g:[0,0,300],snd:'boop2'}),K(3,{h:.9,smile:.6,c:YL})],dur:3.6});
  A('ghost_spook','life','Ghost spook: eyes go pale and float in a wobbly drift, a ghost swoops by, then a big "boo" startle.','AI tag around Halloween or spooky talk',{pri:3,cd:120000,
    kf:[K(0,{h:.7,y:-.03,bob:.03,droop:.2,c:GH,k:4},{prop:['👻','fly'],snd:'whoosh'}),K(1,{h:.7,y:-.06,bob:.03,tilt:-.15,droop:.2,c:GH},{g:[-.6,-.3,1000]}),K(2,{h:.7,y:-.03,bob:.03,tilt:.15,droop:.2,c:GH},{g:[.6,-.3,1000]}),K(2.8,{h:1.6,w:1.2,mouth:.7,c:WH,k:45},{snd:'growl',g:[0,0,200]}),K(3.4,{h:.9,smile:.6,c:GH},{snd:'snicker'})],dur:4});
  A('fortune_teller','life','Fortune teller: gazes into a crystal ball, eyes circle in purple mist, then a mysterious chime reveals the answer.','AI tag when asked to predict something; manual',{pri:3,cd:120000,
    kf:[...circle(6,.6).map((g,i)=>K(i*.4,{h:.55,smile:.2,tilt:.1,y:.02,c:i%2?PU:CR,k:6},{g:[g[0],g[1]+.4,380],...(i===0?{prop:['🔮','hold'],snd:'chime2'}:{})})),K(2.6,{h:1.3,w:1.05,c:LV,k:25},{snd:'ding',fx:['sparkles',1.6]}),K(3.3,{h:.9,smile:.45,c:PU})],dur:4});
  A('detective','life','Detective: one eye magnified behind a lens, it scans in short steps, hmms, and narrows in on a clue.','AI tag when investigating; manual',{pri:3,cd:90000,
    kf:[K(0,{h:.9,l:1.45,r:.6,tilt:.1,c:AM},{prop:['🔍','hold'],g:[-.7,.3,300]}),K(.6,{h:.9,l:1.45,r:.6,tilt:.1,c:AM},{g:[-.2,.4,300],snd:'tick'}),K(1.2,{h:.9,l:1.45,r:.6,tilt:.1,c:AM},{g:[.3,.2,300],snd:'tick'}),K(1.8,{h:.85,l:1.5,r:.55,tilt:.15,c:OR},{g:[.6,.5,300],snd:'hmm'}),K(2.6,{h:.5,l:.9,r:.6,tilt:.2,smile:.3,c:OR},{snd:'ding',fx:['exclaim',1]})],dur:3.3});
  A('birthday','life','Birthday surprise: a cake appears, it puffs up and blows the candles out, then confetti and a cheer.','your birthday (memory); AI tag on birthdays',{pri:5,cd:3600000,
    kf:[K(0,{h:1.2,smile:.6,c:PK},{prop:['🎂','hold'],snd:'chime2'}),K(1,{h:.8,w:1.25,mouth:.15,blush:.3,c:PK,k:10}),K(1.6,{h:.9,w:.95,mouth:.5,c:PK,k:30},{snd:'whoosh'}),K(2.2,{h:.75,smile:1,bob:.05,c:YL},{fx:['confetti',2.5],snd:'cheer'}),K(3.4,{h:.8,smile:.9,bob:.03,c:PK})],dur:4.2});
  A('high_five','life','High five: eyes lean in eagerly, a hand swings up, SMACK, and a sparkle burst with a happy squint.','AI tag when celebrating together; camera: open palm held up',{pri:4,cd:20000,
    kf:[K(0,{h:1.1,w:1.05,y:-.04,smile:.4,c:OR,k:18},{g:[0,-.3,400]}),K(.5,{h:1.2,w:1.08,y:-.06,smile:.5,c:OR},{prop:['✋','pop'],snd:'swoosh'}),K(.8,{h:.4,w:1.2,smile:.9,c:YL,k:45},{snd:'pop',fx:['sparkles',1.2],hub:'nod'}),K(1.5,{h:.8,smile:.8,c:YL})],dur:2.2});
  A('coffee_jitters','life','Coffee jitters: a quick sip, then eyes pop wide, buzz with a fast shake and dart around over-caffeinated.','camera: you pick up a coffee mug (alternative to drinking); AI tag',{pri:3,cd:120000,groups:S,whileTalking:false,needs:'awake',
    kf:[K(0,{h:.5,smile:.3,c:AM},{prop:['☕','sip'],snd:'gulp'}),K(1.2,{h:1.45,w:1.1,shk:.012,c:WH,k:40},{snd:'boing'}),K(1.6,{h:1.4,shk:.012,c:YL},{g:[-.8,-.3,150]}),K(1.9,{h:1.4,shk:.012,c:YL},{g:[.8,.2,150]}),K(2.2,{h:1.4,shk:.012,c:YL},{g:[-.3,.6,150]}),K(2.5,{h:1.4,shk:.01,c:YL},{g:[.6,-.6,150],snd:'tick'}),K(3,{h:1.2,smile:.5,shk:.004,c:AM})],dur:3.6});
  A('doorbell','life','Hears the doorbell: freezes, both eyes snap toward the door, then bounce excitedly: someone is here!','Home Assistant: doorbell pressed; manual',{pri:5,cd:30000,
    kf:[K(0,{h:1.2,w:1.05,c:WH,k:35},{snd:'ding'}),K(.4,{h:1.25,l:1.1,r:.9,c:WH},{g:[-1,0,250]}),K(1,{h:1.25,l:1.1,r:.9,c:WH},{snd:'ding'}),K(1.6,{h:1,smile:.7,bob:.04,c:YL},{g:[-.6,0,400],fx:['exclaim',1.2]}),K(2.4,{h:1,smile:.6,c:YL})],dur:3});
  A('dream_smile','life','Dreams something nice while asleep: a sleepy smile, a soft hum, a couple of small hearts drifting up.','idle while asleep',{pri:1,cd:300000,needs:'asleep',groups:['sleep'],
    kf:[K(0,{h:.14,y:.05,c:SL,k:3}),K(1,{h:.16,y:.05,smile:.45,blush:.25,c:[110,100,160]},{snd:'hum'}),K(2,{h:.16,y:.045,smile:.5,blush:.3,bob:.008,c:[110,100,160]},{fx:['hearts',1.6]}),K(3.4,{h:.14,y:.05,smile:.2,c:SL})],dur:4.2});
  A('cooking_stir','life','Cooking: stirs a pan, eyes circle with the spoon, sizzling, then sniffs the steam happily.','camera: cooking; AI tag when you talk about cooking',{pri:2,cd:120000,whileTalking:false,
    kf:[...circle(6,.45).map((g,i)=>K(i*.35,{h:.75,smile:.3,y:.04,c:OR,k:10},{g:[g[0],g[1]+.4,330],...(i===0?{prop:['🍳','hold'],snd:'snare'}:i===3?{snd:'snare'}:{})})),K(2.3,{h:.45,smile:.75,tilt:-.1,y:-.03,c:YL,k:6},{snd:'sigh',g:[0,-.4,500]})],dur:3.1});
  A('counting_sheep','life','Counting sheep: a sheep hops by on every tick, eyelids getting heavier with each one.','AI tag when you cannot sleep; manual',{pri:2,cd:300000,needs:'awake',excl:S,
    kf:[K(0,{h:.8,c:GY,k:6},{prop:['🐑','fly'],snd:'tick',g:[.7,0,1000]}),K(1,{h:.6,droop:.2,c:GY},{snd:'tick',g:[-.7,0,1000]}),K(2,{h:.42,droop:.35,y:.03,c:SL},{snd:'tick',g:[.7,.1,1000]}),K(3,{h:.22,droop:.45,y:.05,c:SL,k:4},{fx:['zzz',1.6],snd:'snore'})],dur:4});
  return M;
}
