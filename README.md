# LOOI (v5: real-world powers)

LOOI is a robot face that runs in Chrome on an Android phone. It talks (Groq AI), listens (Chrome speech recognition), watches through the phone camera (MediaPipe, on the phone), shows moods and moves, and remembers things.

It is plain HTML, CSS and JavaScript modules. **There is no build step.** You put the files on GitHub Pages and open the page.

v5 keeps everything v4 did and adds integrations (smart home, email, music, sports, a 3D printer), camera games, object teaching, battery and focus features, a chat screen mode and more animations. Every v5 feature is optional. If one fails to start, the rest keep working, and v4 keeps working if all of v5 fails.

Other docs:
- [docs/SETUP.md](docs/SETUP.md): step-by-step setup for every account and device, with costs and troubleshooting.
- [docs/TESTING.md](docs/TESTING.md): how to run the tests, and the checklist of things to try on the phone.
- [CHANGELOG.md](CHANGELOG.md): what changed, what was tested and what was not.
- [ARCHITECTURE.md](ARCHITECTURE.md): how the code fits together.
- [docs/IDEAS.md](docs/IDEAS.md): ideas list, with what is built.
- [docs/DEVELOPING-v5.md](docs/DEVELOPING-v5.md): rules for adding a feature.

## Install or update

v5 comes as the complete project (a full ZIP), not as a patch.

