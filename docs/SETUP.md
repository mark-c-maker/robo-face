# LOOI v5 setup guide

Every integration is optional. Set them up in ☰ → **Services** (and the matching tab). Nothing that changes things is on until you connect it and allow it. **Disconnect** erases that service's keys from this phone.

## Integration status

| Feature | Works immediately? | Needs | Tested live? |
|---|---|---|---|
| AI chat and voice | after you paste a key | free Groq key | v4 only; v5 tested with a scripted Groq |
| Weather | yes, after you type a city | nothing | no (mocked) |
| Daily planner | yes | nothing (adds calendar/weather if connected) | no (mocked) |
| Sports scores and cheering | yes | nothing (ESPN public feed) | partly: ESPN called live once, no live game |
| Sports alerts while closed | no | Cloudflare account, ntfy app | no, never deployed |
| Dance to the music | yes | microphone permission | no (synthetic sound) |
| Gesture games | yes | camera | no (fake frames) |
| Teach-an-object, last seen, water buddy | yes | camera | no (fake frames) |
| Battery ("hungry for power") | yes, if the browser reports it | nothing | no (mocked battery) |
| Focus timer | yes | nothing | no (mocked) |
| Eyes / Chat modes | yes | nothing | in a desktop browser only, not on Android |
| Home Assistant (lights, plugs, scenes, scripts) | no | HA over https + one CORS setting | no (mock HA) |
| Alexa / Google speakers | no | HA + Alexa Devices or Google Cast integration | no |
| Gmail + Calendar | no | Google account + free Cloud project | no (mock Google) |
| Spotify | no | Spotify Premium + free developer app | no (mock Spotify) |
| Printer Watch | no | camera snapshot/MJPEG address; Moonraker optional | no (synthetic frames) |
| Printer AI look | no, off by default | Groq key (same as chat) | no |

"No (mocked)" means the code passed tests against a fake version of the service. Expect small surprises with the real thing. The checklist in [TESTING.md](TESTING.md) walks you through each one.

## Where you run LOOI
- **Phone:** your GitHub Pages address, e.g. `https://YOURNAME.github.io/robo-face/`. Its *origin* is `https://YOURNAME.github.io` (no path, no trailing slash). Several steps below ask for the origin.
- **Computer test:** `python -m http.server 8000` in the project folder. Use `http://localhost:8000` in general, and `http://127.0.0.1:8000` for Spotify (Spotify refuses `localhost`). These are two separate sites to Chrome: each has its own key, settings and memory.

---

## Groq (the AI)
- **What it does:** LOOI's brain: replies, tool calls, web search. Also the printer's optional AI look.
- **Cost:** free tier. **Account:** yes (free). **Payment method:** no. **Backend:** no.
- **Steps:**
  1. Go to console.groq.com/keys, sign in, create a key.
  2. In LOOI tap ⚙️, paste the key, tap Save.
  3. Leave Model empty (uses `openai/gpt-oss-120b`). On a rate limit LOOI falls back to `openai/gpt-oss-20b`, then `llama-3.3-70b-versatile`.
- **Verify:** tap Start, say "Hey LOOI, what time is it?" The AI dot turns on and LOOI answers.
- **Disconnect:** clear the key field in ⚙️ and Save. Delete the key at console.groq.com/keys to kill it everywhere.
- **Troubleshooting:** "rejected the key" = make a new key. Rate-limit messages = wait a minute; check console.groq.com/settings/limits.

---

## Home Assistant
- **What it does:** lights (on/off, brightness, colour, warmth, presets), switches, plugs, fans, scenes, scripts, speakers, automations, "turn everything off", "what's on?". The **Home tab** shows your devices by room.
- **Cost:** free (Home Assistant is free). Remote access may cost money: Nabu Casa is US$6.50/month (31-day trial, no card); Tailscale's personal plan is free.
- **Account:** your HA user. **Payment method:** no (unless you choose Nabu Casa). **Backend:** your own HA; nothing else.

### What you need
- A running Home Assistant that your phone can reach over **https**. LOOI's page is https, so Chrome blocks a plain `http://192.168…` HA address. Options:
  - Nabu Casa remote URL (`https://….ui.nabu.casa`).
  - Tailscale with HTTPS (Tailscale Serve, `https://<name>.<tailnet>.ts.net`). The phone runs the Tailscale app.
  - A reverse proxy with a real certificate.
