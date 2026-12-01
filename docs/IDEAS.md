# Things only a camera-equipped, voice-controlled desk robot can do

Status: ✅ built (in v5; untested live unless the CHANGELOG says otherwise), 🟡 partly there, 💡 idea for next time.
All of these fit a phone and free tiers unless the cost line says otherwise.

## The original list (1–15)
1. ✅ **Playful jealousy** when you pick up your phone. Camera pickup event, 4-minute cooldown. Cost: free.
2. ✅ **"Lights still on?" nudge** when nobody has been seen for 30 minutes. An offer; you tap to approve. Cost: free (needs Home Assistant).
3. ✅ **Drink/snack mirroring**: you lift a cup, LOOI sips along; you lift food, it munches. Cost: free.
4. ✅ **Show and tell**: hold something up and it reacts and may comment. Cost: free.
5. ✅ **Desk guardian**: notices when something that sat on your desk for an hour vanishes. Cost: free.
6. ✅ **Gaze-following**: eyes track whoever is closest (mirror direction still to confirm on the phone). Cost: free.
7. 🟡 **Bedtime wind-down**: lights off late at night triggers a sleepy fade. Next step: dim the room gradually over ten minutes through HA (opt-in). Cost: free.
8. ✅ **Weather face**: shivers in the cold, wilts in the heat, basks on a nice day. Cost: free.
9. ✅ **Water buddy**: counts lifts of a cup or bottle per day and cheers once at your goal (lifts, not sips). Memory tab settings. Cost: free.
10. ✅ **Focus buddy**: Pomodoro timer with Do Not Disturb, focus face, break announcement, pauses when you walk away. Desk-light dimming is only suggested, never automatic. Cost: free.
11. 💡 **Package watcher**: Gmail "delivered" mail plus the camera seeing a new box → "Is that your LEGO order?" How: Gmail search for delivery mail + a `held_up`/`appear` event for a box-sized object. Cost: free.
12. ✅ **Hungry for power**: battery level drives hungry / sleepy / "plug me in" faces and lines, plus a power saver. Cost: free.
13. ✅ **Gesture games**: rock-paper-scissors and Simon says with the hand model LOOI already runs. Cost: free (more battery while playing).
14. 💡 **Posture check**: opt-in, every 20 minutes, using the MediaPipe pose model; "sit up" nudge only through the arbiter. Cost: free, but a third model costs battery and heat.
15. ✅ **Teach-an-object**: hold up a thing, name it, LOOI remembers how it looks and where it lives; may later ask "Is that your mug?". Cost: free.

## New ideas (16+)
16. ✅ **Where did I last see it?** "When did you last see a cup?" from the camera's own history this session. Cost: free.
17. ✅ **Game-day team-colour eyes**: eyes glow Eagles green or Penn State navy when your team scores. Cost: free.
18. ✅ **Print-done celebration**: Klipper says "complete" → LOOI does a happy move and tells you. Cost: free.
19. ✅ **Serious mode**: something heavy said → no jokes and a calmer voice for 30 minutes. Cost: free.
20. ✅ **Eyes / Chat modes**: full-screen face or a chat screen with the face as a band. Cost: free.
21. ✅ **Dance to the room's music** from the microphone, with tempo and energy. Cost: free.
22. ✅ **Running jokes**: LOOI remembers jokes you really made (quote-checked) and brings them back now and then. Cost: free.
23. 💡 **Touchdown light show**: lights flash your team's colours for a few seconds on a score, through HA. Opt-in, off by default, never during quiet hours. How: sports `score` event → `light.turn_on` with colour + `flash`, then restore. Cost: free.
24. 💡 **Morning briefing on first arrival**: the first time it sees you each morning, a 20-second summary (weather, calendar, to-dos, last night's score). How: `person_enter` + "first today" flag + the planner tool, through the arbiter. Cost: free (one Groq call per day).
25. 💡 **Bedtime story mode**: "tell me a story" after 9 pm → dim lights (opt-in), slow calm voice, sleepy eyes, story in short parts, falls asleep at the end. How: serious-mode-style voice style + Groq + HA. Cost: free.
26. 💡 **Smoke-alarm beep detection**: the mic hears the high, repeating beep of a smoke or CO alarm and LOOI raises a safety alert. How: a narrow band (~3 kHz) pattern check in the existing beat analyser, only while the mic is on for music. Cost: free; must never replace a real alarm.
27. 💡 **Desk-tidy score**: counts how many objects sit on the desk over the day and gives a playful score ("7 mugs, really?"). How: scene tracker track counts. Cost: free.
28. 💡 **Plant buddy**: you teach it your plant; it checks the plant's colour once a day and mentions when leaves look paler or brown. How: teach-an-object signature + daily snapshot comparison. Cost: free. Rough by nature; worded as "take a look".
29. 💡 **Visitor counter without faces**: "3 people stopped by today" from person enter/leave events. No faces stored, no identities. Cost: free.
30. 💡 **Shared shopping list from held-up empties**: hold up an empty bottle or box and say "we're out" → it goes on the shopping to-do list. How: `held_up` + teach-an-object name + `add_todo`. Cost: free.
31. 💡 **Pet watcher**: the detector knows cats and dogs; LOOI greets the pet and logs "the cat sat on the desk at 2 pm". Cost: free.
32. 💡 **Lost-phone helper**: "where's my phone?" uses the last-seen history, and if you're near, LOOI plays a sound. Cost: free (the phone running LOOI can't be the lost one).
33. 💡 **Stand-up reminder that watches**: suggests a break only when it actually saw you sitting for 60+ minutes, and stays quiet if you got up on your own. How: presence time from the scene tracker. Cost: free.
34. 💡 **Mail-day cheer**: a delivered-package email plus the doorbell (HA) → excited "something arrived!" move. Cost: free (needs HA and Gmail).
35. 💡 **Print time-lapse**: during a print, save one camera frame per layer change (Moonraker) and offer a downloadable GIF at the end. Cost: free; storage on the phone only.
36. 💡 **Quiet-time lamp sync**: when Do Not Disturb or a focus session starts, set a desk light to a calm colour (opt-in). Cost: free (needs HA).