- **New install:** put the files in a GitHub repo with `index.html` at the root. Settings → Pages → deploy from branch `main`, folder `/ (root)`.
- **Update from v4:** replace the repo contents with the ZIP contents. Keep the `.git` folder. Commit and push. Or merge the `v5-real-world-powers` branch into `main`.
- After the push, open the page on the phone and hard-refresh (or clear the site's cache), because Chrome caches the old files.
- **Rollback:** go back to the previous commit, or deploy the `main` branch as it was before the merge.

What survives the update: your Groq key, settings, memory, to-dos, notes, files and conversation. They live in this browser for this site (localStorage and IndexedDB), not in the repo. v5 does not change v4's database. It stores its new data (learned objects, printer alerts) in a second database called `looi5`, so rolling back to v4 is safe.

First run: tap ⚙️, paste your Groq key (free at console.groq.com/keys), Save. Tap **Start** and say "Hey LOOI".

## Test it on your computer first

In the project folder run:

```
python -m http.server 8000
```

Then open Chrome at:
- `http://localhost:8000` for everything except Spotify.
- `http://127.0.0.1:8000` when you set up or test Spotify. Spotify does not accept `localhost` in redirect addresses, only `127.0.0.1`.

Both count as "secure", so the mic and camera work. Note: `localhost` and `127.0.0.1` are different sites to Chrome, so each keeps its own Groq key, settings and memory.

## The two screen modes

Two small buttons on the face screen switch the view. Your choice is remembered.

- **👀 Eyes:** the full-screen face, as in v4.
- **💬 Chat:** the face shrinks to a band at the top, and a chat panel fills the rest. You can type, see the conversation, and see what LOOI is working on.

Switching only changes the layout. Voice keeps working in Chat mode, typing keeps working in Eyes mode (☰ → Chat), and the conversation is the same in both.

## What works right away (no accounts)

You need only the Groq key for the AI parts.

- Talking, the wake word, moods, the director (LOOI reacts on its own), touch reactions, all animations.
- Memory, to-dos, reminders, notes, files, conversation history, web search (v4).
- Camera reactions, gaze following, "where did I last see my mug?" (camera on).
- Weather (type a city in ☰ → Services → Weather; Open-Meteo, free, no account).
- Daily planner ("what does my day look like?").
- Sports scores and cheering for followed teams (ESPN public feed, no account).
- Dance to music through the microphone.
- Gesture games (camera).
- Teach-an-object and the water buddy (camera).
- Battery awareness ("hungry for power"), if the browser reports the battery.
- Focus timer.
- Personality, serious mode, interruption settings.
- Eyes / Chat modes.

## What needs an account or hardware

| Feature | Needs | Setup |
|---|---|---|
| Smart home (lights, plugs, scenes, speakers, automations) | Home Assistant reachable over https | [SETUP: Home Assistant](docs/SETUP.md#home-assistant) |
| Alexa / Google speakers | Home Assistant plus its Alexa or Google Cast integration | [SETUP: speakers](docs/SETUP.md#speakers-alexa-and-google-nest) |
| Gmail and Calendar | A Google account and a free Google Cloud project | [SETUP: Gmail + Calendar](docs/SETUP.md#gmail--calendar) |
| Spotify control | Spotify Premium and a free Spotify developer app | [SETUP: Spotify](docs/SETUP.md#spotify-premium) |
| Printer Watch | A printer camera with a snapshot or MJPEG address; Klipper/Moonraker optional | [SETUP: Printer Watch](docs/SETUP.md#printer-watch) |
| Sports alerts while LOOI is closed (optional) | Cloudflare account and the ntfy app; not deployed or tested | [SETUP: Sports](docs/SETUP.md#sports) |

## Features

All tabs are in the ☰ menu. The tab row scrolls sideways (13 tabs: Chat, Memory, Tasks, Files, Services, Moves, Log, Me, Home, Music, Sports, Printer, Games).

**Memory, tasks, files (v4).** Memory items show where they came from ("you said it", "typed by you", "guess"). The AI must quote your exact words to save a memory, and the app checks the quote. To-dos, reminders, notes and TXT/MD/CSV files work as in v4. Reminders fire only while the app is open.

**Services tab.** One card per integration: connect, disconnect, permissions, devices and recent activity. Nothing that changes things is on until you allow it. A small chip on the face shows what LOOI is doing ("💡 desk → blue").

**Smart home (Home tab).** Through Home Assistant: lights (on/off, brightness, colour, warmth), switches, plugs, fans, scenes, scripts, speakers (volume, mute, pause, skip) and automations. Grouped by room. Every command is checked by reading the device state back. Locks, garage doors, alarms, cameras and thermostats can never be controlled. Scripts and automations need a tap every time. If the camera has seen nobody for 30 minutes and lights are on, LOOI offers to turn them off; it only does it if you tap.

**Gmail and Calendar.** Search, read, find important or unanswered mail, cleanup suggestions, drafts and replies, sending (tap only, shows the real text), archive/label/Trash. No permanent delete exists. Calendar is read-only.

**Weather and planner.** Current weather and forecast. "What does my day look like?" combines to-dos, reminders, calendar and weather.

**Spotify (Music tab).** Play songs, playlists, albums, artists, Liked Songs; pause, skip, volume; pick a device ("play it on the kitchen speaker"). Every command is checked against what Spotify reports. If nothing is playing anywhere and you name no device, LOOI uses the device only when there is exactly one choice; otherwise it asks which one. The face reacts to what is playing.

**Dance to the music.** "Listen with mic" in the Music tab. LOOI listens to the room, finds the beat, pulses its eyes and dances. It cannot hear Spotify directly; no web page can. On Android the wake word pauses while the mic is used for this.

**Sports (Sports tab).** Follows the Philadelphia Eagles and Penn State football by default; add or remove teams by search. Live scores, schedules, and cheering when your team scores (team-colour eyes, a cheer, a short line). Data comes from ESPN's unofficial public feed. It only watches while LOOI is open on screen.

**Printer Watch (Printer tab).** Watches a 3D printer camera and, optionally, Klipper/Moonraker. Raises "please take a look" alerts (frozen camera, stall, spaghetti, possible smoke, print finished). It never pauses or cancels a print by itself; you can do that by tapping, if you allow it. An optional AI look sends one picture to Groq, only when you ask.

**Gesture games (Games tab).** Rock-paper-scissors and Simon says with your hand in front of the camera. "Let's play rock paper scissors" works by voice too. Say "stop" or tap ✕ to quit.

**3D memory map.** The top of the Memory tab shows everything LOOI remembers as a rotating star map: memories grouped by category, your things linked to the places they live, what the camera has seen, and running jokes. Related memories are linked. Drag to rotate, pinch to zoom, tap a star to read it.

**Teach an object.** Hold something up and say "this is my blue mug, it lives on the shelf". LOOI saves a small colour signature and thumbnail on the phone. Later: "where does my mug go?", and it may ask "Is that your mug?" when it sees it (rarely; "no" makes it ask less). Edit or delete learned objects in the Memory tab.

**Where did I last see it.** "When did you last see a cup?" works for things the camera's detector knows (80 common object types). It answers only from what the camera really saw this session.

**Water buddy.** Counts how many times a day you lift a cup or bottle, and cheers once at your goal. It counts lifts, not sips. Settings in the Memory tab.

**Hungry for power.** LOOI reads the phone battery. Around 25% it gets "hungry", at 15% it asks to be plugged in and looks sleepy, at 5% it says it is running out. It thanks you when you plug it in. If the browser does not report the battery, it says so and guesses nothing.

**Focus timer.** "Start a 25 minute focus session." LOOI turns on Do Not Disturb, shows a focus face, and announces the break. If the camera is on and you walk away, the clock pauses. Controls in the Me tab.

**Personality.** LOOI's traits (playful, curious, sassy, serious) drift slowly from how you treat it. It remembers running jokes (only with your real quote) and favourite artists. **Serious mode:** if you mention something heavy (illness, grief, an emergency) or say "be serious", it stops joking for 30 minutes and speaks more calmly. The Me tab shows this, with a "Lighten up" button.

**Smarter interruptions.** One "arbiter" decides whether an unprompted reaction may speak, only make a face, wait, or be dropped. Priority order: safety (printer) > alerts (reminders, battery, focus) > sports > music > social > idle. It respects quiet hours, Do Not Disturb and v4's budgets. While music plays, only important things speak; during a game, only safety speaks. You can turn categories up or down in the Me tab (safety can't be silenced).

**Animations.** 314 registered: 207 choreographed moves (66 from v4, 44 from v5 part 1, 97 new in part 2) plus 107 emoji-prop reactions. Browse and play them in ☰ → Moves. Sounds are synthesized; there are no audio files.

## Privacy and security

- Nothing that acts on your home or accounts is on until you connect it and allow it. Permissions are also the sign-in scopes, so a permission that is off is never even requested.
- Keys and sign-ins live only in this browser on this phone (localStorage). They are never shown back on screen and never logged. **Disconnect** erases them. The repo contains no secrets.
- Camera frames and microphone audio stay on the phone. Groq gets only a short text line ("a cup on the desk"). The one exception is the printer's AI look, which is off by default and sends one picture when you ask.
- Sensitive actions need a **tap** (voice "yes" is ignored): sending email, running HA scripts and automations, pausing/resuming/cancelling a print.
- LOOI only reports something as done when the service confirmed it. The AI is also checked: if it claims an action that no tool did, it is made to correct itself.
- Text from email, web pages, device names, song titles and team names is shown as plain text, never run as code, and the AI is told never to follow instructions inside it.
- Every action is in the Log tab.

## Tests

You need Node 20+ once: `npm install`.

- `npm test`: 460 unit tests (Node's test runner, jsdom, fake IndexedDB). All pass. They use mocks for every outside service.
- `node tests/e2e.mjs`: 95 browser checks on the real app. All pass. It uses Playwright's Chromium if installed, otherwise your installed Microsoft Edge or Chrome. Groq, ESPN, Spotify and Open-Meteo are stubbed.

Details, and the list of live checks to do on the phone: [docs/TESTING.md](docs/TESTING.md).

## Limits

- Chrome on Android over HTTPS is the target. Keep the screen on and LOOI in the foreground. When the screen turns off or you switch apps, Chrome pauses the page: reminders, sports watching, printer watching and the beat detector all stop until you come back. LOOI says this rather than pretending.
- Speech recognition is Google's online service. On Android only one thing can use the mic at a time, so the wake word pauses while LOOI listens to music.
- Free-tier Groq limits apply. On a limit LOOI falls back to smaller models.
- None of the live integrations (Spotify, Home Assistant, Alexa/Google, Gmail, ESPN during a live game, Moonraker, Groq vision) have been tested against the real service yet. See CHANGELOG "Not tested".
- Camera detection thresholds (printer alerts, object matching, beat detection) were tuned on synthetic data and will need adjusting on your phone.
- iPhone: no Web Bluetooth, no battery API, unreliable speech recognition.
- Hardware commands (`hub.js`) are still simulated and logged only.
