# LOOI sports alerts (optional Cloudflare Worker)

**Status: optional, not deployed and not tested against the live services by the LOOI project.** The parsing it uses
(`js/sports/espn.js`) is covered by LOOI's tests with saved real ESPN responses; this worker's own loop is covered by one
mocked test in `tests/sports.test.js`. Nothing here runs unless you deploy it yourself.

## Why it exists
The LOOI web app only watches games **while it is open and on screen** (browsers stop pages in the background, and LOOI
pauses polling when the page is hidden to save battery). It never claims otherwise. If you also want a phone
notification when LOOI is closed, this worker does that part: every minute it checks the scoreboards of your teams and,
when one of them kicks off, scores or finishes, it pushes a message to an [ntfy](https://ntfy.sh) topic. The ntfy
Android app shows it as a normal notification. It does not make LOOI cheer (LOOI can't run while closed).

## What it costs / limits (checked 2026-11-30)
- Cloudflare Workers free plan: 5 cron triggers (this uses 1), 100,000 requests/day (this uses ~1,440 cron runs), 10 ms
  CPU per run. The College football scoreboard is the heaviest payload; set `group` (conference id, Penn State = 5) to keep
  it small. If you see "exceeded CPU" errors, follow fewer teams.
- Workers KV free plan allows only 1,000 writes/day, so the worker writes state only when a score/state changes.
- ntfy.sh (no account): 250 messages/day, rate-limited per IP. Workers share Cloudflare IPs with other users, so an
  anonymous publish can hit a 429 that is not your fault. A free ntfy account token (`NTFY_TOKEN`) avoids that.
- Endpoints: only the league scoreboard and the game summary (the same CORS-open ones the app uses; neither the app nor
  this worker calls `teams/<id>` or the teams lists, which browsers can't read).
- ESPN's site API is **unofficial**: no key, no SLA, no published limits, and it can change or disappear without notice.
  Its use falls under Disney's terms (personal, non-commercial; automated access is a gray area). Keep volume low; this
  worker polls once a minute only while a game is on and every 15 minutes otherwise. Not legal advice.

## Setup
1. Install the ntfy app on your phone and subscribe to a **long random topic name** (e.g. 24+ random letters). The topic
   name is the only thing protecting your alerts, so don't reuse something guessable and never commit it.
2. `npm i -g wrangler` and `wrangler login`.
3. In this folder: `cp wrangler.toml.example wrangler.toml`, then `wrangler kv namespace create STATE` and paste the id.
4. Edit `TEAMS` if you follow other teams (ESPN team ids: Eagles 21 in `nfl`, Penn State 213 in `cfb`/`mcbb`/`wcbb`/`mch`).
   To look up an id, use the same team search the app uses:
   `https://site.api.espn.com/apis/common/v3/search?query=phillies&type=team&limit=25` (each item's `id` + `league` slug).
5. `wrangler secret put NTFY_TOPIC` (and optionally `wrangler secret put NTFY_TOKEN`).
6. `wrangler deploy`. Trigger changes can take up to 15 minutes to start. Watch `wrangler tail` during the next game.

`main = "worker.js"` imports `../../js/sports/espn.js`; wrangler bundles it, so deploy from this folder inside the repo.

## How it decides what to send
- First time it sees a game: remembers the score, sends nothing (no flood of old scores).
- Score went up: fetches the game summary and names each new scoring play ("Eagles touchdown: ..."). If the summary has no
  play-level data yet, it sends "Philadelphia just scored! Eagles 10, Cowboys 7." and never guesses the play type.
- Kickoff (pre -> live) and final (won / lost) once each.

## Remove it
`wrangler delete` and delete the KV namespace. Unsubscribe the topic in the ntfy app.
