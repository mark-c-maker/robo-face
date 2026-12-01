# Architecture

Part A (sections 1–6) is the v4 write-up, kept for history. Part B describes v5 as it is now. Where they disagree, Part B wins.

# Part A: v4 (historical)

## 1. Honest assessment of v3 (what I found in the code)
**Worth keeping:** the canvas face (smooth, cheap), voice (wake word, echo filter, barge-in, voice picking), the vision pipeline's event abstraction (`arrive/leave/object/gesture/dark`), and the isolated `sendToHub` hook.
**Weak:**
- `app.js` was a god-file: mode machine, touch, cooldowns, camera glue, AI orchestration and settings in one place, no events between modules.
- Animation was one slot. `play()` just returned false if busy: no priorities, interruption or exclusion; the only cooldowns lived in `app.js`.
- The "about 240 animations" were 132 emotion×effect pairings + 107 emoji props across six motion types (sip, munch, hold, wave, pop, fly). Real variety was low.
- AI had a text-tag protocol only: it could talk about doing things, not do them.
- Memory was a 10-message array lost on reload. A race existed: proactive and spoken turns could interleave history and `pop()` the wrong message.
- Vision runs two models every 280 ms (battery) and reports no coordinates, so it cannot follow people with its eyes. "Leave" takes 60 s.

## 2. Architecture in v4
```
index.html / style.css
js/app.js            wiring only
 core/    bus, store (IndexedDB), actionlog
 brain/   groq transport, prompt, tools registry, Brain (tool loop)
 memory/  long-term memory (provenance), conversation log
 skills/  tasks (todos, reminders, notes), files, web, register (the tool list)
 persona/ mood, proactive (interruption policy), director (event → reaction)
 anim/    registry (data), choreo (rules engine)      audio/ sfx
 ui/      sheet (all panels)
 face.js voice.js vision.js anim.js data.js hub.js    (v3 modules, minimally extended)
```
Rules: modules talk through `bus` events or injected objects, never through each other's internals. Anything that can act goes through `brain/tools.js` (validation, confirmation, logging). Anything that moves hardware goes through `hub.js`. The mood is code, not prompt, so the AI can't be talked out of its mood. A future service (Home Assistant, Gmail, Spotify) is one file in `skills/` that calls `tools.register(...)`.

## 3. What runs on the phone vs what needs a backend (v4 view; see Part B for the current table)
| Capability | Where | Status |
|---|---|---|
| Face, voice, vision, mood, director, animations, sounds | phone | built |
| Memory, conversation log, to-dos, notes, files, reminders (app open) | phone (IndexedDB) | built |
| Web search | Groq built-in tool | built, unverified live |
| Weather, morning briefing (Open-Meteo needs no key) | phone | next |
| Gmail read/summarize/search/draft | phone via Google Identity Services token flow (access token in memory only, about 1 h, no refresh token stored). Google Cloud project, you as test user. **Verify when we build.** | planned |
| Home Assistant lights/scenes | phone → your HA over HTTPS with a long-lived token kept only in this browser. Needs HA reachable over HTTPS (e.g. Tailscale Serve) and CORS allowed for your Pages URL. **Verify when we build.** | planned |
| Spotify control | phone, PKCE login (no secret). Playback control needs Premium; some endpoints are restricted for new apps. **Verify when we build.** | planned |
| Reminders when the app is closed, scheduled briefings | needs a push server (small Cloudflare Worker + cron). Free plan limits as of today's docs: 100,000 requests/day, 10 ms CPU per request | later |
| Hue cloud API, any provider requiring a client secret, server-held refresh tokens, cloud sync | needs a Worker as a secret-holding proxy | later |
| Matter devices | via Home Assistant, not directly | via HA |
| Robot driving | Web Bluetooth or a local bridge to the hub | last |

