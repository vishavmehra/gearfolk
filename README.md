<div align="center">

<img src="docs/media/hero.png" alt="Gearfolk: the daily post card with a music box on the bench, and the score card on a phone" width="100%">

# Gearfolk

### A daily clockwork repair race, inside a Reddit post.

**One stopped machine a day. Everyone on the subreddit gets the same machine, the same box of parts and the same clock. Read the letter, find the fault, swap a part, press Run.**

[![Reddit Game of the Day 2026](https://img.shields.io/badge/Reddit%20Game%20of%20the%20Day-2026-C9A227?labelColor=5B3A24)](https://redditgameofday2026.devpost.com/) [![Devvit Web](https://img.shields.io/badge/Devvit%20Web-0.15-1F5C5C?labelColor=5B3A24)](#architecture) [![TypeScript](https://img.shields.io/badge/TypeScript-6-1F5C5C?labelColor=5B3A24)](#developer-notes) [![three.js](https://img.shields.io/badge/three.js-0.185-1F5C5C?labelColor=5B3A24)](#the-client) [![Hono](https://img.shields.io/badge/server-Hono-1F5C5C?labelColor=5B3A24)](#architecture) [![Licence MIT](https://img.shields.io/badge/licence-MIT-C9A227?labelColor=5B3A24)](LICENSE)

[**Watch**](#watch) · [**Why it fits the judging**](#why-gearfolk-fits-the-judging-criteria) · [Play](#play) · [Features](#features) · [Architecture](#architecture) · [What is verified](#what-is-verified-and-what-is-not) · [Developer notes](#developer-notes)

</div>

## Watch

<table>
  <tr>
    <td width="50%"><a href="https://youtu.be/mEzzjb7uKDc"><img src="docs/media/watch-demo.png" alt="Play the demo film: One machine a day, the daily race from the feed to the score card" width="100%"></a></td>
    <td width="50%"><a href="https://youtu.be/Jt48ElD7MQE"><img src="docs/media/watch-walkthrough.png" alt="Play the full walkthrough: the whole workshop, every screen and how it is built" width="100%"></a></td>
  </tr>
  <tr>
    <td valign="top"><b>Demo film.</b> The daily race, from the feed card to the score card, played on real Reddit posts.</td>
    <td valign="top"><b>Full walkthrough.</b> Every screen of the game, the weekly rhythm, and the architecture diagrams explained.</td>
  </tr>
  <tr>
    <td align="center"><a href="https://youtu.be/mEzzjb7uKDc"><b>Watch the demo film</b></a></td>
    <td align="center"><a href="https://youtu.be/Jt48ElD7MQE"><b>Watch the full walkthrough</b></a></td>
  </tr>
</table>

Both pictures and both links open the video. The files can also be downloaded:

| File                                                           | What it is           |
| -------------------------------------------------------------- | -------------------- |
| [`gearfolk-demo.mp4`](https://github.com/vishavmehra/gearfolk/releases/download/v1.0.0/gearfolk-demo.mp4)               | The demo film        |
| [`gearfolk-walkthrough.mp4`](https://github.com/vishavmehra/gearfolk/releases/download/v1.0.0/gearfolk-walkthrough.mp4) | The full walkthrough |

**Play it on Reddit:** [r/gearfolk_race_dev](https://www.reddit.com/r/gearfolk_race_dev/), a new machine every day. App page: [developers.reddit.com/apps/gearfolk-race](https://developers.reddit.com/apps/gearfolk-race).

## Why Gearfolk fits the judging criteria

The hackathon ([Reddit Game of the Day 2026](https://redditgameofday2026.devpost.com/), category Best Daily Game) scores four equally weighted criteria. This is what the repository offers for each. Every line below points at code or a diagram you can open.

### Delightful UX

_"Exciting layouts and themes. Easy and fun to uncover what the app has to offer."_

- **A world, not a form.** The game is set in Tockton, a small town of music boxes and mills that fell asleep one stopped clock at a time. A short letter from the town says what is wrong. The look is an antique horology catalogue: brass, walnut, cream and teal, painted plaques and medallions, in Elsie and Cabin type.
- **Touch first.** Drag a part onto a socket, or tap the part and tap the socket. Drag in a circle to wind the key. The inline card in the feed uses taps only, so it never traps the scroll. See [diagram 13](#the-client).
- **Learn by doing.** Three coach marks appear once, and each disappears the moment the player does what it asks. A repair checklist sits on the bench. There is no wall of instructions.
- **Hard to get stuck.** An X-ray lens shows what is inside. A Helper gives a hint (at a cost to the score). A player who is not logged in can still look, and can practise on any day.
- **No typing.** The game has no text input. Every choice is a tap on an authored option.

### Polish

_"As close to publishable as possible and compliant with Devvit Rules."_

- **One visual identity** across the feed card, the bench, the score card, the Gazette and the town view. Reduced-motion preferences are handled (the Great Clock fireworks hold still when the player asks for less motion), and vibration on a phone has an off switch.
- **A server that cannot be fooled by the page.** The server owns identity, time, ranking and the result, and re-checks every build with the same solver the page uses. See [diagram 15](#trust-and-data).
- **Every write is safe to repeat.** The daily close, the finish, the Great Clock turn and the badge award all use absolute values or set-if-absent writes, so a retry or a double close changes nothing.
- **Tested hard.** 3,453 unit tests in 209 files pass at this commit, including 400-day sweeps of the daily challenge. Hygiene, type, lint and build gates are described in [diagram 14](#quality).
- **Within the rules.** No outbound link anywhere in the app, no free text, no account required to look, nothing gated on posting or commenting, and a published privacy table in [Your data](#your-data).
- **Honest about the gaps.** [What is verified and what is not](#what-is-verified-and-what-is-not) lists what still needs a phone and a real subreddit.

### Reddit-y

_"Community-minded, with its own identity. The best apps bring a community together."_

- **The whole subreddit races the same machine** and a live board updates as people finish (realtime, with a 20-second poll as a backstop).
- **The Great Clock.** Every ranked finish winds one shared clock one turn. Three weekly goals dress the town in bunting, lanterns and fireworks for everyone. [Diagram 09](#community).
- **Comments and flair are part of play, never required.** A spoiler-free score comment ("Reply as u/you"), opt-in streak flair, and the Townsfolk's tip: a player who has finished can leave a `Tip:` comment with the hint inside Reddit's spoiler markup, and the best one slides in on the bench as a folded note.
- **Guilds and a weekly cup**, **ribbons** that players give to each other's builds, and **Saboteur Saturday**, where players design the day's fault from fixed lists and vote on it.
- **The Gazette**, a daily newspaper post that closes each day with the podium, the rare builds, the guilds and the credits. The **Town League** compares subreddits that opt in.
- **Moderators decide** the post hour, the town and whether the community joins the league ([Moderators](#moderators)).
- **Not about Reddit itself.** It is a clockwork game that uses what subreddits do well: threads, flair, votes and a community that turns up each day.

### Daily Content

_"Recurring content, challenges and intrigue. Smart use of fresh content."_

- **A new, fair puzzle every UTC day, made by pure code.** The machine, the fault, the tray, the workshop condition and the letter all come from a seeded function of the date. The same function runs on the server, in the page and in the tests, and 400-day sweeps check that every day is solvable. [Diagram 07](#the-rules).
- **103 distinct faults across eight machines** in two towns (Tockton has six machines and Saltwind has two), plus every gear and spring socket a hand can reach.
- **A week with a shape.** Monday is Fair weather, a gentle condition worth a small bonus with no rule against you. From Tuesday a workshop condition (Stiff key, Fog on the glass, Crowded tray, Low lamp, Helper is out) makes the day harder. Saturday is Saboteur Saturday. Sunday is the Grand Build: the whole Music Box, built in seven stages. [Diagram 12](#community).
- **Replay value inside a day.** Sharp Eye (guess the faulty part from the feed), a Clean Repair bonus, flourishes, medals against a par time, and Encore: three more faults of the same machine on one clock.
- **Long-term reasons to return.** A 14-badge cabinet, streaks, a season total, the weekly cup, and an opening-night show on a season's last day.

### What also makes it stand out

| The hackathon's list              | Where to look                                                                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Intuitive onboarding              | Coach marks that show once, the repair checklist, the letter, the X-ray and the Helper                                                   |
| Visual craft                      | One storybook identity in brass, walnut, cream and teal, with painted plaques ([Features](#features))                                    |
| Calibrated daily content          | Seeded daily generator, solver-proven faults, a weekday ramp of conditions, medals against par ([diagrams 06 and 07](#the-rules))        |
| Focused gameplay                  | The bench shows the machine, the tray and four medallions; secondary things live behind buttons                                          |
| Clear end state and re-engagement | One score card with the breakdown, the rank, a share button and a next step (Encore, the board, the town), then the Gazette the next day |

## Features

<table>
  <tr>
    <td width="50%"><img src="docs/media/letter.png" alt="The letter plaque: a letter from Mira, the symptom, the par time and the medal ladder" width="100%"></td>
    <td width="50%"><img src="docs/media/bench.png" alt="The bench: the music box open, the tray on the left and the repair checklist on the right" width="100%"></td>
  </tr>
  <tr>
    <td><b>The letter.</b> A note from the town says what is wrong. It also shows the day's workshop condition, the par time and the medal ladder.</td>
    <td><b>The bench.</b> Swap parts from the tray, use the X-ray lens or the Helper, wind the key and press Run. The checklist is always there.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/board.png" alt="The honour roll: the day's board with a medal for each finisher, the Encore board and ribbons" width="100%"></td>
    <td width="50%"><img src="docs/media/town-night.png" alt="Tockton at night with lanterns, bunting and fireworks over the roofs" width="100%"></td>
  </tr>
  <tr>
    <td><b>The board.</b> The honour roll updates live. The Encore board, guild standings, the season and ribbons sit beside it.</td>
    <td><b>The town.</b> After a repair you can visit Tockton. Each mended machine wakes its district, and the Great Clock hangs bunting, lanterns and fireworks over the street.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/cabinet.png" alt="The badge cabinet: fourteen medallions, some earned, some locked" width="100%"></td>
    <td align="center" width="50%"><img src="docs/media/phone-bench-music-box.png" alt="The music box bench on a phone in portrait" height="360"> <img src="docs/media/phone-bench-belfry.png" alt="The belfry bench on a phone in portrait" height="360"></td>
  </tr>
  <tr>
    <td><b>The cabinet.</b> Fourteen long-term badges, drawn as medallions. A locked one tells its story when tapped.</td>
    <td><b>Built for a phone.</b> Portrait fit, big tap targets and a tray that fills the width.</td>
  </tr>
</table>

> The screenshots come from the automated browser tests (Chromium, fixture data), not from the Reddit app. Phone and real-Reddit behaviour are listed under [What is verified and what is not](#what-is-verified-and-what-is-not).

- **Eight machines in two towns.** Tockton: Music Box, Carousel, Windmill, Clock Tower, Well, Belfry. Saltwind: Winch and Lighthouse. Every one is a real mechanical simulation: gear ratios, shafts, springs and belts decide the speed.
- **A solver, not a script.** The same mechanical solver judges a build in the page (to animate it) and on the server (to score it). A near fix, such as a gear of another size that still runs in band, counts.
- **Scoring with a story.** Up to 800 for the repair, plus a workshop bonus, a flourish bonus, Clean Repair and Sharp Eye, and two things added when the day closes ([Scoring](#scoring)).
- **Sharp Eye.** From the feed, before you start, pick which part is faulty out of four. A right call is worth a bonus, and the crowd's tally shows when the day closes.
- **Encore.** After a ranked repair, three more faults of the same machine back to back on one server clock, with its own board.
- **The Great Clock** (a weekly goal for the whole subreddit), **the badge cabinet**, **guilds and the weekly cup**, **ribbons**, **Saboteur Saturday**, **the Gazette**, **the Town League**, **opening night** and **push reminders** (if Reddit allows them for the app).
- **Replay and review.** Watch a ghost replay of the day's fastest run on your own bench, or view another player's build.

## Play

Gearfolk is set in Tockton, a small town full of clockwork machines, and in Saltwind, a harbour town whose lighthouse and winches stopped the night the tide clock stopped. Every day one machine has gone wrong. Everyone in the subreddit gets the same machine and the same box of parts for that day. The day changes at 00:00 UTC.

The inline card in the post shows a looping preview of the machine and the day's letter. Tap Start to open the bench.

A day goes like this:

1. **Read the letter.** A short note from the town says what is wrong.
2. **Diagnose with the X-ray.** It shows which gears and springs sit inside.
3. **Swap parts from the tray.** Drag a part onto a socket, or tap the part and then tap the socket. Tap a seated part to pull it out.
4. **Wind.** Drag in a circle to wind the key.
5. **Run.** The machine turns, and the solver checks the mechanics. Gear sizes, shafts, springs and belts decide the speed.
6. **Finish.** Your time and your repair are scored and shown on a score card.

Run, X-ray and Helper are on the bench. The Helper gives you a hint, and it costs thrift.

The tray holds the right part, a few close alternatives, and some decoys. A different gear, such as an 18- or 22-tooth one, can also make the machine run true. That counts as a fix.

### The shape of the week

| Day               | What the day is                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| Monday            | Fair weather: a gentle condition (+5, no rule against you), the gentlest repair                |
| Tuesday to Friday | A workshop condition, harder as the week goes on                                               |
| Saturday          | The hardest conditions, and Saboteur Saturday: the most-voted player design is the day's fault |
| Sunday            | Grand Build: the whole Music Box in seven stages, with no fault and no condition               |

The conditions are **Stiff key** (the key's first turns only take up slack), **Fog on the glass** (the symptom readout stays hidden until your first Run), **Crowded tray** (two extra decoys), **Low lamp** (the X-ray lens works once) and **The helper is out** (the Helper button is off). Each pays a fixed bonus. A day never carries a condition it cannot honour.

### Beyond the repair

- **Sharp Eye.** On the feed card, before you start, guess the faulty part from four. The guess locks when you start.
- **Encore.** After your ranked repair, three more faults of the same machine, one clock. Wrong runs and Helper calls add time. It has its own board and adds no points.
- **The Great Clock.** Each ranked finish turns the subreddit's weekly clock once. Three goals dress the town in bunting, lanterns and fireworks.
- **Watch the top run.** A ghost replay of the day's fastest run plays on your bench, so you can compare it with your own.
- **See Tockton.** After you finish, you can visit the town. It has a night look when it is night on your device's clock.
- **Guilds.** You can join Brass, Walnut, Teal or Lamplight. Joining is optional, and "Later" is always there. Guild standings are shown each day. There is a Weekly Guild Cup with a crown for the winning guild on Monday, and weekend guild duels.
- **Season page.** Shows your streak, your best score and a 14-day calendar.
- **The cabinet.** Fourteen long-term badges, such as First Repair, Seven Bells, Swift Hands, the Gold Medal and Master Builder.
- **Ribbons.** Each day you can give up to 3 ribbons to other finishers' builds. You cannot give one to your own build. "View" puts that build on your bench.
- **Saboteur Saturday.** Design a fault from fixed lists. The solver proves the fault can be fixed, and players vote on the designs. The most-voted design becomes that Saturday's fault, and you get credit in the Gazette. Designs are taken from Sunday to Friday.
- **Townsfolk's tip.** A player who has finished can leave a comment that starts with `Tip:` and puts the hint inside Reddit's spoiler markup. The best one slides in on the bench as a folded note, after a minute or after a wrong Run. Hide it for the day if you would rather not see it.
- **Gearfolk Gazette.** A daily newspaper, posted when the day closes. It shows the podium, Fastest Hands and Truest Tick, how the subreddit solved the day, the Rare Build, the guilds, the Cup, the duel and the ribbons. It also has badges, streak honours, the Saboteur credit, town notes, the Town League and the Great Clock.
- **Opening night.** On the last day of a season, a show plays on every open post.
- **Share.** "Reply as u/you" posts a spoiler-free score comment under the day's sticky comment. You can do it once a day. It is never required.
- **Flair.** Streak flair is opt-in and replaces your flair in that subreddit. Winners of the day's categories can also get a one-day badge in their flair. Nothing is written to Reddit until you opt in.
- **Reminders.** You can ask for one notification when the day's race is up. It is optional, and it depends on Reddit allowing it for the app.

## Scoring

A run scores up to 800 points, in four parts:

| Part      | Points    | How it works                                                                                                                                     |
| --------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fix       | 300       | The machine runs correctly when you finish. A near fix also counts.                                                                              |
| Speed     | up to 250 | Full marks at 45 seconds or less. The score falls in a straight line to 0 at 600 seconds.                                                        |
| Precision | up to 150 | Full marks when the machine turns at its target speed. It drops the further you are from the target, and is 0 at the edge of its tolerance band. |
| Thrift    | up to 100 | Starts at 100. Each swap after the first costs 15. Each test run beyond two costs 10. Using the Helper costs 40. Never below 0.                  |

On top of that the server adds, at the finish:

- **Workshop bonus.** Stiff key 10, Fog 15, Crowded tray 20, Low lamp 25, Helper is out 30.
- **Flourish**, up to 50. It comes from decor you place on the machine's anchors. Filling the anchors earns half of it, and using a different item on each anchor earns the other half.
- **Clean Repair**, 50. No X-ray, no Helper and no wrong Run. The server takes the worse of what the page says and what the recorded actions show.
- **Sharp Eye**, 40, for a correct guess made in the feed.

A **medal** (Gold, Silver or Bronze) compares your time with the day's par. It is shown beside the score and is not added to it. The par times are modelled, not yet tuned on real players.

Your time is measured on the server, from the moment your bench is ready to the moment you press Finish.

When the day closes, two more things are added:

- **Originality** is worth up to 100. The fewer finishers who built the same thing as you, the more it is worth. A build that is rare enough earns the Rare Build seal.
- **Ribbons** are worth 5 each, up to 50, from the ribbons other players gave your build.

The Sunday Grand Build has its own score: stages built, time, swaps and Helper use.

**Ranked and practice.** Only your first finished run of the day is ranked. It goes on the board, and your streak moves on. You must be logged in and playing today's race. Logged-out players can practise, and they get a score card. Nothing is saved for practice, and practice never appears on the board.

**The board.** The live leaderboard updates as runs are finished. Ties go to the faster run.

## Architecture

Gearfolk is a Devvit Web app: a web client in the post, a Hono server on Devvit's runtime, and Reddit's own Redis. Nothing runs anywhere else. The diagrams are generated from a small script in `diagrams/src` (`node diagrams/src/build.mjs`); each one is checked against the code, and the SVG of each is next to its PNG in `diagrams/`.

### System

<p align="center"><img src="diagrams/01-system-context.png" alt="System context: players, the Reddit post, the Gearfolk app, Reddit's services and the moderators" width="100%"></p>
<p align="center"><sub>01. The app in its setting. <a href="diagrams/01-system-context.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/02-devvit-architecture.png" alt="Devvit architecture: the entrypoints, the Hono server routes, scheduler tasks, triggers, menu items and Redis" width="100%"></p>
<p align="center"><sub>02. What <code>devvit.json</code> wires together. <a href="diagrams/02-devvit-architecture.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/03-run-api-flow.png" alt="Sequence of one ranked run: start, finish, server checks, scoring, the board and the reply" width="100%"></p>
<p align="center"><sub>03. One ranked run, request by request. <a href="diagrams/03-run-api-flow.svg">SVG</a></sub></p>

### The daily loop

<p align="center"><img src="diagrams/04-daily-loop.png" alt="The daily loop: the 00:00 UTC rollover job, the day open for racing, and the close" width="100%"></p>
<p align="center"><sub>04. One UTC day, from midnight to midnight. <a href="diagrams/04-daily-loop.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/05-run-state-machine.png" alt="The run state machine: loading, letter, diagnose, running, finished, with ranked and practice paths" width="100%"></p>
<p align="center"><sub>05. The phases of a run on the page. <a href="diagrams/05-run-state-machine.svg">SVG</a></sub></p>

### The rules

<p align="center"><img src="diagrams/06-scoring-pipeline.png" alt="The scoring pipeline: checkBuild, the four base scores, the server's bonuses and the close-time additions" width="100%"></p>
<p align="center"><sub>06. How a score is made. <a href="diagrams/06-scoring-pipeline.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/07-challenge-generation.png" alt="How a daily challenge is made: town, machine, fault, tray, condition and letter, and why it is always solvable" width="100%"></p>
<p align="center"><sub>07. A pure function of the UTC day. <a href="diagrams/07-challenge-generation.svg">SVG</a></sub></p>

### Trust and data

<p align="center"><img src="diagrams/08-redis-key-map.png" alt="What the app stores: keys per day, per player, per week, and the global league keys" width="100%"></p>
<p align="center"><sub>08. Redis keys and what is never stored. <a href="diagrams/08-redis-key-map.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/15-trust-boundaries.png" alt="Trust boundaries: the page is untrusted, the server decides, Redis and Reddit sit behind it" width="100%"></p>
<p align="center"><sub>15. Who is trusted with what. <a href="diagrams/15-trust-boundaries.svg">SVG</a></sub></p>

### Community

<p align="center"><img src="diagrams/09-great-clock.png" alt="The Great Clock: one turn per ranked finish, weekly goals, and the three town dressings" width="100%"></p>
<p align="center"><sub>09. The Great Clock. <a href="diagrams/09-great-clock.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/10-encore-flow.png" alt="Encore: offer, start, three stages and the board, with the server checks" width="100%"></p>
<p align="center"><sub>10. Encore. <a href="diagrams/10-encore-flow.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/11-badges-flow.png" alt="The badge cabinet: one authored table, how a badge is awarded, and which badges come at the finish or the close" width="100%"></p>
<p align="center"><sub>11. The badge cabinet. <a href="diagrams/11-badges-flow.svg">SVG</a></sub></p>

<p align="center"><img src="diagrams/12-towns-and-week.png" alt="Two towns and one week: the weekday ramp of workshop conditions, Saboteur Saturday and the Grand Build" width="100%"></p>
<p align="center"><sub>12. The shape of the week, and the two towns. <a href="diagrams/12-towns-and-week.svg">SVG</a></sub></p>

### The client

<p align="center"><img src="diagrams/13-client-rendering.png" alt="The two faces of the client: the plain DOM card in the feed and the expanded game with its boot order" width="100%"></p>
<p align="center"><sub>13. The feed card and the expanded workshop. <a href="diagrams/13-client-rendering.svg">SVG</a></sub></p>

### Quality

<p align="center"><img src="diagrams/14-testing-gates.png" alt="The gates a change passes: types, lint, unit tests, build, hygiene, browser tests, then upload" width="100%"></p>
<p align="center"><sub>14. The gates, and what the unit tests hold in place. <a href="diagrams/14-testing-gates.svg">SVG</a></sub></p>

### Tech stack

| Layer            | What                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Platform         | Devvit Web 0.15: interactive posts, scheduler, menu items, triggers, settings, Redis, realtime, the Reddit API, push notifications (beta) |
| Server           | Hono 4 on Node 24, TypeScript 6                                                                                                           |
| Client           | TypeScript, three.js through `@iwsdk/core`, Vite 7; plain DOM for the feed card and the Gazette                                           |
| 3D assets        | Machine models authored in Blender (generator scripts in `blender/`), shipped as GLB                                                      |
| Tests            | Vitest 5 (3,453 unit tests in 209 files at this commit), Playwright 1 (phone 390x844 touch and desktop 1280x800)                          |
| Type and display | Elsie and Cabin, under the SIL Open Font License                                                                                          |

## What is verified, and what is not

**Run at this commit:** the type check (`npm run test:types`), lint (`npm run lint`), the build (`npm run build`), the unit test suite (`npm run test:unit`, 3,453 tests in 209 files, all passing) and the repository hygiene gate (`npm run check`, which prints nothing when the tree is clean). The Playwright browser suite drives the built pages on phone and desktop projects (`npm run test:e2e`); it is slow, and this README does not claim a result for it.

**Seen on real Reddit:** earlier builds installed on a private test subreddit, and the feed card and the game rendered there (signed out).

**Not yet proven, because it needs a real phone or a real subreddit:**

- touch feel, frame rate and memory on a phone inside the Reddit app;
- realtime delivery between two devices, and the opening-night fan-out;
- the scheduled jobs firing at 00:00 UTC;
- the comment, the sticky comment, flair and push-reminder writes;
- the Town League in global Redis, and reading `Tip:` comments;
- whether the par times feel right to real players.

**Known limits:**

- the Town League records a day score only for a public subreddit; private and restricted communities are not counted;
- the Great Clock gauge updates on load and on a milestone, not on the 20-second poll;
- the cost of the fireworks on a low-end phone GPU is not known.

## Your data

Gearfolk keeps only what it needs to run the daily board, your streak, the Gazette and the guilds.

| What                                                                                                                                    | Why                                             | How long                            |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------- |
| Your username, streak, best score, last day played, and a 14-day record of which days you played                                        | Streaks, the season page and the board          | 30 days after your last play        |
| Your saved run for each day you were ranked: timings, the parts you chose, and the build                                                | Scores, the board and the Gazette               | 30 days                             |
| Each day's board: your place, your score and your username                                                                              | The live board and the Gazette                  | 30 days                             |
| Your Sharp Eye guess and your best Encore time for the day                                                                              | The feed card, the Encore board and the Gazette | 30 days                             |
| Your cabinet: which badges you earned and the day, and which machines you have mended                                                   | The badge cabinet                               | 30 days after your last write       |
| Your Saturday design and your votes, if you took part                                                                                   | Saboteur Saturday                               | 30 days                             |
| Your score-card comment, if you used "Reply as u/you"                                                                                   | So you can share at most one card per day       | Removed when you delete the comment |
| Your flair choice, if you opted in                                                                                                      | Showing your streak as flair                    | 30 days after your last play        |
| Ribbon counts for each day's builds, including the ribbons you gave                                                                     | Ribbon points at the close                      | 30 days                             |
| Your reminder choice, if you opted in (Reddit keeps the opt-in itself)                                                                  | One notification when each day's race is up     | 30 days after your last play        |
| This community's name, its daily score and how many people finished, shared with the other communities that run Gearfolk (no usernames) | The Town League in the Gazette                  | 30 days                             |
| The Gazette for each day, including usernames                                                                                           | The daily newspaper                             | 30 days                             |
| The Great Clock's weekly turn count and goals (no usernames)                                                                            | The weekly goal                                 | About two days after the week ends  |
| The race post for each day                                                                                                              | So the app finds today's post                   | Removed when the post is deleted    |

Nothing is written for logged-out practice. The game has no text input, and the app has no outside network access.

**Deleting your data.** Records that hold your user ID expire 30 days after your last write. Deleting one of your score-card comments removes its record straight away. Deleting a race post removes that post's record. Reddit does not tell the app when an account is deleted, so Gearfolk cannot clear your records when you ask.

## Moderators

Install Gearfolk on your subreddit and it sets itself up. On install it records the season's start day, posts today's race, and posts a sticky comment where score cards go.

The race post goes up at the hour set in the app settings, **Race post hour (UTC, 0-23)**. The default is 0, which is midnight UTC. A later hour is scheduled by the app. If scheduling fails, the post goes up at midnight.

The town is the **Town** setting: Tockton (the default), Saltwind, or Rotate by season (odd seasons Tockton, even seasons Saltwind). The day's machine, the letters, the Gazette masthead and the "See ..." town view all follow it.

**Join the cross-subreddit Town League** is on by default. It shows this subreddit's name and daily score in the weekly table that every public Gearfolk community shares. Only public subreddits ever take part. Turn it off to stay out: nothing is shared and the table is hidden here.

Each day at 00:00 UTC, the app closes the previous day. It posts the Gazette, sets category flair, and posts the new race if it is not up yet. The daily close runs once per day, so running it again does nothing. At 20:00 UTC a second job checks whether it is the last day of a season, and if so starts the opening-night show.

Mod menu items (subreddit menu, moderators only):

- **Gearfolk: post today's race now.** Posts today's race if it is not already up. Use it if the daily post is missing.
- **Gearfolk: close a day now (test).** Runs the same close as the daily job. Use it to check a day from start to finish, or as a fallback if the scheduled run did not happen.
- **Gearfolk: post a Grand Build preview.** Posts a practice-only Sunday build on any day. It writes no ranked data.
- **Gearfolk: start opening night now (test).** Plays the season-finale show on every open Gearfolk post for 15 seconds.

Triggers:

- **Install:** sets up the season, posts the first race and the sticky comment.
- **Upgrade:** runs the same setup again when the app is upgraded.
- **Comment deleted:** removes that score card's record, so the player can share again.
- **Post deleted:** removes that post's record.

## Credits

- Typefaces **Elsie** (display) and **Cabin** (text), used under the SIL Open Font License 1.1.
- **three.js**, for 3D rendering (MIT licence).
- **@iwsdk/core**, the engine layer that Gearfolk's 3D scenes are built on (MIT licence).

Full licence texts are in `THIRD_PARTY_NOTICES`. Gearfolk's own code is MIT licensed; see `LICENSE`.

## Developer notes

**Stack.** Devvit Web (Reddit's app platform) with a Hono server on Node 24 or newer. The client is TypeScript with three.js through `@iwsdk/core`, built with Vite 7. Tests use Vitest and Playwright, and lint runs with ESLint.

**Setup.**

```
npm install
```

**Scripts** (from `package.json`):

- `npm run dev`: starts a Devvit playtest session. Needs a Reddit developer account.
- `npm run build`: builds the client and server into `dist/`.
- `npm run test:types`: type-checks the project and the tests.
- `npm run test:unit`: runs the Vitest suite under `tests/`.
- `npm run test:e2e`: runs the Playwright suite against the built pages (phone and desktop).
- `npm run lint`: runs ESLint over `src` and `tests`.
- `npm run check`: runs the repository hygiene gate (`tools/check-clean.sh`). It prints nothing when the tree is clean, and CI runs it too.
- `npm run deploy`: type-checks, runs the unit tests and the hygiene gate, then uploads the app to Devvit as a private app.
- `npm run login`: signs in to Devvit.
- `npm run prettier`: formats the repository.

**Redrawing the diagrams.** `node diagrams/src/build.mjs` rebuilds every SVG and PNG in `diagrams/` (pass numbers, such as `06 07`, to rebuild some). It uses the Chromium that Playwright installs and the fonts in `src/client/public/fonts`. `diagrams/src/lib.mjs` is the small drawing toolkit.

**Tests.** `npm run test:types` and `npm run test:unit` run on every change. `tests/docs/readme.test.ts` checks that this README has the required sections for players and moderators, that Developer notes is last, and that none of its links is plain HTTP.

**Layout.**

- `src/shared`: code used by both sides: the mechanical solver, machine blueprints and parts, the daily challenge, scoring, and game rules.
- `src/client`: the web views and the 3D world.
- `src/server`: the Reddit-side API, scheduled jobs and triggers.
- `blender/`: generator scripts for the machine models.
- `tests/`: unit, component, end-to-end and documentation tests.
- `diagrams/`: the architecture diagrams (SVG and PNG) and the script that draws them.
- `docs/media/`: the screenshots and images used in this README.
- `tools/`: the hygiene gate and TypeScript project files.

**Source.** https://github.com/vishavmehra/gearfolk
