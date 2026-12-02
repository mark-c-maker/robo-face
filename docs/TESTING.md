# Testing LOOI v5

Two kinds of automated tests, plus a checklist you do by hand on the phone. The automated tests prove that LOOI's own logic is right against **fake** versions of the outside services. They can't prove that Spotify, Home Assistant, Google, ESPN or your printer behave the way the fakes do. That is what the phone checklist is for.

## Run the tests
Needs Node 20 or newer. Once, in the project folder:
```
npm install
```
Unit tests:
```
npm test
```
Last result: **460 tests, all passing.**

Browser test (the whole app in a real browser):
```
node tests/e2e.mjs
```
Last result: **95 checks, all passing**, in installed Microsoft Edge. It uses Playwright's own Chromium if you installed it (`npx playwright install chromium`), otherwise your installed Edge or Chrome, so nothing extra downloads on Windows. It loads the real MediaPipe models from the CDN with a fake camera. Groq, ESPN, Spotify and Open-Meteo are stubbed with canned answers; ESPN's CDN also blocks headless browsers, so it can't be called for real here.

The app itself needs none of this. `node_modules` is only for tests.

## What each test file covers
"Mocked" means a fake of the outside thing. "Real" means the actual code path runs.

### v4 suites (unchanged, still run)
| File | Proves |
|---|---|
| `store.test.js` | IndexedDB store, memory fallback, persistence |
| `memory.test.js` | quote verification, search, dedupe |
| `tools.test.js` | tool validation, confirmation, logging |
| `tasks.test.js` | reminders: parsing, firing, restart, missed |
| `files.test.js` | CSV escaping, limits, search |
| `brain.test.js` | Groq tool loop against a scripted Groq (mocked) |
| `proactive.test.js`, `mood.test.js`, `director.test.js` | interruption policy, mood, autonomous reactions |
| `hub.test.js`, `skills.test.js`, `anim.test.js` | hardware command layer, skills, registry and choreographer |

### v5 part 1
| File | Proves | Mocked |
|---|---|---|
| `ha.test.js` | HA discovery, rooms, lights, colour, presets, stuck light reported as failed, locks unreachable, disconnect | HA (local fake server over real HTTP) |
| `google.test.js` | Gmail classify/search/read/unanswered/cleanup/drafts, header injection refused, tap-only send, spot-check, no delete, calendar | Google |
| `brain5.test.js` | routing, token cost, `request_tools`, honesty guard, prompt hook | Groq (scripted) |
| `misc5.test.js` | router, plugin manager, weather, planner | Open-Meteo |
| `scene.test.js` | scene tracker events (pickup, vanished, approach…) | detector boxes |
| `core5.test.js` | storage upgrade keeps v4 data, vision tap, v5 sounds, `convo:add` | IndexedDB (fake-indexeddb) |
| `ui5.test.js` | Services tab, secrets never shown, unsafe names shown as text, animation browser, activity chip, `bootV5` fail-safe | DOM (jsdom) |
| `moves2.test.js` | part-1 moves valid, distinct, play to the end | face/sound stubs |
| `imports.test.js` | every import in `js/` points at a real export | nothing |

