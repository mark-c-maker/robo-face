# Changelog

## v5.3: quiet helper
LOOI now earns its spot on the shelf by keeping watch instead of chatting. Everything below runs without the AI, so it costs no credits.
- **Quiet by default.** LOOI no longer asks the AI to greet you or comment on what its camera sees. Camera reactions are silent, and it no longer gets "offended" when ignored or nags about stretch breaks. To bring the chatter back, turn on **Chatty mode** in ☰ → Me.
- **AI credits meter** (☰ → Me): tokens used today and over the last 7 days, split by reason, taken from the numbers Groq sends back. An optional **daily limit** stops LOOI from using the AI on its own; it still always answers you (`js/brain/meter.js`).
- **Glance line** under the eyes: next calendar event with a countdown, the weather, important unread mail, print progress and live scores for the teams you follow. When Google needs signing in again, a 🔑 chip does it in one tap.
- **Welcome-back rundown**: the first time the camera sees you each day, or after 3+ hours away, LOOI says a short summary (calendar, reminders, weather, mail, print, game). You can set it to say it, show it only, or switch it off.
- **Walk-away heads-up**: lights still on, a print running, something on the calendar within 2 hours. One message with a **Lights off** button.
- **Reminders in Google Calendar**: turn on the new Google permission "Put LOOI reminders in your Google Calendar". Reminders 10+ minutes away are copied there, so your phone alerts you even when LOOI is closed. Cancelling a reminder removes the copy. LOOI says plainly when a copy was not made.
- **Printer auto-watch**: with Moonraker set, LOOI checks once a minute whether a print has started and watches it by itself. The watch stops when the print is over.
- Code: `js/v5/helper.js`, `css/helper.css`. Tests: 480 unit tests and 122 browser checks, all passing.

## v5.1: memory map + scrolling fix
- **3D memory map** at the top of the Memory tab (`js/ui/memmap.js`, `css/memmap.css`): your memories by category, learned objects linked to the places they live, camera sightings and running jokes as a rotating constellation. Memories that share words are linked. Drag to rotate, pinch or scroll to zoom, tap a star to read it and jump to related ones, full-screen button, category filters. Drawn on the phone (no library, nothing sent anywhere); the animation stops when idle or when you leave the tab.
- **Fixed: the ☰ menu jumped to the top** whenever the open tab redrew itself (for example after a setting was saved). Redrawing the same tab now keeps your scroll position; only switching tabs starts at the top. Settings fields on the Services tab no longer save and redraw when nothing changed.
- Tests: 460 unit tests and 95 browser checks, all passing.

## v5: real-world powers

v5 adds integrations, camera games, personality and more animations on top of v4. Everything v4 did still works. Every v5 feature starts inside its own safety net: if one fails, the others keep working and a toast names it; if all of v5 fails, v4 runs as before.

### Install
- v5 is delivered as the **complete project** (full ZIP). Replace the repo contents with the ZIP contents and keep the `.git` folder. Or merge the `v5-real-world-powers` branch into `main`.
- Push, then hard-refresh the page on the phone.
- `npm install` only if you want to run the tests.
- **Rollback:** the previous commit, or the `main` branch as it was before the merge.
- **Your data survives.** The Groq key, settings and plugin sign-ins are in localStorage for this site. Memory, to-dos, notes, files and the conversation are in IndexedDB. v5 leaves v4's database (`looi`) at version 1 and puts its two new collections (learned objects, printer alerts) in a separate database, `looi5`. So a rollback to v4 can still open its own data.

### Added

**Part 1 (integrations and the plugin layer)**
- **Plugin layer** (`js/plugins/manager.js`). Each integration declares its permissions, settings, status, tools and connect/disconnect. Every tool call is checked: plugin enabled → permission granted → connected. Disconnect erases that plugin's keys from the phone.
- **Tool router** (`router.js`, `groups.js`). Only the tool groups a message needs are sent to Groq, plus a 3-tool core and a `request_tools` tool the model can call to get more. Idle chat sends about 659 characters of tool schema instead of v4's ~9,000.
- **Home Assistant**: lights (on/off, brightness, relative, colour, warmth, presets), switches, plugs, fans, scenes, approved scripts, "turn everything off". State is read back after every command.
- **Gmail + Calendar**: search, read, important, unanswered, cleanup suggestions, drafts, replies, send (tap only), archive/label/Trash with a summary and spot-check. Calendar read. No permanent delete.
- **Weather** (Open-Meteo, no account) and a **daily planner** tool.
- **Camera brain** (`js/vision/scene.js`): events when things appear, disappear, are picked up, put down, held up or vanish, and when people come, go or gather. Drives gaze-following. Frames stay on the phone.
- **Services tab**, the **activity chip** on the face, and an **animation browser** in the Moves tab.
- 44 new moves (`js/anim/moves2.js`).

