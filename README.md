# Gearfolk

A daily clockwork repair race that runs inside a Reddit post.

Every day the townsfolk of Tockton, a miniature clockwork town, send a letter: one machine is running wrong. You get the same machine and the same box of parts as everyone else in the subreddit. Find the faulty part, swap in the right one, wind the key, and send the town back to work. Faster, cleaner, more thrifty fixes score higher, and the day's board shows how everyone did.

The machines are real mechanisms. Gear sizes, shafts, springs and belts decide how fast things turn, and the game checks every repair with a small mechanical solver rather than a script.

## Status

Under construction. The 3D town, the workbench and the six machines (Music Box, Carousel, Windmill, Well, Belfry and Clock Tower) are in place; the daily race, the board and the Gazette are being built on top of them.

## Run it

Needs Node 24 or newer.

```
npm install
npm run test:types   # type-check every project
npm run test:unit    # unit tests
npm run build        # builds the client and the server into dist/
npm run check        # repository hygiene gate
```

`npm run dev` starts a Reddit playtest session and needs a Reddit developer account.

## Layout

- `src/shared`: code used by both sides: the mechanical solver (`sim`), machine blueprints and parts (`content`), and the game rules (`game`).
- `src/client`: the web views (splash, game, gazette) and the 3D world (`world`).
- `src/server`: the Reddit-side API, scheduled jobs and triggers.
- `blender/`: generator scripts for the Carousel and Clock Tower models and the shared Blender helpers.
- `tests/`: unit tests.

## Licence

Gearfolk is released under the MIT licence (see `LICENSE`). It builds on open-source libraries whose notices are in `THIRD_PARTY_NOTICES`.