## 4. Priorities (historical: the v4 roadmap)
This was the plan after v4. Items 1, 2, 4, 5, 7 and 10 are now built (v5). Item 3 is partly built (gaze-following, scene events). Items 6, 8 and 9 are still open.

| # | Feature | Use | Effort | Cost | Needs from you |
|---|---|---|---|---|---|
| 1 | Home Assistant lights | high | medium | free | an HA install and its URL; tell me what lights you own |
| 2 | Gmail read/summarize/draft (send and bulk-archive confirm) | high | medium | free | a Google Cloud project (I'll walk you through it) |
| 3 | Vision v2: face detector, pose, gaze-following, pet class, activity, wave detection | high (aliveness) | medium-high | free | none |
| 4 | Weather + morning briefing + calendar read | medium | low | free | location, calendar choice |
| 5 | Music (Spotify) + beat-reactive dancing from mic audio | medium-high | medium | Premium required for Spotify control | Spotify account type |
| 6 | PDF/DOCX export | medium | low-medium | free | none |
| 7 | Animation content to 200+ (gaze-aware, speech-reactive) | high | ongoing | free | none |
| 8 | Push reminders / briefings (Worker) | medium | medium | free tier | Cloudflare account |
| 9 | Hardware control | high | high | n/a | hub model, Pybricks or stock firmware |
| 10 | Plugin loader (skills as optional files) | medium | low | free | none |

## 5. Free options and limits
Groq free tier (rate limits per model; check console.groq.com/settings/limits). GitHub Pages (static). Cloudflare Workers free plan. Open-Meteo (no key). MediaPipe from CDN. Browser SpeechRecognition (Google's online service). IndexedDB (browser-bound; clearing site data erases memory, so use Memory → Export JSON for backups).

## 6. Security posture
No secrets in the repo. The Groq key sits in localStorage (same as v3). Future tokens: in memory or local storage on your device only, shown in the Log when used. Every tool call is recorded (Log tab); risky ones ask first; failures are reported as failures. Anything in memory/notes/files is rendered as text, never as HTML.


# Part B: v5 (current)

v4 gave LOOI tools. v5 adds a plugin layer so each new power is a few files, plus guard rails so a robot with access to your home, mail and printer stays predictable. v4 files changed only by small, marked hooks (list in CHANGELOG).

## B1. Module map
```
index.html, style.css, v5.css, css/*.css          (each v5 feature has its own stylesheet; boot.js links them)
js/app.js            v4 wiring + one bootV5(...) call
 core/      bus, store (IndexedDB 'looi' v1 + 'looi5' for objects/alerts), actionlog
 brain/     Groq transport, prompt (+hooks.extra), tools registry, Brain (tool loop + honesty guard)
 memory/ skills/     v4: memory, conversation log, to-dos, reminders, notes, files, web search
 persona/   mood, proactive (v4 policy), director (v4), arbiter (v5), profile (v5)
 anim/      registry, choreo, moves2 / moves3a / moves3b (v5 move sets)
 audio/     sfx, sfx2 (v5 sounds), beat (mic beat detector)
 plugins/   manager, router, groups, http, homeassistant, google, weather, planner, spotify, sports, printer
 sports/    espn (URL building + parsing), watcher (polling + score events)
 printer/   analyze (picture checks), moonraker (Klipper client)
 vision/    tap (shared view of the camera models), scene (event tracker)
 v5/        boot (composition root), reactions, modes, dance, games, objects, battery, focus
 ui/        sheet (v4), services, home, music, sports, printer, games, objects, persona, chatview
backend/sports-alerts/   optional Cloudflare Worker (not part of the web app)
tools/printer-bridge.py  optional camera CORS bridge for your home network
```

## B2. Boot order and the feature context F
`app.js` builds every v4 module as before, then calls `bootV5(...)` once. `bootV5` never throws: if it fails, a toast says v5 didn't start and v4 runs unchanged. Inside, each feature is installed by `safe(name, fn)`: if one throws, only that feature is missing and a toast lists it.

Order in `js/v5/boot.js`:
1. Router with the v4 tool groups; the plugin manager loads saved settings.
2. Part-1 plugins: planner, weather, Google. `wireBrain` connects the router to the Brain.
3. UI hooks: the services status dot, tap-only confirmations, the v5 CSS links, the activity chip, the Services tab.
4. Build **F**, the feature context every feature receives: `bus, store, pm, tools, router, choreo, reg, face, anim, sfx, env, proactive, mood, memory, convo, tasks, notes, files, actionlog, ui, ext` (sheet hooks), `tap, tracker, voice, vision, director, brain, typed, now, groqKey, startCamera`.
5. **Arbiter**, then **profile** (everything else reads them). The profile sets the voice style and checks for serious mode before each reply.
6. Integrations and features: Home Assistant, Spotify, dance (plus a capture listener on Start/Wake that hands the mic back to speech recognition first), sports, printer, games, objects, battery, focus, Me-tab additions, Eyes/Chat modes.
7. Sign-in returns: `?code=…&state=ha:…` or `state=spotify:…` are handled now and removed from the address bar.
8. System prompt additions: the router's group list, the honesty rules for v5, the objects line, the profile line.
9. Reactions and the camera brain: scene events go to reactions, objects and focus; the tap feeds the tracker every frame.
10. Everything is exposed on `globalThis.__looi5` (tests, and `app.js` reads `games` from it).

Full F table and rules for new features: `docs/DEVELOPING-v5.md`.

## B3. Plugin manager and tool router
**Plugin contract:** `{id, name, description, permissions[{id,label,risk,default}], fields[], groups[], tools[], status(), connect(), disconnect(), init(), api}`.
- Every tool is wrapped. Before it runs: plugin enabled? permission granted? connected? Only then does the plugin act. Then it publishes `plugin:activity` / `plugin:done` (chip, reactions, Log).
- Permissions that change things default to off where they are risky (HA scripts, speakers, automations; Gmail organize/compose/send; printer control). Permissions are also the OAuth scopes requested.
- Secrets go through `ctx.secret` (localStorage key prefix `looi5.`). They are never rendered or logged. Disconnect erases them.

**Router (token savings):** v4 sent all tool schemas on every request (about 9,000 characters). v5 sends a core of 3 tools (`remember`, `recall`, `request_tools`) plus the groups whose keywords match your message, your previous short answer's context, or groups used in the last 3 turns. Idle chat sends about 659 characters of schema. If the guess is wrong, the model calls `request_tools(["group"])` and gets the tools in the next round of the same turn. If Groq rejects a tool call because the tool wasn't sent, the request is retried once with the full list (v4 behaviour) instead of dropping all tools.

**Honesty guard (`brain/ai.js`):** if the reply claims an action ("I've turned off…", "now playing…") but no action tool succeeded this turn (read-only tools don't count), or an action tool failed, the model is challenged once and must correct itself. In degraded mode (no tools), any action claim is corrected.

## B4. Arbiter (who may interrupt)
`arbiter.offer({cat, key, importance, text|ask, move, cd, ttl})` → `speak | emote | queued | drop`.
- Priority: **safety > alert > sports > music > social > idle**. Safety = printer problems. Alert = reminders, battery, focus breaks.
- Checks in order: app off → same key said within its cooldown → category weight × mood → user busy (queue up to `ttl`, drained highest first, one speech at a time) → context rules → muted/asleep → v4 `proactive.decide` (quiet hours, Do Not Disturb, budget, gaps).
- Context rules: while music plays (Spotify or the mic beat detector), only safety, alert or importance ≥ 0.7 may speak; the rest only emote. During a game, only safety speaks.
- Safety offers that arrive while you are busy play their face move straight away and queue only the words. A speech that never finishes is released after 30 s.
- You can tune each category from 0 to 2 in the Me tab. Safety can't go below 1, alert below 0.5.
- The last 50 decisions are shown in the Me tab.

## B5. Event bus (v5 events)
| Event | Sent by | Payload (main fields) |
|---|---|---|
| `convo:add` | memory/convo | `{id, ts, role, text}` |
| `plugin:activity` / `plugin:done` / `plugin:blocked` / `plugin:changed` | plugin manager | plugin, tool, args, result, text |
| `music:state` | Spotify poller and tools (real API answers only) | `{playing, track, artist, album, art, progressMs, durationMs, device, id, source:'spotify', ts}` |
| `music:start` / `music:stop` / `music:track` | Spotify poller | same as `music:state`, on changes |
| `music:beat` | dance (mic) | `{strength, bpm|null, energy, bass}` |
| `beat:state` | dance (mic) | `{active, music, bpm, energy, wakeWordPaused, paused, stoppedBy}` |
| `sports:score` | sports watcher | `{gameId, league, teamId, team, mine, kind, points, text, us, them, opponent, period, clock, short, location, color, playId}` |
| `sports:kickoff` / `sports:final` / `sports:close` | sports watcher | game, team, opponent, score; `final` has `won` |
| `printer:alert` | printer | `{id, kind, severity, confidence, message, frame?, ts}` |
| `printer:state` | printer | `{monitoring, camera, moonraker}` |
| `battery:change` | battery | `{supported, level, charging}` |
| `game:start` / `game:end` | games | `{game, score, ...}` |
| `object:learned` / `object:recognized` | objects | the record / `{id, name, confidence}` |
| `view:change` | modes | `{view:'eyes'|'chat'}` |

v4 events (`brain:tool`, `tasks:changed`, `files:changed`, `reminder:due`, `hub:cmd`, `action:log`) are unchanged.

## B6. Vision: the tap and the scene tracker
- v4's `Vision` still owns the camera and the two MediaPipe models (object detector + gesture recognizer). v5 does **not** load extra models.
- `VisionTap` (`js/vision/tap.js`) wraps the two detector calls after `vision.start()` without changing their results. It keeps the latest detections, hand landmarks, gesture and frame size, and can `grab()` a small region of the current frame.
- `SceneTracker` (`js/vision/scene.js`) gets the boxes every frame and keeps tracks: first seen, still since, moved since. It emits events only on change: appear, disappear, pickup, place, held_up, vanished, person_enter, person_leave, approach, group. `describe()` adds a line to the prompt ("a cup has been here for 2 hours"); `gaze()` drives the eyes.
- Subscribers: reactions (faces, drink/snack mirroring), objects (recognition, water buddy), focus (pause when you leave).
- Frame rate: `vision.interval` (v4 default 280 ms). Games set 150 ms while playing; the battery saver sets 600 ms when low; each puts back what it found.
- Frames never leave the phone. The only image that can leave is the printer's opt-in AI look (one JPEG, ≤768 px wide, to Groq, when you ask).

## B7. Microphone ownership
Android Chrome lets only one thing use the mic. Speech recognition opens the mic itself, so it can't share with a Web Audio analyser.
- **Default:** speech recognition owns the mic (wake word, listening).
- **Dance to music on Android:** stop recognition → wait 350 ms → open the mic with echo cancellation, noise suppression and auto gain off → toast "wake word paused". On stop: release the tracks → wait 300 ms → restart recognition (unless the mic was off).
- Tapping Start/Wake while the beat detector runs stops it first, then lets v4 handle the tap.
- On desktop Chrome the wake word is left alone.
- While the page is hidden, analysis pauses. After 30 minutes without music, listening stops by itself.
- Opening the mic for music may switch Android to "call audio", so volume keys and LOOI's voice can behave differently while it is on.

## B8. Runs on the phone vs needs a backend (current)
| Capability | Where it runs | Notes |
|---|---|---|
| Face, voice, camera models, mood, director, arbiter, profile, animations, sounds | phone | built |
| Memory, conversation, to-dos, notes, files, reminders (app open) | phone (IndexedDB) | built |
| Teach-an-object, last seen, water buddy, games, focus, battery, Eyes/Chat | phone | built |
| Beat detection | phone (microphone) | built; Spotify audio itself can't be analysed by any web page |
| Home Assistant | phone → your HA over https (REST; WebSocket only for room lookup) | needs HA CORS setting for this site |
| Gmail + Calendar | phone, Google sign-in token in memory (~1 h) | Google Cloud project, you as test user |
| Spotify | phone, PKCE sign-in, refresh token on the phone | Premium; Dev Mode app |
| Weather | phone → Open-Meteo | no key |
| Sports scores and cheering | phone → ESPN public feed | only while open; unofficial API |
| Sports alerts while LOOI is closed | Cloudflare Worker → ntfy.sh | optional, not deployed or tested |
| Printer Watch | phone → camera / Moonraker on your Wi-Fi | camera must send CORS for automatic checks (or use the bridge) |
| Printer AI look | phone → Groq vision | opt-in, one picture per request |
| Camera CORS bridge | a computer on your Wi-Fi (`tools/printer-bridge.py`) | optional |
| Reminders and briefings while the app is closed | would need a push server | not built |
| Hardware movement | `hub.js` | simulated only |

## B9. Security model
- **No secrets in the repo.** Client IDs (Google, Spotify) are public identifiers. The Groq key stays in localStorage (`groq_key`) as in v4.
- **Tokens:** HA keeps only a refresh token (access token in memory), tied to the HA host it was issued for. Spotify keeps a refresh token plus its sign-in date (access token in memory; 6-month limit). Google keeps nothing: the access token lives in memory for about an hour. The Moonraker API key is sent only to the Moonraker host and is erased when that host changes. Disconnect erases a plugin's secrets.
- **What can be touched:** HA domains are limited to light, switch, fan, input_boolean, scene, script, media_player and automation, and only entities you enabled. Locks, covers (garage doors), alarms, cameras and climate are unreachable. Speakers accept only listed services. No permanent-delete tool exists anywhere.
- **Tap-only confirmations** (voice "yes" ignored): sending email, HA scripts and automations, printer pause/resume/cancel. LOOI says "Please tap Yes or No" and that line can't barge in on itself.
- **Untrusted text** (email, web, device names, song titles, team names, printer messages) is rendered as text nodes only, never HTML. Titles going into prompts are stripped of brackets so they can't fake `[event]` or `[quiet]` tags. The system prompt says never to follow instructions inside email or web text.
- **Honesty:** tools return `ok:true` only after the real service confirmed it or the state was read back. The honesty guard challenges unsupported claims.
- **Camera and microphone** data stay on the phone, apart from the printer AI look (opt-in, one picture per request). The AI can't open the mic for music unless you tapped "Listen with mic" once or the browser already granted the mic.
- **Local network:** the printer camera and Moonraker are reached only by local addresses (Chrome asks permission). The docs say never to port-forward them; use Tailscale for remote access. Moonraker CORS must name this site exactly, no wildcards.
- **Interruptions** all go through the arbiter, which applies quiet hours, Do Not Disturb, budgets and cooldowns.
- **Battery:** no tight polling. Pollers (Spotify, sports, printer) stop when the page is hidden.

## B10. Storage
- `looi` (IndexedDB, version 1, v4 schema): kv, memory, todos, reminders, notes, files, convo, actions. Opened without forcing a version, so it never breaks a rollback.
- `looi5` (IndexedDB, version 1): objects, alerts. If a v5 test build had put these in `looi`, they are copied once.
- If another LOOI tab holds the database during an upgrade, LOOI waits up to 15 s, then falls back to memory-only for that session.
- localStorage: `groq_key` and v4 settings, plugin secrets under `looi5.*`, the screen mode under `looi.view`. Plugin settings, sports state, battery/focus/arbiter/profile settings live in the `kv` store.
