// Animation catalog. Format name:emotion:glyph:motion[:effect]. Motions: sip munch hold wave pop fly.
const T=s=>new Map(s.trim().split('\n').map(l=>{const[a,...r]=l.split(':');return[a,r];}));
export const EMO=['happy','joy','surprise','curious','angry','sad','mischief','love','sleepy','annoyed','wink'];
export const ACT=['spin','forward','back','left','right','nod','shake','stop'];
// effect: [glyph, origin, vy (screen-heights/s), per-second rate, life s]
export const FXD={tears:['💧','eyes',.25,6,2],hearts:['❤️','around',-.12,3,2.5],sparkles:['✨','around',0,6,1.2],stars:['⭐','around',-.08,3,2],
  sweat:['💦','side',.1,2,1.5],question:['❓','side',-.05,1.2,1.6],exclaim:['❗','side',-.04,1.2,1.2],swirl:['💫','around',0,3,1.4],zzz:['💤','corner',-.06,1,3],anger:['💢','side',0,1.5,1],notes:['🎵','around',-.1,3,2.5],
  confetti:['🎊','top',.3,6,3],rain:['💧','top',.6,12,1.5],snow:['❄️','top',.12,6,6],fire:['🔥','bottom',-.15,4,1.5]};
export const OBJ=T(`bicycle:happy:🚲:fly
car:curious:🚗:fly
motorcycle:joy:🏍️:fly
airplane:surprise:✈️:fly
bus:curious:🚌:fly
train:happy:🚆:fly
truck:curious:🚚:fly
boat:happy:⛵:fly
traffic light:curious:🚦:pop
fire hydrant:curious:🧯:pop
stop sign:surprise:🛑:pop
parking meter:curious:🅿️:pop
bench:sleepy:🪑:hold
bird:joy:🐦:fly:notes
cat:love:🐱:pop:hearts
dog:joy:🐶:pop:hearts
horse:joy:🐴:fly
sheep:happy:🐑:pop
cow:happy:🐮:pop
elephant:surprise:🐘:pop
bear:surprise:🐻:pop
zebra:curious:🦓:pop
giraffe:surprise:🦒:pop
backpack:happy:🎒:hold
umbrella:happy:☂️:hold:rain
handbag:curious:👜:hold
tie:mischief:👔:hold
suitcase:happy:🧳:hold:sparkles
frisbee:joy:🥏:fly
skis:happy:🎿:fly:snow
snowboard:joy:🏂:fly:snow
sports ball:joy:⚽:fly
kite:joy:🪁:fly
baseball bat:joy:🏏:fly
baseball glove:happy:🧤:pop
skateboard:joy:🛹:fly
surfboard:joy:🏄:fly
tennis racket:joy:🎾:fly
bottle:happy:🥤:sip
wine glass:mischief:🍷:sip:sparkles
cup:happy:☕:sip
fork:curious:🍴:pop
knife:surprise:🔪:pop:sweat
spoon:curious:🥄:pop
bowl:happy:🍜:munch
banana:joy:🍌:munch
apple:happy:🍎:munch
sandwich:happy:🥪:munch
orange:happy:🍊:munch
broccoli:annoyed:🥦:munch:sweat
carrot:happy:🥕:munch
hot dog:joy:🌭:munch
pizza:joy:🍕:munch:hearts
donut:love:🍩:munch:hearts
cake:joy:🍰:munch:confetti
chair:sleepy:💺:hold
couch:sleepy:🛋️:hold:zzz
potted plant:love:🌱:pop:sparkles
bed:sleepy:🛏️:hold:zzz
dining table:happy:🍽️:pop
toilet:annoyed:🚽:pop:sweat
tv:curious:📺:pop
laptop:curious:💻:pop
mouse:curious:🖱️:pop
remote:curious:🎮:pop
keyboard:happy:⌨️:pop:notes
cell phone:curious:📱:pop
microwave:curious:🍿:pop
oven:happy:🔥:pop
toaster:happy:🍞:pop
sink:happy:🚰:pop
refrigerator:mischief:🧊:pop:snow
book:curious:📖:hold:sparkles
clock:surprise:⏰:pop
vase:love:💐:pop:hearts
scissors:surprise:✂️:pop:sweat
teddy bear:love:🧸:pop:hearts
hair drier:surprise:💨:pop
toothbrush:happy:🪥:munch:sparkles`);
export const GEST=T(`Thumb_Up:joy:👍:pop:stars
Thumb_Down:sad:👎:pop:rain
Victory:wink:✌️:pop:sparkles
Open_Palm:surprise:🖐️:wave
Closed_Fist:angry:👊:pop:anger
Pointing_Up:curious:☝️:pop
ILoveYou:love:🤟:pop:hearts`);
export const SCENE={arrive:['happy','👋','wave','hearts'],leave:['sad','👋','wave','sweat'],crowd:['joy','🎉','pop','confetti'],dark:['sleepy','🌙','pop','zzz'],bright:['annoyed','😎','pop','sparkles']};
export const PRESET=T(`drink:happy:🥤:sip
coffee:happy:☕:sip
eat:happy:🍔:munch
pizza:joy:🍕:munch:hearts
cake:joy:🍰:munch:confetti
gift:joy:🎁:pop:confetti
music:happy:🎧:pop:notes
book:curious:📖:hold
flower:love:🌸:pop:hearts
dance:joy:💃:wave:notes
party:joy:🎉:pop:confetti
idea:curious:💡:pop:sparkles
cheers:joy:🥂:sip:sparkles
hug:love:🤗:pop:hearts
sun:happy:☀️:pop
wave:happy:👋:wave`);
// Distinct prop reactions only. Emotion x effect pairings (e.g. [happy][tears]) are styles, not separate animations, so they are NOT counted. Real choreographed moves live in anim/registry.js.
export const COUNT=OBJ.size+GEST.size+Object.keys(SCENE).length+PRESET.size;
