# LOOI v5 developer contract (read before adding a feature)

LOOI is vanilla ES modules, no build step, deployed as static files on GitHub Pages, target Chrome on Android. Tests: `npm test` (node:test, fake-indexeddb, jsdom), `node tests/e2e.mjs` (Playwright; uses installed Edge/Chrome if Playwright's Chromium is not installed).

## Golden rules
1. **Additive.** Never remove v4 behaviour. Prefer new files. If a v4 file must change, change the fewest lines possible and say why in a comment.
2. **Never pretend.** A tool returns `{ok:true,...}` only after the real API confirmed it (or state was read back). Otherwise `{ok:false,error:'plain sentence'}`. Unsupported/unavailable things are shown as unsupported/unavailable, never faked.
3. **Every action goes through the tool registry** (`js/brain/tools.js`) → schema validation, confirmation gate, action log. Integrations are **plugins** (`js/plugins/manager.js`): permissions (default off for anything that changes things), status, connect/disconnect (disconnect erases local secrets).
4. **Sensitive confirmations are tap-only**: start the question with `TAP` from `js/plugins/manager.js`; voice "yes" is ignored for those.
5. **Untrusted text** (email, web, device names, song titles, team names from APIs) is only ever rendered with `textContent`/text nodes (`h()` helper does this). Never `innerHTML` with data.
6. **No secrets in the repo.** Client IDs are public identifiers (fine). Tokens live only on the device (`ctx.secret` via the plugin manager, localStorage prefix `looi5.`), never rendered back into the page, never logged.
7. **Camera and microphone data stay on the phone.** Only short text descriptions go to Groq. External image analysis only when the user switched it on for that feature, one frame per explicit request.
8. **Do not interrupt constantly.** Anything that wants to speak or emote unprompted goes through the **arbiter** (below), which applies quiet hours, do-not-disturb, budgets, cooldowns and priorities.
9. **Battery.** No tight polling loops. Event-driven where possible; pause polling when `document.hidden`.
10. Keep the AI provider (Groq) and model (`openai/gpt-oss-120b` + v4 fallbacks) unchanged.

## How a feature plugs in
Each feature exports `installX(F)` (pure wiring, may return an api object) and is called from `js/v5/boot.js` inside its own try/catch, so one broken feature never stops the others or v4.

`F` (the feature context) contains:
| key | what |
|---|---|
| `bus` | pub/sub (`js/core/bus.js`): `bus.on(type,fn)` returns an unsubscribe fn; `bus.emit(type,data)` |
| `store` | IndexedDB wrapper (`js/core/store.js`): kv `get/set/del`; collections `all/getOne/add/put/remove/clear/count/trim`. Collections: memory todos reminders notes files convo actions **objects alerts**. The v4 collections stay in the v4 database `looi` at version 1 (opened without forcing a version, so a rollback to v4 still works). v5's `objects` and `alerts` live in a separate database `looi5`; callers don't see the split. If another LOOI tab blocks an upgrade, `open()` waits up to 15 s before falling back to memory |
| `pm` | plugin manager. `pm.register(plugin)`, `pm.get(id)`, `pm.status(id)`, `pm.precheck(pl,{perm})`, `pm.note({id,tool,text,phase:'start'|'end',ok})` (activity chip + Services activity) |
| `tools` | tool registry (plugins register through `pm`, not directly) |
| `choreo` | animation gatekeeper: `choreo.play(id,{src:'ai'|'vision'|'idle'|'app',silent,force,queue,color:[r,g,b]})` → `{ok,reason}`; `choreo.idle`, `choreo.current`, `choreo.stop()` |
| `reg` | animation registry: `reg.get(id)`, `reg.has(id)`, `reg.all()` |
| `face` | canvas face: `setState(emotion)`, `gaze(x,y,ms)` (x,y in -1..1), `pulse(strength 0..1.5)` (v5: beat swell), `setTalking(b)` |
| `sfx` | `sfx.play(name)`; names in `js/audio/sfx.js` LIB plus `js/audio/sfx2.js` LIB2 |
| `env` | director environment: `mode()` ('off'|'asleep'|'awake'), `busy()`, `speaking()`, `idle()`, `muted()`, `camera()`, `personVisible()`, `wake()`, `say(text,emotion)` → Promise, `askEvent(text,label)` → Promise<'spoke'|'quiet'|'error'|'cancel'> (asks Groq to phrase a proactive line; the text must say `[event: ...]` and allow `[quiet]`), `toast(msg,{label,fn}?)` |
| `proactive` | v4 interruption policy: `decide({key,pri,cd,emote})`, `inQuietHours()`, `dndActive()`, `cfg` |
| `mood` | v4 mood engine: `event(kind)`, `s.energy`, `label()`, `like(cat)` |
| `memory`, `convo`, `tasks`, `notes`, `files`, `actionlog` | v4 modules |
| `ui` | `toast(msg,action)`, `confirm(q)` → Promise<bool>, `dot(id,state,title)`, `open(tab)`, `close()`, `render()` |
| `ext` | sheet hooks for tabs: `{R,TABS,render,close,confirm,toast,h,row,btn,input}`. Add a tab: `TABS.push(['key','Label']); R.key=async()=>[nodes]` |
| `tap` | `js/vision/tap.js` VisionTap: latest detections, hand landmarks, gesture, `grab(box)` pixels |
| `tracker` | `js/vision/scene.js` SceneTracker (events appear/disappear/pickup/place/held_up/vanished/person_enter/person_leave/approach/group) |
| `arbiter` | see below |
| `profile` | personality profile (see below) |
| `voice` | v4 Voice (`speaking`, `speak`, `stopSpeaking`) |
| `vision` | v4 Vision (`on`, `start()`, `stop()`, `interval` ms between frames, default 280) |
| `brain`, `director`, `typed` | v4 Brain, Director, and `typed(text)` (send text as if typed in chat) |
| `groqKey` | `()=>` the Groq key from localStorage (printer AI look) |
| `startCamera` | `async ()=>` turns the camera on only if it is off (the 📷 button toggles); call only from a user tap |
| `ha`, `spotify`, `sports`, `printer`, `games`, `objects`, `battery`, `focus`, `modes` | set by boot after each install (null if that feature failed). `beat` (`{start, stop, active, state()}`) is set by the dance feature |
| `now` | `()=>Date.now()` (inject a fake in tests) |

## Events on the bus (v5)
| event | payload |
|---|---|
| `convo:add` | conversation entry `{id,ts,role,text}` |
| `plugin:activity` / `plugin:done` / `plugin:blocked` / `plugin:changed` | from the plugin manager |
| `music:state` | `{playing,track,artist,album,art,progressMs,durationMs,device,source:'spotify',ts}` (only from real API responses) |
| `music:start` / `music:stop` / `music:track` | same payload, on transitions |
| `music:beat` | `{strength 0..1, bpm|null, energy:'calm'|'medium'|'energetic', bass 0..1}` (microphone beat detector, only while the user switched it on) |
| `beat:state` | same as `F.beat.state()`: `{active, music, bpm, energy, wakeWordPaused, paused, stoppedBy}` (start, stop, auto-stop, music found/lost) |
| `sports:score` | `{gameId,league,teamId,team,mine:boolean,kind,points,text,us,them,opponent,period,clock,eventLevel:boolean}` kind ∈ touchdown, field_goal, extra_point, two_point, safety, basket, three, free_throw, goal, run, score |
| `sports:final` | `{gameId,league,team,us,them,opponent,won:true|false|null}` |
| `sports:kickoff` | `{gameId,league,team,opponent}` |
| `sports:close` | `{gameId,league,teamId,team,short,color,opponent,us,them,period,clock}` (late close game, once per game). All `sports:*` payloads also carry `short`, `location`, `color` (hex) and, for scores, `playId`; `teamId`/`team` are always the followed team, `mine` says who scored |
| `printer:alert` | `{id,kind,severity:'info'|'warning'|'critical',confidence 0..1,message,frame?:dataURL,ts}` |
| `printer:state` | `{monitoring:'running'|'paused'|'stopped',camera:'ok'|'view-only'|'disconnected'|'unset',moonraker:{...}|null}` |
| `battery:change` | `{supported,level 0..1,charging}` |
| `game:start` / `game:end` | `{game:'rps'|'simon',score,...}` |
| `view:change` | `{view:'eyes'|'chat'}` |
| `object:learned` / `object:recognized` | learned object record / `{id,name,confidence}` |

## Arbiter (js/persona/arbiter.js)
One place that decides whether an unprompted reaction may speak, only emote, wait, or be dropped.
```js
arbiter.offer({cat, key, importance=.5, text, emotion, ask, label, move, moveOpts, cd, ttl=20000}) // -> {action:'speak'|'emote'|'queued'|'drop', reason}
```
- `cat` ∈ `safety` (printer problem) > `alert` (reminders, low battery) > `sports` > `music` > `social` (greetings, recognised object) > `idle`.
- `text` = a fixed line to say (`env.say`), or `ask` = an `[event: ...]` prompt for the AI to phrase (`env.askEvent`). `move` = choreo id played as the face reaction.
- Uses `proactive.decide` underneath (quiet hours, DND, budgets, per-key cooldown `cd`). Adds: category weights (user-adjustable), "user is busy" → queue up to `ttl`, music playing → only `alert`/`safety` or importance ≥ .7 may talk, already-mentioned keys are dropped, mood (grumpy/sleepy) lowers social/idle.
- `arbiter.context` (read): `{musicPlaying, micMusic, gameActive, view}`; features set flags with `arbiter.set('musicPlaying',true)`.

## Profile (js/persona/profile.js)
`profile.note(kind,data)`, `profile.promptLine()`, `profile.serious` (bool), `profile.voiceStyle(emotion)` → `{rate,pitch}` multipliers, `profile.idleWeights(pool)`.

## UI
- Tabs go in the ☰ sheet via `F.ext`. The face screen stays a face: at most a small button or overlay per feature.
- CSS: each feature ships its own file in `css/` and boot loads it (`<link>`), so features never edit the same stylesheet.
- Phone width is 360–412 px. Tap targets ≥ 40 px.

## Tests
- One test file per feature in `tests/`, `node:test` + `assert/strict`. Use `tests/helpers.js` (`freshStore`, `memStore`, `mockFetch`). Pure logic first (inject `now`, `fetch`, random), then a small jsdom test for the tab.
- Mocked tests prove our logic, not the live service. Say so.
