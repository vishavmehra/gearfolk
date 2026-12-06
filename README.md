# Gearfolk

A daily clockwork repair race that runs inside a Reddit post.

## Play

Gearfolk is set in Tockton, a small town full of clockwork machines. Every day one machine has gone wrong, and the townsfolk have written to ask for help. The six machines take turns: Music Box, Carousel, Windmill, Well, Belfry and Clock Tower. Everyone in the subreddit gets the same machine and the same box of parts that day.

A day goes like this:

1. **Read the letter.** A short note from the town says what is wrong: a machine that runs too fast, too slow, or not at all.
2. **Diagnose with the X-ray.** It shows which gears and springs sit inside, so you can see what is wrong before you touch anything.
3. **Swap parts from the tray.** Drag a part onto a socket, or tap a part and then tap the socket. Tap a seated part to take it out again.
4. **Wind.** Turn the key in a circle.
5. **Run.** The machine turns, and the solver checks the real mechanics: gear sizes, shafts, springs and belts decide the speed.
6. **Finish.** Your time and your repair are scored and shown on a score card.

The tray holds the right part, a few close alternatives, and a couple of decoys. Nothing is random between players on the same day, so you can compare your run with everyone else's.

## Scoring

A finished repair scores up to 800 points, made of four parts:

| Part | Points | How it works |
|---|---|---|
| Fix | 300 | The machine runs correctly when you finish. |
| Speed | up to 250 | Full marks at 45 seconds or less. The score falls in a straight line to 0 at 600 seconds. |
| Precision | up to 150 | Full marks when the machine turns at its target speed. The score drops the further it is from the target, and is 0 at the edge of its tolerance band. |
| Thrift | up to 100 | Starts at 100. Each extra swap costs 15. Each test run beyond two costs 10. Using the Helper costs 40. Never below 0. |

Your time is measured on the server, from the moment your bench is ready to the moment you press Finish. Only your first accepted run of the day counts for the board.

**Ranked and practice.** A run is ranked when you are logged in and you play today's race. It goes on the board, your streak moves on, and it is saved. Logged-out play is practice: you get a score card, but nothing is saved and you cannot appear on the board. Practice is there so you can learn the machine without it counting.

On the board, ties go to the faster run.

## Your data

Gearfolk keeps only what it needs to run the daily board, your streak and the Gazette.

| What | Why | How long |
|---|---|---|
| Your username, streak, best streak, last day played, and a 14-day record of which days you played | Streaks, the season calendar and the board | 30 days after your last play |
| Your saved run for each day you ranked: timings, the parts you chose, and the build | Scores, the board, and the Gazette | 30 days |
| Each day's board: your place, your score and your username | The live board and the Gazette | 30 days |
| Your score-card comment ID, if you used "Reply as u/you" | So you can share at most one card per day | 30 days, or removed when you delete the comment |
| Your flair choice, if you opted in | Showing your streak as flair | 30 days after your last play |
| The Gazette for each day, including usernames | The daily newspaper | 30 days |
| The race post IDs for each day | So the app finds today's post | 30 days, or removed when the post is deleted |

Nothing is written for logged-out practice.

**Deleting your data.** Reddit does not tell the app when an account is deleted, so Gearfolk cannot clear your records on request. Each record holding your user ID expires 30 days after your last play. Deleting one of your own score-card comments removes its record straight away. Deleting a race post removes that post's record.

## Moderators

Install Gearfolk on your subreddit and it sets itself up. On install it records the season's start day, posts today's race, and posts a sticky comment where score cards go.

Each day at 00:00 UTC, the app runs its rollover. It closes the previous day, posts the Gazette, sets category flair, and posts the new race. The rollover runs once per day, so running it again does nothing.

Mod menu items (subreddit menu, moderators only):

- **Gearfolk: post today's race now.** Posts today's race if it is not already up. Use it if the daily post is missing.
- **Gearfolk: close a day now (test).** Runs the same rollover as the daily job. Use it to check a day end to end, or as a fallback if the scheduled run did not happen.

Triggers:

- **Install:** sets up the season, posts the first race and the sticky comment.
- **Comment deleted:** removes that score card's record, so the player can share again.
- **Post deleted:** removes that post's record.

## Roadmap

Still to come, in rough order:

- **Ghost replays.** Watch the fastest run of the day, beside your own time.
- **Open builds.** Extra gears create alternative fixes. Rare builds are called out in the Gazette.
- **Guilds.** Join Brass, Walnut, Teal or Lamplight if you want to. Guilds are optional, and playing without one is never held back.
- **Category flair.** Badges for the day's category winners who opted in.
- **Living town.** Tockton wakes up as the subreddit finishes days. You can visit it after your run.
- **Season and personal stats.** A season table and your own calendar.
- **Weekly Guild Cup.** A weekly contest between guilds.

These are plans, not promises, and each one depends on how the earlier work goes.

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
