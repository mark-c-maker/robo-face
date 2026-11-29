# LOOI (v4: foundation + hands)
Vanilla HTML/CSS/JS ES modules. **No build step.** Deploys as-is on GitHub Pages. Chrome on Android over HTTPS is the target (desktop Chrome works for testing, typed chat included).

## Deploy
Upload everything with `index.html` at the repo root, enable Pages (main / root), open the URL in Chrome on Android.
Gear: paste your Groq key (console.groq.com/keys), Save. Tap **Start**, say "Hey LOOI". The key lives only in your browser's localStorage, never in the repo.
Windows 10 local test: in the project folder run `python -m http.server 8000`, open `http://localhost:8000` in Chrome (localhost counts as secure, so the mic works).

## What LOOI can actually do now
Everything below is real, runs in the browser, and is logged in the **Log** tab. Tools it can call: remember / recall / forget / clear_memory, add / list / complete / remove to-dos, set / list / cancel reminders, save / find / delete notes, create / list / search / read / delete files, get_conversation, web_search, set_dnd, set_activity_level.
- **Memory** (☰ → Memory): searchable, editable, deletable, exportable. Each item records where it came from: *you said it* (the AI must pass your exact words, and the app checks them against what you really said or the save is rejected), *typed by you*, or *guess* (never stated as fact). Camera-seen objects are listed separately as "observed".
- **Files** (☰ → Files): "make a shopping list file", "make a CSV of these" → real TXT / MD / CSV. A toast appears with a Download button (browsers block downloads that aren't a tap). You can also import txt/md/csv/json so LOOI can search them. PDF/DOCX are not built yet.
- **Reminders / timers / to-dos / notes** (☰ → Tasks). Reminders fire only **while the app is open** (static hosting has no background push); ones missed while closed are reported when you reopen it.
- **Conversation history** is saved (☰ → Chat). "Summarize our last hour" works because the AI can fetch a time window. Last 5 exchanges are restored after a reload.
- **Web search** through Groq's built-in `browser_search` (gpt-oss models).
- **Confirmation**: risky tools (erase memory, delete file) show exactly what will happen; answer by tapping or saying "yes" / "no". Denied or failed means *not done*, and LOOI is instructed (and code-checked) never to claim otherwise.
- **Typed chat**: ☰ → Chat has a text box, so you can use LOOI without the mic.

## Personality and behavior (independent of the AI)
- **Mood engine** (`persona/mood.js`): energy follows time of day, irritation rises with pokes and cools, loneliness grows when ignored, affection builds slowly, interests are counted from what the camera really sees. Saved between sessions. The AI is told the mood but cannot change it.
- **Director** (`persona/director.js`) reacts on its own: wakes and greets when you walk in (even while asleep), notices leaving, gestures, objects, darkness, touch; idles (looks around, yawns when tired, snores asleep); falls asleep with an animation; gets jokingly offended if its unprompted remarks are ignored, then backs off; suggests a stretch after 90 minutes of you being in view.
- **Interruption control** (`persona/proactive.js`, ☰ → Me): activity level (quiet / normal / chatty), quiet hours (default 22:00–07:00), Do Not Disturb, per-topic cooldowns, 45 s minimum gap, and an interruption budget (small burst, slow refill). Reminders you set are critical: they bypass quiet hours but respect DND (face + toast only).

## Animations (honest count)
- **66 choreographed moves** (keyframed face poses + gaze + particles + sound + hub command): laugh, giggle, cry, happy-cry, blush, embarrassed, startled, suspicious, confused, rage, huff, offended, grin, proud, celebrate, in-love, kiss, yawn, stretch, wake-up, fall-asleep, snore, dizzy, sneeze, hiccup, dance, twirl, alarm, hello, goodbye and more. Browse and play them in ☰ → Moves.
- **107 emoji-prop reactions** (your v3 set, migrated): 79 objects, 7 gestures, 5 scene events, 16 AI props.
- **173 registered in total.** The 11 emotions × effects pairings the AI can combine (e.g. `[happy][tears]`) are *styles*, not counted. The 200+ target is not reached yet; the registry makes each new move a few lines.
- **Rules** (`anim/choreo.js`): one move at a time; priorities, per-move cooldowns, interruption rules, mutual exclusion (it will not start crying or falling asleep mid-drink), awake/asleep requirements, a 2.5 s wait-queue; an interrupted move removes its own particles. Sound effects are synthesized (no audio files).
- The AI may also pick ~36 of the moves with tags like `[laugh]`, `[yawn]`, `[doubletake]`.

## Hardware
All hardware requests go through `hub.js` (`sendToHub('spin')` or `{name:'turn',angle:30}`): validated, rate-limited, recorded, and **simulated/logged only**. Nothing moves yet by design.

## Camera (unchanged from v3)
Vision runs on the phone (MediaPipe). Frames are never sent to Groq; only a short text line goes with your message. Detection is COCO's 80 classes; no face or pet-specific models yet.

## Tests
`npm install` then `npm test` runs 65 unit tests (needs Node 20+). `node tests/e2e.mjs` runs the browser test (needs `npm i -D playwright && npx playwright install chromium`). They stub the AI, speech and mic; see CHANGELOG for what is not covered.

## Limits
HTTPS + Chrome on Android; keep the screen on and tab foregrounded. Recognition is Google's online service. Free-tier Groq rate limits apply: on a limit LOOI falls back to gpt-oss-20b, then llama-3.3-70b. iPhone: no Web Bluetooth and unreliable speech recognition.