**Part 2 (this release)**
- **Home Assistant sign-in** with your HA account (OAuth with PKCE; only a renewable refresh token is stored). A long-lived token still works. Room lookup for non-admin users. **Speakers** (Google Cast, Alexa via HA): volume, mute, pause, play, next. **Device status** questions. **Automations** (tap every time). A **Home tab** grouped by room. A "nobody seen for 30 minutes, lights still on" offer (you tap to turn them off).
- **Spotify** (Premium): play tracks, playlists, albums, artists, moods and Liked Songs; pause, resume, skip, volume, shuffle, repeat; list and switch devices. PKCE sign-in in the browser, no secret. A now-playing poller (5 s with the Music tab open, 10 s otherwise, 30 s when nothing plays, stopped when the page is hidden). A **Music tab**. Face reactions to songs and favourite artists.
- **Dance to the music** (`js/audio/beat.js`, `js/v5/dance.js`): microphone beat detector (tempo 70–180 BPM, calm/medium/energetic), eye pulses on beats and dance moves. Opt-in from the Music tab. Never speaks.
- **Sports** (`js/sports/`, `js/plugins/sports.js`): ESPN public feed, 11 leagues, followed teams (Eagles and Penn State football by default), team search, live scores, schedules, cheering with team-colour eyes, kickoff/final/close-game reactions, cheering settings, a **Sports tab**. Optional background alerts: `backend/sports-alerts/` (Cloudflare Worker + ntfy; not deployed).
- **Printer Watch** (`js/plugins/printer.js`, `js/printer/`, `js/ui/printer.js`): camera snapshot or MJPEG, optional Klipper/Moonraker status and webcam discovery, local picture checks (dark, frozen, stall, sudden change, spaghetti, possible smoke, looks finished), Moonraker states (done, paused, cancelled, error), alerts with thumbnails, tap-only pause/resume/cancel (permission off by default), an optional one-picture AI look via Groq (off by default), a **Printer tab**, and `tools/printer-bridge.py` (a tiny read-only CORS bridge for cameras).
- **Gesture games** (`js/v5/games.js`, `js/ui/games.js`): rock-paper-scissors (LOOI's move is fixed before you throw) and Simon says (levels, trick rounds, lives). A **Games tab** and an on-face overlay. Uses the hand model v4 already runs.
- **Teach an object** (`js/v5/objects.js`): learn, where, update, forget, list; rare "Is that your X?" recognition; **where did I last see it**; **water buddy** (counts lifts of a cup or bottle). A "Learned objects" block in the Memory tab with export.
- **Arbiter** (`js/persona/arbiter.js`): one gate for unprompted speech and faces, with priorities safety > alert > sports > music > social > idle, a busy queue, music and game rules, and user-adjustable weights.
- **Personality profile** (`js/persona/profile.js`): slowly drifting traits, running jokes (quote-checked), favourite artists, game stats, chat hours, mood history, **serious mode** (no jokes, calmer voice for 30 minutes).
- **Battery** (`js/v5/battery.js`): "hungry for power" at 25%, low at 15% (sleepy look, slower camera), critical at 5%, thanks when charging, full charge.
- **Focus timer** (`js/v5/focus.js`): Pomodoro with Do Not Disturb, pauses when you leave the camera view.
- **Me tab additions**: personality, interruption weights and recent decisions, battery, focus timer.
- **Eyes / Chat screen modes** (`js/v5/modes.js`, `js/ui/chatview.js`).
- **97 new moves** (`js/anim/moves3a.js` 38, `moves3b.js` 59): music, sports, modes, home, printer, battery, objects, games, focus, water and everyday life. Registry total: **314** (207 choreographed + 107 emoji-prop reactions). v4 had 173.
- Extra synthesized sounds (`js/audio/sfx2.js`): cheer, horn, buzzer, countdown, level-up and more.

### Changed v4 files
Each change is small and marked `v5` in a comment. Run `git diff main -- <file>` to see it.
- `js/app.js`: imports and calls `bootV5(...)` at the end; passes the sheet hook to `createUI`; during a gesture game, "stop" ends the game and LOOI's own countdown is not treated as a wake word or barge-in; sleeping or turning the mic off ends a running game; auto-sleep waits while a game runs.
- `js/voice.js`: one line so the personality can make the voice calmer (serious mode).
- `js/face.js`: `pulse()` so the eyes swell on a music beat.
- `js/vision.js`: the frame interval can be changed (battery saver slows it, games speed it up). Default is still 280 ms.
- `js/core/store.js`: v5's `objects` and `alerts` collections live in a separate database `looi5`; `looi` stays at version 1 and is opened without forcing a version. A one-time copy moves objects/alerts out of `looi` if a v5 test build had put them there. If another LOOI tab blocks the database, it now waits up to 15 s instead of falling back to memory-only.
- `js/memory/convo.js`: emits `convo:add` so the chat view and personality see new messages.
- `js/audio/sfx.js`: merges the v5 sounds from `sfx2.js`.
- `js/anim/choreo.js`: a move can be played in a given colour (eyes glow in the light's colour or your team's colour).
- `js/anim/registry.js`: merges the v5 move sets (`moves2`, `moves3a`, `moves3b`); a v5 move whose name is taken is skipped, never replaces a v4 move.
- `js/brain/tools.js`: confirmations can be async (so they can look something up first); `specs()` can send a subset of tools.
- `js/brain/ai.js`: sends the routed tool list; supports `request_tools`; the honesty guard knows the v5 verbs and ignores read-only tools as evidence.
- `js/brain/prompt.js`: a hook so v5 can add a few lines to the system prompt.
- `js/persona/director.js`: five more idle moves; during a gesture game LOOI does no idle moves and does not react to camera events.
- `js/ui/sheet.js`: one line that hands the tab hooks to v5.
- `package.json`: adds `jsdom` and `playwright` as dev dependencies (tests only).
- `tests/e2e.mjs`: runs on installed Edge/Chrome, stubs ESPN/Spotify/Open-Meteo, and adds the v5 checks.

### Fixed during testing
Found while building, reviewing and running the app in a real browser. A final review found and fixed 34 more defects; the notable ones are included here.
- **ESPN CORS (real browser):** `teams/<id>` and the teams lists send no CORS header to browsers (curl shows one, Chrome and Edge don't get it). Sports now uses only the scoreboard, game summary, team schedule and the common/v3 team search, which all work. ESPN's CDN also blocks headless browsers, so the browser test stubs it.
- **"Illegal invocation":** timer helpers written as `{set:setTimeout}` throw in Chrome when called as `timers.set(...)`. Fixed in the Services activity chip (it never hid), the Me-tab focus clock and the other feature files that used the pattern.
- **Tab bar:** with 13 tabs the v4 tab buttons squashed to unreadable widths. The row now scrolls sideways. The Me-tab quiet-hours row now fits a 360 px screen.
- **Sports double cheer:** two scores in the same poll could both cheer, because the cooldown was set only after the arbiter answered. An opponent's score also used up our cheer cooldown. Both fixed.
- **Postponed or cancelled games** were reported as "final, 0–0 tie". They now say "not played".
- **Spotify picked a device by itself** when nothing was playing, which could start audio on a TV or speaker you didn't name. It now only does that when there is exactly one choice; otherwise it asks which device.
- Spotify: a refused token could make the poller loop with no delay. It now stops and shows "sign in again".
- Home Assistant: `home_script` is now tap-only and runs only the script you approved. Tokens are tied to the HA host they were issued for (changing the URL to another host drops them). The Services On/Off buttons now check the state like voice commands do.
- Printer: the Moonraker API key is erased when the Moonraker host changes, so it is never sent to a new address. A camera picture that blocked pixel reading once no longer broke every later check. MJPEG streams stop downloading when the tab closes. Printer Watch no longer sits in a silent view-only state while showing "Watching".
- Honesty guard: covers the v5 verbs (played, paused, skipped, started, learned and more), still works when only read-only tools succeeded, and also works when tools are unavailable (degraded mode).
- Router: if the model calls a tool the router didn't send, the request is retried once with the full tool list instead of dropping all tools.
- Games: v4 auto-sleep no longer interrupts a game; games no longer cut off a printer alarm; cancelling while the camera starts no longer starts the game anyway.
- Spoken "Please tap Yes or No" no longer triggers barge-in.
- Beat detector: the `micMusic` flag no longer gets stuck on; stopping during start-up no longer leaves the mic open.
- Arbiter: safety and alert offers still show on the face when the mic is off; a speech that never ends no longer blocks all later offers (30 s limit).
- Battery: the critical warning is no longer lost while LOOI is asleep.
- Printer tab live view and the Music tab's fast polling stop when the sheet closes.
- Scene tracker: no stale tracks after the camera restarts.
- Focus timer: its Do Not Disturb is cleared after a reload.
- Serious mode was triggered by "help me with my homework" and "you're on fire today". The pattern is now stricter.
- Teach-an-object: non-Latin names (for example Japanese) overwrote each other. Fixed. Memory-tab edit/delete now target the exact row tapped.
- Chat view: your own half-finished speech could appear as something LOOI said. Fixed.

### Tested (what actually ran)
- **455 unit tests, all passing** (`npm test`). They cover every v5 feature with mocks: a fake Home Assistant server (REST, OAuth, WebSocket), fake Gmail/Calendar, a fake Spotify accounts service and Web API, saved real ESPN responses (11 files fetched 2026-11-30), scripted Moonraker and camera frames, synthetic microphone spectra, jsdom for every tab, and fake IndexedDB for the storage upgrade. Your v4 suites run too.
- **87 browser checks, all passing** (`node tests/e2e.mjs`) in installed Microsoft Edge: every tab renders cleanly, typed chat and tools, memory across reload, downloads, reminders, confirmations, wake word, moves, touch, the real MediaPipe models with a fake camera, Eyes/Chat switching (and it survives reload), and v5 tools answering honestly with nothing connected. Groq, ESPN, Spotify and Open-Meteo are stubbed.
- ESPN was called live once from Node (scores, schedule, team search) and its CORS behaviour was checked in a real browser.
- `tools/printer-bridge.py` was run locally against a fake camera.
- The chat layout was rendered in headless Chromium at 390×844.

### NOT tested (be skeptical)
- **Spotify** with a real account: sign-in, playback, devices, the playlist check, rate limits.
- **Home Assistant** for real: the login page, CORS on your setup, room lookup, token refresh, `/auth/revoke`.
- **Alexa / Google speakers** through HA: which ones show up and what they report.
- **Gmail and Calendar** with a real Google account and consent screen.
- **ESPN during a live game**: in-game data shape and how far the summary lags the scoreboard. The cheering logic ran only on synthetic sequences.
- **Moonraker and printer cameras**: real Klipper, real cameras, Chrome's local-network prompt, whether an `http://192.168…` picture loads on the https page. Detection thresholds are tuned on synthetic frames only.
- **Groq vision** (`qwen/qwen3.8-27b`, `reasoning_effort:'none'`).
- **Phone microphone and beat thresholds**: tuned on synthetic sounds; how a real room sounds is unknown.
- **Battery on the phone**: real BatteryManager levels and events.
- **MediaPipe on the phone**: speed, heat and battery, especially games at 150 ms per frame.
- **On-screen keyboard layout on Android** in Chat mode.
- The Cloudflare Worker for sports alerts was never deployed.

### Known limits and not built
- Watching (sports, printer, beat, reminders) only happens while LOOI is open on screen.
- Speakers can't be told to start a song through HA; use Spotify for that.
- Object recognition uses colour, so two similar objects (two blue mugs) can't be told apart; LOOI then stays quiet instead of guessing.
- Not built: reminders/briefings while the app is closed (needs a push server), PDF/DOCX files, real hardware control, Calendar write.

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
