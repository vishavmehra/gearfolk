# Gearfolk

A daily clockwork repair race that runs inside a Reddit post.

## Play

Gearfolk is set in Tockton, a small town full of clockwork machines. Every day one machine has gone wrong. Everyone in the subreddit gets the same machine and the same box of parts for that day. The day changes at 00:00 UTC.

The six machines are Music Box, Carousel, Windmill, Clock Tower, Well and Belfry.

The inline card in the post shows a looping preview of the machine. Tap Start to open the bench.

A day goes like this:

1. **Read the letter.** A short note from the town says what is wrong.
2. **Diagnose with the X-ray.** It shows which gears and springs sit inside.
3. **Swap parts from the tray.** Drag a part onto a socket, or tap the part and then tap the socket. Tap a seated part to pull it out.
4. **Wind.** Drag in a circle to wind the key.
5. **Run.** The machine turns, and the solver checks the mechanics. Gear sizes, shafts, springs and belts decide the speed.
6. **Finish.** Your time and your repair are scored and shown on a score card.

Run, X-ray and Helper are on the bench. The Helper gives you a hint, and it costs thrift.

The tray holds the right part, a few close alternatives, and some decoys. A different gear, such as an 18- or 22-tooth one, can also make the machine run true. That counts as a fix.

### Beyond the repair

- **Watch the top run.** A ghost replay of the day's fastest run plays on your bench, so you can compare it with your own.
- **See Tockton.** After you finish, you can visit the town. It has a night look when it is night on your device's clock.
- **Guilds.** You can join Brass, Walnut, Teal or Lamplight. Joining is optional, and "Later" is always there. Guild standings are shown each day. There is a Weekly Guild Cup with a crown for the winning guild on Monday, and weekend guild duels.
- **Season page.** Shows your streak, your best score and a 14-day calendar.
- **Ribbons.** Each day you can give up to 3 ribbons to other finishers' builds. You cannot give one to your own build. "View" puts that build on your bench.
- **Saboteur Saturday.** Design a fault from fixed lists. The solver proves the fault can be fixed, and players vote on the designs. The most-voted design becomes that Saturday's fault, and you get credit in the Gazette. Designs are taken from Sunday to Friday.
- **Gearfolk Gazette.** A daily newspaper, posted when the day closes. It shows the podium, Fastest Hands and Truest Tick, how the subreddit solved the day, the Rare Build, the guilds, the Cup, the duel and the ribbons. It also has badges, streak honours, the Saboteur credit and town notes.
- **Share.** "Reply as u/you" posts a spoiler-free score comment under the day's sticky comment. You can do it once a day. It is never required.
- **Flair.** Streak flair is opt-in and replaces your flair in that subreddit. Winners of the day's categories can also get a one-day badge in their flair. Nothing is written to Reddit until you opt in.

## Scoring

A run scores up to 800 points, in four parts:

| Part | Points | How it works |
|---|---|---|
| Fix | 300 | The machine runs correctly when you finish. A near fix also counts. |
| Speed | up to 250 | Full marks at 45 seconds or less. The score falls in a straight line to 0 at 600 seconds. |
| Precision | up to 150 | Full marks when the machine turns at its target speed. It drops the further you are from the target, and is 0 at the edge of its tolerance band. |
| Thrift | up to 100 | Starts at 100. Each extra swap costs 15. Each test run beyond two costs 10. Using the Helper costs 40. Never below 0. |

Style is worth up to 50 more. It comes from flourishes: decor you place on the machine's anchors. Filling the anchors earns half of it, and using a different item on each anchor earns the other half.

Your time is measured on the server, from the moment your bench is ready to the moment you press Finish.

When the day closes, two more things are added:

- **Originality** is worth up to 100. The fewer finishers who built the same thing as you, the more it is worth. A build that is rare enough earns the Rare Build seal.
- **Ribbons** are worth 5 each, up to 50, from the ribbons other players gave your build.

**Ranked and practice.** Only your first finished run of the day is ranked. It goes on the board, and your streak moves on. You must be logged in and playing today's race. Logged-out players can practise, and they get a score card. Nothing is saved for practice, and practice never appears on the board.

**The board.** The live leaderboard updates as runs are finished. Ties go to the faster run.

## Your data

Gearfolk keeps only what it needs to run the daily board, your streak, the Gazette and the guilds.

