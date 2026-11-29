# Architecture, assessment and roadmap

## 1. Honest assessment of v3 (what I found in the code)
**Worth keeping:** the canvas face (smooth, cheap), voice (wake word, echo filter, barge-in, voice picking), the vision pipeline's event abstraction (`arrive/leave/object/gesture/dark`), and the isolated `sendToHub` hook.
**Weak:**
- `app.js` was a god-file: mode machine, touch, cooldowns, camera glue, AI orchestration and settings in one place, no events between modules.
- Animation was one slot. `play()` just returned false if busy: no priorities, interruption or exclusion; the only cooldowns lived in `app.js`.
- The "about 240 animations" were 132 emotion×effect pairings + 107 emoji props across six motion types (sip, munch, hold, wave, pop, fly). Real variety was low.
- AI had a text-tag protocol only: it could talk about doing things, not do them.
- Memory was a 10-message array lost on reload. A race existed: proactive and spoken turns could interleave history and `pop()` the wrong message.
- Vision runs two models every 280 ms (battery) and reports no coordinates, so it cannot follow people with its eyes. "Leave" takes 60 s.

## 2. Architecture now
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

## 3. What runs on the phone vs what needs a backend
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

## 4. Priorities (usefulness / complexity / cost)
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