- Don't assume port 8123. New HA OS installs (2026.8+) use port 80.

### Steps
1. **Allow LOOI's site in HA (CORS).** Without this, sign-in works but reading and switching devices fails.
   - HA 2026.8 or newer: Settings → System → Network → HTTP server → More options → **CORS allowed origins**. Add your origin, e.g. `https://YOURNAME.github.io` (no path, no trailing slash). Save, then **confirm within 5 minutes**, or HA undoes the change.
   - Older HA: in `configuration.yaml` under `http:` add `cors_allowed_origins:` with the same origin, then restart.
2. **Connect.** In LOOI: ☰ → Services → Home Assistant → type the URL (`https://…`) → **Connect**. You go to HA's own login page. Sign in. You come back to LOOI and see "Home Assistant connected".
   - This is the recommended way. LOOI keeps only a renewable sign-in on this phone.
   - Alternative: paste a long-lived token (HA profile → Security → Long-lived access tokens) in the token field instead of signing in.
3. **Rooms.** LOOI reads HA's areas. If your HA user is not an admin, it uses another lookup that needs the https URL (it may take a few seconds the first time). You can also set a room per device in Services.
4. **Choose devices.** In Services → Home Assistant, tick the devices LOOI may control. Only lights are ticked by default. Switches, plugs, fans, scenes, scripts, speakers and automations stay off until you tick them. Add nicknames ("my desk lights") and a **default room** (used for "turn on the lights").
5. **Permissions.** On by default: see devices, control lights and ticked switches, activate ticked scenes. Off by default: run scripts, control speakers, run automations. Scripts and automations need a **tap** every time (voice "yes" doesn't work for them).

### Verify
- "Turn on the bedroom lights", "set the desk lights to blue", "what lights are on?".
- Open ☰ → Home: devices appear by room, and taps work.
- If the camera sees nobody for 30 minutes and lights are on, LOOI offers to turn them off. Nothing happens unless you tap.

### What it can never do
Locks, garage doors (covers), alarms, cameras and thermostats are unreachable, even if you ask. There is no "delete" anything.

### Disconnect / revoke
Services → Home Assistant → Disconnect. This revokes the sign-in at HA and erases the token on this phone. To be thorough, check your HA profile → Security for leftover refresh tokens or long-lived tokens and delete them. If you change the HA URL to a different host, LOOI drops the old sign-in and asks you to connect again.

### Troubleshooting
- "Couldn't reach Home Assistant": the URL must be https and open on the phone's browser; check the CORS origin (exact, no slash); check you confirmed the network change within 5 minutes.
- Signed in but no devices: CORS is missing (sign-in doesn't need it; device calls do).
- "Sign in again": a sign-in unused for 90 days expires at HA. Tap Connect.
- No rooms: give your HA user admin rights, or set rooms per device in Services.

## Speakers: Alexa and Google Nest
LOOI controls speakers **through Home Assistant**. It never asks for your Amazon or Google password; brand logins happen inside HA.
- **Google Nest / Google Home / Chromecast:** add HA's official **Google Cast** integration (local, same Wi-Fi). The speakers become `media_player` devices.
- **Amazon Echo:** add the official **Alexa Devices** integration (Amazon email, password and an authenticator-app code; cloud based), or the unofficial HACS **Alexa Media Player** (Amazon can break it at any time).
- Then in Services → Home Assistant: tick the speakers, and turn on the permission "Control speakers you enabled".
- **What works:** volume, volume up/down, mute, unmute, pause, play, stop, next, and "what's playing on the kitchen speaker?". Volume of 90% or more asks first.
- **What doesn't:** HA speakers can't be told to start a particular song. Use Spotify for that. A speaker that is off or idle often reports no volume; LOOI says so instead of guessing.
- **Lights that live only in the Alexa or Google Home app** are invisible to HA. Add them with their brand's own HA integration (Hue, LIFX, TP-Link, Tuya, …) or share them to HA through Matter.

---

## Gmail + Calendar
- **What it does:** search and read mail, find important or unanswered mail, cleanup suggestions, drafts and replies, sending (tap only), archive/label/mark read/Trash. Reads your Google Calendar. No permanent delete exists.
- **Cost:** free. **Account:** a Google account plus a free Google Cloud project (about 10 minutes). **Payment method:** no. **Backend:** no.
- **School or work accounts:** an account managed by a school or employer may block personal Cloud projects or unverified apps. If you hit "access blocked" or "admin policy", use a personal Gmail account.

### Steps
1. console.cloud.google.com → create a project (e.g. "LOOI").
2. APIs & Services → Library → enable **Gmail API** and **Google Calendar API**.
3. OAuth consent screen (Google Auth Platform): user type **External**, app name "LOOI", your email. Publishing status **Testing**. Add **your own Gmail address as a test user**.
4. Credentials → Create credentials → **OAuth client ID** → **Web application**. Under *Authorized JavaScript origins* add `https://YOURNAME.github.io` (and `http://localhost:8000` for computer tests). Leave redirect URIs empty. Copy the **Client ID** (public, not a secret).
5. LOOI: Services → Google → paste the Client ID → choose permissions → **Connect**. Read mail and read calendar are on. Drafts, organize and send are **off** until you tick them. Google shows "hasn't verified this app": Advanced → continue (it's your own project).
6. Sign-in lasts about an hour. When it expires, LOOI shows a **Sign in** button (Google's popup needs a tap).

### Verify
"Do I have any important emails?", "find the email about my LEGO order", "draft a reply saying I'll be there", "what's on my calendar today?".

### Disconnect / revoke
Services → Google → Disconnect (revokes the token). Also remove LOOI at myaccount.google.com/permissions.

### Troubleshooting
- "Access blocked / origin mismatch": the Authorized JavaScript origin must match the page origin exactly (scheme + host, no path).
- "Access blocked: admin policy": use a personal Gmail (see above).
- "This app is blocked" for your account: add yourself as a test user (step 3).

---

## Weather
- **What it does:** current weather and forecast; "do I need an umbrella?"; feeds the planner and weather faces.
- **Cost:** free. **Account:** no. **Payment method:** no. **Backend:** no (Open-Meteo).
- **Steps:** Services → Weather → type a city ("Palmyra, PA") → Connect. Units: us or metric. You can also ask about any other city by name.
- **Privacy:** only the place name or coordinates are sent.
- **Verify:** "What's the weather?"
- **Disconnect:** clear the city. **Troubleshooting:** "couldn't find a place": add the state or country ("Springfield, IL").

---

## Spotify (Premium)
- **What it does:** play songs, playlists, albums, artists, moods and Liked Songs; pause, resume, skip, previous, volume, shuffle, repeat; list devices and move playback ("play it on the Echo"). The Music tab shows what's playing. LOOI's face reacts to songs.
- **Cost:** needs **Spotify Premium** (the app owner must have Premium, and playback control needs Premium). The developer app is free.
- **Account:** your Spotify account and a free developer app. **Payment method:** only your existing Premium. **Backend:** no (sign-in runs in the browser with PKCE; no secret).

### Spotify's rules for personal apps (2026)
- Your app runs in **Development Mode**: up to **5 users**, and the owner needs Premium.
- A sign-in lasts at most **6 months**. Refreshing doesn't extend it. LOOI warns 14 days before, then you tap Connect again.
- Spotify-made editorial playlists may not play for Development Mode apps; your own playlists work. LOOI prefers playlists made by users when it searches.
- Spotify does not let web pages analyse its audio. Dancing uses the microphone instead.

### Steps
1. Open ☰ → **Music**. It shows the exact **Redirect URI** for the page you are on, with a Copy button. It is your page address without `index.html`, e.g. `https://YOURNAME.github.io/robo-face/`. For a computer test it is `http://127.0.0.1:8000/` (open LOOI at 127.0.0.1, not localhost).
2. On a computer: developer.spotify.com/dashboard → Create app → tick **Web API** → add that Redirect URI exactly. Add the computer one too if you test locally.
3. User Management: add the Spotify account you listen with (yourself).
4. Copy the app's **Client ID** into the Music tab → **Connect Spotify**. Approve at Spotify; you come back to LOOI.
5. Permissions (Services → Spotify): see what's playing, control playback, read playlists and liked songs. All three are on; turn off any you don't want.

### Devices
- Spotify only lists devices that are awake. **Open Spotify on the phone (or play something) first.**
- **Amazon Echo** usually appears as a Spotify Connect device once Spotify is linked in the Alexa app; it may come and go.
- **Google Nest / Cast** speakers often appear only while something is already casting to them.
- If nothing is playing and you don't name a device, LOOI only picks one when there is exactly one choice. Otherwise it asks "Which device?".

### Verify
"Play some lo-fi", "pause", "next song", "what's playing?", "play it on [device]". The Music tab shows the song and device.

### Disconnect / revoke
Music tab or Services → Disconnect (erases the tokens on this phone). To remove access completely: spotify.com/account/apps → remove LOOI.

### Troubleshooting
- "INVALID_CLIENT: Invalid redirect URI": the URI in the dashboard must match the Music tab's text exactly (including the trailing slash; `127.0.0.1`, not `localhost`).
- "No Spotify device is active": open Spotify on a device first.
- "Premium is needed": check the account you signed in with.
- "Spotify quota reached": LOOI pauses its polling for 15 minutes. Your own commands still go through.
- "Sign in again" after months: the 6-month limit; tap Connect.

---

## Dance to the music
- **What it does:** listens to the room through the microphone, finds the beat (70–180 BPM) and energy, pulses the eyes on beats and dances. It never speaks while doing this.
- **Cost:** free. **Account:** no. **Backend:** no. Audio is never recorded or sent anywhere.
- **Steps:** ☰ → Music → **Listen with mic** → allow the microphone. A small 🎵 ■ button appears on the face; tap it to stop. After the first tap you can also say "dance to this" or "stop listening".
- **On Android:** only one thing can use the mic. While LOOI listens to music, the **wake word is paused** (a toast says so). Stopping gives the mic back to the wake word. Tapping Start/Wake also stops listening first.
- Music is detected after about 4–7 seconds of a steady beat; talking is not treated as music. Listening stops by itself after 30 minutes without music, and pauses while the screen is off.
- **Verify:** play music near the phone; the eyes should pulse within a few seconds.
- **Troubleshooting:** no reaction = music too quiet or too far away. Test first with music from another speaker, not from the phone itself. While the mic is open, Android may switch to "call audio", so volume keys and LOOI's voice may sound different. If beats are missed or invented, the thresholds need tuning (they were set on synthetic sound).

---

## Sports
- **What it does:** live scores, schedules and results for followed teams; cheers when your team scores (team-colour eyes, a move, a short line); reacts to kickoff, final, close games and opponent scores. Default teams: **Philadelphia Eagles** and **Penn State football**.
- **Cost:** free. **Account:** no. **Payment method:** no. **Backend:** no.
- **Data source:** ESPN's public site feed. It is **unofficial**: no key, no guarantee, it can change or stop. Personal, low-volume use only. Scores lag TV by up to a minute, and a cheer can come about 20 seconds after that.
- **Only while LOOI is open on screen.** Polling: every 20 s during your game, every 10 min on game day, hourly otherwise. It stops when the page is hidden.

### Steps
1. ☰ → **Sports**. Your teams are listed.
2. Add a team: type its name, pick a league (NFL, college football, NBA, WNBA, men's/women's college basketball, MLB, NHL, men's college hockey, MLS, Premier League), add. Or say "follow the Phillies".
3. Cheering settings: watch live scores; cheer when we score; say it out loud; animate; intensity (low/normal/hype); seconds between cheers (default 45); major scores only; which sports to watch.
4. Quiet hours: LOOI never speaks, the move plays silently.

### Verify
"How are the Eagles doing?", "when do Penn State play next?". During a real game, keep LOOI open and wait for a score.

### Optional: alerts while LOOI is closed
`backend/sports-alerts/` is a Cloudflare Worker that checks scoreboards every minute and sends a push to the **ntfy** app on kickoff, scores and finals. **It is not deployed and has never been tested live.** It doesn't make LOOI cheer; it only sends phone notifications.
- **Cost:** free plans. Cloudflare Workers free: 5 cron triggers (uses 1), 100,000 requests/day, 10 ms CPU per run. ntfy.sh without an account: 250 messages/day, rate-limited per IP (shared Cloudflare IPs can hit limits; a free ntfy account token avoids that).
- **Account:** Cloudflare (free, no card for the free plan) and the ntfy app. **Backend:** yes, this Worker.
- **Steps:** follow `backend/sports-alerts/README.md` (install wrangler, create a KV namespace, set a long random `NTFY_TOPIC` as a secret, deploy).
- **Remove:** `wrangler delete`, delete the KV namespace, unsubscribe in ntfy.

### Troubleshooting
- "Live scores are unavailable": ESPN didn't answer. LOOI won't make scores up.
- No cheer: check the settings, quiet hours, Do Not Disturb, and that LOOI was open and on screen.
- A score that happened while LOOI was closed is not announced when you reopen it (on purpose).

---

## Printer Watch
- **What it does:** watches your 3D printer camera and raises "please take a look" alerts: dark picture, frozen camera, stalled print, sudden change (part may have come loose), spaghetti, possible smoke, looks finished. With Klipper/Moonraker it also shows state, progress, temperatures and ETA, and announces done, paused, cancelled and error. Alerts keep a small picture. **LOOI never pauses or cancels a print by itself.**
- **Cost:** free. **Account:** no. **Payment method:** no. **Backend:** no, but see "Automatic checks need CORS".
- **Only while LOOI is open on screen.** When the screen turns off, checks stop until you return.

### What you need
- A camera address that gives a **JPEG snapshot** or an **MJPEG stream** over http(s). For crowsnest/Mainsail/Fluidd it is usually `http://<printer-ip>/webcam/?action=snapshot` (or `?action=stream`). RTSP is not supported by browsers.
- Use the **IP address** (like `http://192.168.1.50/…`) or a `.local` name. Chrome then allows the https page to reach it after asking about **devices on your local network** (Local Network Access). Allow it.

### Steps
1. ☰ → **Printer** → Settings: camera address, camera type (detect / snapshot / MJPEG). Save. Tap **Test connection** (this is when Chrome asks for local-network access).
2. Optional **Moonraker**: address like `http://192.168.1.40`. Tap "Find cameras from Moonraker" to fill the camera address. In `moonraker.conf` under `[authorization]`:
   - `cors_domains:` add your origin exactly, e.g. `https://YOURNAME.github.io`. No wildcards (`*.github.io` would let every GitHub Pages site control your printer).
   - Prefer an **API key** (paste it in LOOI) over putting the phone's subnet in `trusted_clients`: a trusted subnet trusts every web page the phone opens. The key stays on the phone, is sent only to the Moonraker address, and is erased if you change that address to another host.
3. Drag a **watch area** around the print bed. Set seconds between checks (default 20) and sensitivity.
4. Tap **Start**. Monitoring resumes after a reload.
5. Optional **pause/resume/cancel** from LOOI: Services → Printer → allow "Pause, resume or cancel prints". Each one needs a tap. Cancel warns that it can't be undone.

### Automatic checks need CORS
To check pictures, LOOI must read their pixels, and the camera must allow it with a CORS header. Most cameras don't. Then the Printer tab says **view-only**: it shows the picture but can't check it. Fixes:
- crowsnest/ustreamer: add `--allow-origin=https://YOURNAME.github.io` (custom flags in the `[cam]` section).
- Or run the bridge on a computer on your Wi-Fi: `python tools/printer-bridge.py --camera "http://192.168.1.50/webcam/?action=snapshot" --origin https://YOURNAME.github.io`. Use the address it prints (e.g. `http://192.168.1.20:8089/snapshot.jpg`). Camera passwords go in the `CAMERA_USER` / `CAMERA_PASS` environment variables, not the command line. It serves one fixed picture, read-only, to your site only.
- Or self-host LOOI on your home network (served from a computer or the Pi), which avoids these limits.

### Away from home
Never port-forward the camera, printer or bridge to the internet; they usually have no password. Use a private tunnel such as **Tailscale**.

### Optional AI look
Off by default (Printer tab → "Allow an external AI look"). When on, and only when you ask ("ask the AI to look at my print"), LOOI sends **one** picture to Groq's vision model (`qwen/qwen3.8-27b`, a preview model; you can change the id). The answer is labelled as an AI opinion and can be wrong. Uses your Groq key.

### Verify
Test connection shows "camera ok" (or "view-only" with the reason). "How's my print?" answers from the camera and Moonraker. Cover the camera: a "dark" alert should appear after a few checks.

### Disconnect
Printer tab → Stop; "Forget API key"; clear the addresses. Services → Printer → Disconnect.

### Troubleshooting
The tab gives a plain reason for each problem: mixed content (use the IP address), view-only (CORS, see above), unreachable (same Wi-Fi? local-network access allowed in site settings?), needs a password (use the bridge), not an image (use the snapshot address), timeout. Expect false alarms at first (bed movement, auto-exposure, lighting); thresholds were tuned on synthetic pictures. Try "low" sensitivity and a tight watch area.

---

## Battery ("hungry for power")
- **What it does:** reads the phone's battery. About 25%: "getting hungry for power". 15%: asks to be plugged in, looks sleepy, slows the camera to save power. 5%: "really running out". Thanks you when you plug in, and when full.
- **Cost / account / backend:** none.
- **Steps:** nothing. Settings (on/off, thresholds, power saver) are in ☰ → Me → Battery.
- **Verify:** ☰ → Me shows the battery level, or "not supported" if the browser doesn't report it. Ask "how's your battery?".
- **Notes:** each warning fires once per discharge; spoken warnings are at least 20 minutes apart. While LOOI sleeps, only the critical warning speaks. Desktop browsers may report a battery too; iPhone and Firefox don't.

## Gesture games
- **What it does:** rock-paper-scissors (✊ rock, ✋ paper, ✌️ scissors) and Simon says (one finger, thumbs up/down, fist, …; trick rounds from level 4; 3 lives). Records are saved.
- **Cost / account / backend:** none. Needs the **camera**.
- **Steps:** tap 📷 to turn the camera on. ☰ → Games → pick a game, or say "let's play rock paper scissors". If the camera is off, LOOI shows a "Turn camera on" button; it never turns the camera on by itself.
- **Play:** hold your hand clearly in view. A throw counts only when the model sees it confidently on several frames. Unclear throws replay without a point. Quit: tap ✕ or say "stop".
- **Notes:** the camera runs faster during games (more battery and heat). Good light helps.

## Teach an object
- **What it does:** remembers your things by look and where they belong. "This is my blue mug, it lives on the shelf." Later: "where does my mug go?", "what objects do you know?", "forget my mug" (asks first). Sometimes asks "Is that your mug?" when it sees it.
- Also: **"when did you last see a cup?"** (only the 80 everyday things the camera's detector knows, such as cups, bottles, phones and books; keys and wallets are not among them) and the **water buddy** (counts lifts of a cup or bottle per day, cheers once at your goal).
- **Cost / account / backend:** none. Needs the **camera**. Pictures (a 32×32 thumbnail and a colour signature) stay on the phone.
- **Steps:** turn the camera on, hold the object up near the centre, say its name. If LOOI sees several things, it asks which one.
- **Settings:** ☰ → Memory → Learned objects: edit, delete, export, recognition questions on/off, water counting on/off, daily goal (1–30).
- **Notes:** recognition uses colour, so two similar objects can't be told apart; LOOI then stays quiet. Saying "no" to "Is that your…?" makes it ask less; after 3 no's it stops asking about that object. "Last seen" only knows the current session.

## Focus timer
- **What it does:** Pomodoro sessions. "Start a 25 minute focus session" (default 25 minutes work, 5 break). Turns on Do Not Disturb, shows a focus face, announces the break. If the camera is on and you leave, the clock pauses.
- **Cost / account / backend:** none.
- **Steps:** say it, or use ☰ → Me → Focus. "How much time is left?", "stop focus".
- **Notes:** LOOI never dims lights by itself; with Home Assistant connected it may suggest it. A session does not survive a page reload (its Do Not Disturb is cleared).

## Modes (Eyes / Chat) and personality
- **Eyes / Chat:** the 👀 / 💬 buttons on the face screen. Chat mode shows the conversation and a text box; the face becomes a band at the top. The choice is remembered. Voice works in both.
- **Personality:** ☰ → Me shows traits, running jokes (delete any), favourite artists, game stats, and serious mode with a **Lighten up** button.
- **Interruptions:** ☰ → Me → Interruptions: turn categories (sports, music, social, idle…) up or down, and see recent decisions. v4's activity level, quiet hours and Do Not Disturb still apply.

---

## General troubleshooting
- "Some v5 features didn't start: …": open the browser console for details. Everything else works.
- "V5 features did not start": v4 still works. Report the console error.
- Old behaviour after an update: hard-refresh, or clear the site's cached files (not its data) in Chrome site settings.
- Settings or memory missing on the computer: `localhost` and `127.0.0.1` keep separate data.
- To roll back to v4: deploy the previous commit or the `main` branch from before the merge. Your data stays.