| What | Why | How long |
|---|---|---|
| Your username, streak, best score, last day played, and a 14-day record of which days you played | Streaks, the season page and the board | 30 days after your last play |
| Your saved run for each day you were ranked: timings, the parts you chose, and the build | Scores, the board and the Gazette | 30 days |
| Each day's board: your place, your score and your username | The live board and the Gazette | 30 days |
| Your score-card comment, if you used "Reply as u/you" | So you can share at most one card per day | Removed when you delete the comment |
| Your flair choice, if you opted in | Showing your streak as flair | 30 days after your last play |
| Ribbon counts for each day's builds, including the ribbons you gave | Ribbon points at the close | 30 days |
| Your reminder choice, if you opted in (Reddit keeps the opt-in itself) | One notification when each day's race is up | 30 days after your last play |
| This community's name, its daily score and how many people finished, shared with the other communities that run Gearfolk (no usernames) | The Town League in the Gazette | 30 days |
| The Gazette for each day, including usernames | The daily newspaper | 30 days |
| The race post for each day | So the app finds today's post | Removed when the post is deleted |

Nothing is written for logged-out practice.

**Deleting your data.** Records that hold your user ID expire 30 days after your last play. Deleting one of your score-card comments removes its record straight away. Deleting a race post removes that post's record. Reddit does not tell the app when an account is deleted, so Gearfolk cannot clear your records when you ask.

## Moderators

Install Gearfolk on your subreddit and it sets itself up. On install it records the season's start day, posts today's race, and posts a sticky comment where score cards go.

The race post goes up at the hour set in the app settings, **Race post hour (UTC, 0-23)**. The default is 0, which is midnight UTC. A later hour is scheduled by the app. If scheduling fails, the post goes up at midnight.

The town is the **Town** setting: Tockton (the default), Saltwind, or Rotate by season (odd seasons Tockton, even seasons Saltwind). The day's machine, the letters, the Gazette masthead and the "See ..." town view all follow it.

Each day at 00:00 UTC, the app closes the previous day. It posts the Gazette, sets category flair, and posts the new race if it is not up yet. The daily close runs once per day, so running it again does nothing.

Mod menu items (subreddit menu, moderators only):

- **Gearfolk: post today's race now.** Posts today's race if it is not already up. Use it if the daily post is missing.
- **Gearfolk: close a day now (test).** Runs the same close as the daily job. Use it to check a day from start to finish, or as a fallback if the scheduled run did not happen.

Triggers:

- **Install:** sets up the season, posts the first race and the sticky comment.
- **Upgrade:** runs the same setup again when the app is upgraded.
- **Comment deleted:** removes that score card's record, so the player can share again.
- **Post deleted:** removes that post's record.

## Credits

- Typefaces **Elsie** (display) and **Cabin** (text), used under the SIL Open Font License 1.1.
- **three.js**, for 3D rendering (MIT licence).
- **@iwsdk/core**, the Immersive Web SDK that Gearfolk's 3D scenes are built on (MIT licence).
- Gearfolk is ported from our own MIT-licensed WebXR game.

Full licence texts are in `THIRD_PARTY_NOTICES`. Gearfolk's own code is MIT licensed; see `LICENSE`.

## Developer notes


**Stack.** Devvit Web (Reddit's app platform) with a Hono server on Node 24 or newer. The client is TypeScript with three.js through `@iwsdk/core`, built with Vite 7. Tests use Vitest and lint runs with ESLint.

**Setup.**

```
npm install
```

**Scripts** (from `package.json`):

- `npm run dev`: starts a Devvit playtest session. Needs a Reddit developer account.
- `npm run build`: builds the client and server into `dist/`.
- `npm run test:types`: type-checks the project and the tests.
- `npm run test:unit`: runs the Vitest suite under `tests/`.
- `npm run lint`: runs ESLint over `src` and `tests`.
- `npm run check`: runs the repository hygiene gate (`tools/check-clean.sh`). It prints nothing when the tree is clean, and CI runs it too.
- `npm run deploy`: type-checks, runs the unit tests and the hygiene gate, then uploads the app to Devvit.
- `npm run login`: signs in to Devvit.
- `npm run prettier`: formats the repository.

**Tests.** `npm run test:types` and `npm run test:unit` run on every change. `tests/docs/readme.test.ts` checks that this README has the required sections and that it keeps its links in this section only.

**Layout.**

- `src/shared`: code used by both sides: the mechanical solver (`sim`), machine blueprints and parts (`content`), and game rules (`game`).
- `src/client`: the web views and the 3D world.
- `src/server`: the Reddit-side API, scheduled jobs and triggers.
- `blender/`: generator scripts for the machine models.
- `tests/`: unit and documentation tests.

**Source.** https://github.com/vishavmehra/gearfolk
