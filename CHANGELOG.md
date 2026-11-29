# Changelog

## v4: foundation + hands (this release)

### Install (existing repo)
1. **Delete** `js/ai.js` (replaced by `js/brain/ai.js`).
2. **Replace** `index.html`, `style.css`, `README.md`, and in `js/`: `app.js`, `anim.js`, `data.js`, `face.js`, `hub.js`.
3. **Add** the new folders `js/core/ js/brain/ js/memory/ js/skills/ js/persona/ js/anim/ js/audio/ js/ui/`, plus `tests/`, `package.json`, `ARCHITECTURE.md`, `CHANGELOG.md`.
   Simplest: unzip over the repo root, delete `js/ai.js`, commit, push. `voice.js` and `vision.js` are unchanged.
4. Hard-refresh the page (the old files are cached). Settings keep your Groq key.
Rollback: your previous commit still has v3.

### Added
- `core/`: event bus, IndexedDB store (falls back to memory if storage is blocked), action log.
- `brain/`: Groq function-calling loop, 23 real tools, confirmation gate, honesty guard, prompt builder, serialized requests.
- `memory/`: long-term memory with provenance and quote verification; persistent conversation log.
- `skills/`: to-dos, reminders, notes, files (TXT/MD/CSV), web search.
- `persona/`: mood engine, interruption policy, director (autonomous reactions).
- `anim/` + `audio/`: animation registry (66 new moves, 107 migrated), choreographer, synthesized sound effects.
- `ui/sheet.js`: ☰ sheet with Chat, Memory, Tasks, Files, Moves, Log, Me tabs; confirm dialog; toast; status dots (camera, mic, AI, services).
- `hub.js`: validated, rate-limited command layer with history (still simulate-only).

### Changed
- `app.js` is now only wiring (was 101 dense lines of logic). Voice, wake word, echo filter, barge-in, touch and camera behave as before.
- `face.js` (additive): pose-override layer, gaze override, blush. `anim.js` (additive): per-frame hooks, `dropFx`. `data.js`: 3 extra particle effects; `COUNT` no longer counts emotion×effect pairings.
- Short-term history survives reloads. Failed AI turns no longer leave half-written history (v3 popped messages and could pop the wrong one).
- Touch reactions now use choreographed moves (boop / huff / rage / love) instead of bare face states.

### Fixed during testing (bugs I introduced or found)
- Interruption budget allowed bursts as large as the hourly quota (6–12 interruptions in a row). Now bursts are capped at a third of the hourly rate.
- Memory/Tasks/Files/Log tabs rendered `[object HTMLDivElement]` (arrays passed to `append`). Fixed; the browser test now fails on that text.
- Opening the sheet and switching tabs quickly could wipe text being typed (older render finishing last). Only the newest render now writes to the page.
- Interrupted animations left their particles on screen (tears over the next face). They are now removed.
- v3 race: a proactive camera turn and a spoken turn could interleave history. Requests are now serialized and a user turn cancels a proactive one.

### Tested (what actually ran)
- 65 unit tests: store (IndexedDB + fallback + persistence), memory (quote verification, search, dedupe), tool registry (validation, confirmation, logging), reminders (parsing, firing, restart persistence, missed), files (CSV escaping/formula neutralising, limits, search), Groq loop against a **scripted mock** (tool round trip, invented-memory rejection, "I did it" challenge, model fallback, 401/429/5xx, tool-call failure degradation, serialization, proactive cancel, runaway loops), proactive policy (quiet hours, DND, cooldowns, budget), mood, hub, registry integrity, every sound effect, choreographer rules (priority, cooldown, exclusion, queue, context), director (arrival, quiet hours, reminders, touch, idle, ignored/back-off, break nudge).
- 53 browser assertions in real headless Chromium, 3 consecutive clean runs: every tab, typed chat → tool → memory → reload persistence, real file download with exact content, CSV BOM, reminder firing, confirmation by tap and by voice, wake word → tagged reply → move + hub log → auto-sleep, arrival while asleep, move library, touch, camera-failure handling, mute, 401 message, zero console errors.
- Visual check: contact sheet of 16 moves rendered from the real canvas (before and after the particle fix).

### NOT tested (be skeptical of these)
- **Live Groq.** My sandbox can't reach api.groq.com, so real `openai/gpt-oss-120b` tool-calling behavior, the `browser_search` web tool, and your free-tier limits are unverified. Tool schemas + system prompt cost about 2.5k tokens on every request (about 5k on a tool round-trip). If you see rate-limit messages, tell me and I'll make tools conditional.
- Real microphone/SpeechRecognition and real TTS voices on your phone (stubbed in tests).
- Camera + MediaPipe (CDN blocked in my sandbox; only the failure path ran). Vision code itself is unchanged.
- Android Chrome specifics: downloads on mobile, wake lock, battery, performance of ~170 animations on your phone.
- iOS. Hardware (simulated). Anything that needs an account (smart home, email, music) is not built.

### Known limits
- Reminders fire only while the app is open (no background push on static hosting).
- Files are TXT/MD/CSV only; no PDF/DOCX yet.
- 173 registered animations (66 choreographed). Below the 200 target; the gap is content, not architecture.
- No live gaze-tracking of people yet: vision events carry no coordinates.