### v5 part 2
| File | Proves | Mocked |
|---|---|---|
| `ha5.test.js` | HA sign-in (OAuth/PKCE, state check), speakers, automations (tap only), device status, Home tab, "nobody around" offer, non-admin rooms | HA, WebSocket, timers |
| `spotify.test.js` | PKCE, state checks, token refresh, 6-month limit, every tool's success and errors (401/403/404/429/network), "accepted but nothing changed" caught, device matching, poller timing, Music tab | Spotify (local fake server) |
| `beat.test.js` | tempo (120 and 90 BPM), noise and speech are not music, energy levels, dance moves, Android mic hand-over order, tool gate | mic, Web Audio (synthetic spectra) |
| `sports.test.js` | ESPN parsing on saved real responses, score types, no re-cheer after reload, opponent scores, cooldown, quiet hours, polling speed, backoff, tools, Sports tab, Worker loop | ESPN (saved files), timers |
| `printer.test.js` | picture checks, alerts, dedupe, Moonraker states, tap-only control, monitor never pauses a print, key erased on host change, Printer tab | camera frames (synthetic), Moonraker, Groq |
| `games.test.js` | all 9 RPS outcomes, LOOI's move fixed before the throw, stable-frame rule, Simon levels/tricks/lives, quitting, camera-off path | camera frames, clock |
| `objects.test.js` | region choice, colour signatures, match thresholds, learn/where/update/forget, last seen, water count, Memory-tab block, non-Latin names | camera, detector, tracker |
| `arbiter.test.js`, `profile.test.js`, `battery.test.js`, `focus.test.js` | priorities, queue, music/game rules; traits, serious mode, jokes; battery thresholds and saver; focus phases, DND, pause on leave, Me tab | battery, clock, env |
| `modes.test.js` | Eyes/Chat switch, saved view, chat list, sending, "LOOI said" bubbles, unsafe text | DOM, viewport |
| `moves3a.test.js`, `moves3b.test.js` | 97 new moves valid, distinct, play to the end on the real choreographer, priority rules (e.g. printer alarm can't be cut off) | face/sound stubs |
| `review-*.test.js` (20 files) | regression tests for the defects fixed in the final review: honesty guard, auto-sleep during games, arbiter with mic off, critical battery while asleep, beat flag, self-heard "please tap", director during games, focus DND after reload, Gmail spot-check, HA script approval, Music tab cleanup, focus clock timers, printer key/host and view-only state, reactions via arbiter, router retry, scene tracker after camera restart, Spotify sign-in state and volume, storage versions and blocked open, sports kickoff timing | as in the feature's own tests |

### Browser test (`tests/e2e.mjs`)
| Section | Checks |
|---|---|
| A | boot, every tab renders |
| B | typed chat → remember → memory with quote → survives reload; only routed tools are sent |
| C | an invented memory is rejected |
| D | file creation → toast → real download with exact content |
| E | a reminder fires while open |
| F | confirmation dialog: No and Yes |
| G | wake word → reply with tags → moves, hub log, auto-sleep (speech stubbed) |
| H | owner walks in while asleep → wakes, greets |
| I | moves library, touch, real camera + MediaPipe with a fake device, the v5 vision tap gets frames, mute |
| J | a bad Groq key shows a clear message |
| K | every v5 feature installed, 300+ animations, Services/Home/Music/Sports/Printer/Games tabs render cleanly, Me tab battery, Memory objects block, Eyes ↔ Chat (survives reload), tools answer honestly with nothing connected, no request to ESPN's CORS-blocked endpoints |
| L | no page or console errors |

## Live checks on the phone (after deploying)
Do these in Chrome on the Android phone, on the GitHub Pages address. Tick what works; note what doesn't (with the exact message) for the next round.

### Basics
- [ ] Page loads with no "V5 features did not start" or "Some v5 features didn't start" toast.
- [ ] Groq key still there; "Hey LOOI, what time is it?" works.
- [ ] Memory, to-dos and conversation from v4 are still there.
- [ ] ☰ tab row scrolls sideways; all 13 tabs open; nothing is cut off at the phone's width (Me tab included).
- [ ] 👀 / 💬 switch works. In Chat mode: type a message with the **on-screen keyboard**; the text box stays visible above the keyboard; the reply appears. Voice still works in Chat mode. Reload keeps the mode.

### Camera
- [ ] 📷 on: eyes follow you (check the left/right direction is not mirrored the wrong way).
- [ ] Pick up a cup: LOOI sips along. Hold something up: it reacts.
- [ ] Phone stays usable (not too hot, not too slow) after 10 minutes with the camera on.

### Games
- [ ] ☰ → Games → rock-paper-scissors: your ✊ ✋ ✌️ are recognised in normal room light.
- [ ] Simon says: thumbs up/down, one finger, fist recognised; "stop" ends the game.
- [ ] LOOI doesn't fall asleep in the middle of a game.
- [ ] Phone temperature during 5 minutes of play.

### Teach an object / water
- [ ] "This is my [object]" with the object held up: saved, thumbnail shows in ☰ → Memory.
- [ ] "Where does my [object] go?" answers correctly.
- [ ] Later, showing the object: does it ask "Is that your…?" (sometimes) and not for other things?
- [ ] "When did you last see a cup?"
- [ ] Water buddy counts real lifts of a cup (and not every small movement).

### Dance to the music
- [ ] Music tab → Listen with mic → allow mic. Toast says the wake word is paused.
- [ ] Music from another speaker: eyes pulse in time within a few seconds; dance moves happen.
- [ ] Talking near the phone is **not** treated as music.
- [ ] ■ chip stops it; "Hey LOOI" works again afterwards.
- [ ] Volume keys and LOOI's voice while the mic is open (Android may switch to call audio).

### Battery
- [ ] ☰ → Me shows a battery percentage (or "not supported").
- [ ] Unplug and plug in: "Ahh, that's better".
- [ ] Below 25% / 15%: hungry line, then plug-me-in line and sleepy look.

### Focus timer
- [ ] "Start a 2 minute focus session with a 1 minute break": focus face, DND on, break announced.
- [ ] With the camera on, walk away: the clock pauses; come back: it resumes.

### Sports (during a real game)
- [ ] Sports tab shows Eagles and Penn State with correct next/last games.
- [ ] Add another team by search; remove it.
- [ ] During a live game with LOOI open: the score updates; a score by your team gives a cheer with team-colour eyes; the type (touchdown/field goal) is right, or it says "just scored".
- [ ] How many seconds after TV the cheer comes.
- [ ] Opponent score → sad reaction, but your next score still cheers.
- [ ] Final → win/loss reaction once.

### Home Assistant
- [ ] Connect with HA sign-in; you come back to LOOI and see "connected".
- [ ] After adding the CORS origin: devices and rooms appear (Home tab).
- [ ] "Turn on the [room] lights", colour, brightness: real lights change and LOOI's reply matches.
- [ ] A light that is unplugged: LOOI says it failed instead of claiming success.
- [ ] Scene, script (tap needed), automation (tap needed).
- [ ] After a day: still connected (token refresh works).
- [ ] Disconnect: HA profile no longer lists LOOI's sign-in.

### Speakers (Alexa / Google via HA)
- [ ] Speakers appear in Services after the HA integration; tick one and allow speaker control.
- [ ] Volume, mute, pause, next on a Nest; same on an Echo.
- [ ] "What's playing on the [speaker]?"

### Gmail + Calendar
- [ ] Connect (Google popup, "unverified app" → continue).
- [ ] "Any important emails?", "find the email about …", "what's on my calendar today?".
- [ ] Draft a reply (needs the drafts permission); send needs a tap and the email really arrives.
- [ ] After an hour: Sign in button appears and works.

### Spotify
- [ ] Redirect URI from the Music tab added in the Spotify dashboard; Connect works and returns to LOOI.
- [ ] With Spotify open on the phone: play a song, a playlist of yours, Liked Songs; pause, next, volume.
- [ ] Music tab shows the right song, cover and device.
- [ ] Echo / Nest: does it appear in the device list? Does "play it on the Echo" work?
- [ ] With nothing open anywhere: LOOI says to open Spotify or asks which device (doesn't pick one itself).
- [ ] No "quota reached" message after an hour of normal use.

### Printer Watch
- [ ] Test connection: Chrome asks about local network devices; allow; camera shows.
- [ ] Is it "ok" or "view-only"? If view-only, try the bridge script and test again.
- [ ] Moonraker: state, progress, temperatures, ETA match Mainsail/Fluidd.
- [ ] Start monitoring during a print: no false alarm in the first 30 minutes? Cover the camera: "dark" alert.
- [ ] Print finishes: celebration.
- [ ] With the AI look switched on: "ask the AI to look at my print" gives an answer (checks the Groq vision model id still works).
- [ ] Pause from LOOI (permission on): needs a tap; the printer really pauses; resume works.

### General
- [ ] Turn the screen off for 5 minutes and back on: nothing breaks; pollers resume.
- [ ] Quiet hours / Do Not Disturb: unprompted lines stay quiet, only faces.
- [ ] Log tab lists every action you did.
