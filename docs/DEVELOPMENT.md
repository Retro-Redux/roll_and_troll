# Working on Roll & Troll

Notes for anyone changing the game. To just play it, go to https://retro-redux.github.io/roll_and_troll/.

## How it is published

The whole game runs inside the page: the Python rules engine is loaded with Pyodide, so there is
no server. Every push to `main` rebuilds and republishes the page (`.github/workflows/pages.yml`).
`make site` builds the same static site into `_site/`.

## Run it locally

You need [uv](https://docs.astral.sh/uv/) and Python 3.12 or newer.

```
make run
```

Then open http://localhost:8000.

## What is in here

| Path | What it is |
| --- | --- |
| `web/` | The game screens: plain HTML, CSS and JavaScript modules, no build step |
| `web/config.js` | The game's name and tagline, in one place |
| `web/dice.js` | How a dice roll is shown, separate so it can be restyled on its own |
| `web/board.js` | The flat board, drawn top-down with pieces to scale |
| `web/assets/` | Racer portraits, animation sheets, fonts and scoring chips |
| `web/portraits.js` | Shared racer artwork and hover controls |
| `server/src/derby/` | The play layer: match flow, the person's turns and choices, the HTTP API |
| `server/src/derby/cast.json` | Racer names, power titles and card text |
| `server/src/magsim/` | The rules engine (third-party, see below) |

## Tests

```
make test
```

The tests play complete matches through the same calls the browser makes.

## Racer artwork

Use each key from `server/src/derby/cast.json` as the filename stem in
`web/assets/racers/`. The game displays `<id>-idle.webp` (512 × 512) and
loads `<id>.webp` on demand. The sheet contains four columns and two rows
of 512 × 512 frames in reading order. Hover, keyboard focus or touch plays
one loop per second until you leave. Reduced motion keeps the idle portrait.
Peacock uses `hare` and Stunt Double uses `twin`.

With Playwright and its browsers installed, run the following against a
running local game to check all 36 cards and the playback controls.

```
node tools/test_portraits.cjs http://localhost:8000 chromium
node tools/test_portraits.cjs http://localhost:8000 firefox
```

Painted art lives under `web/assets`: `logo*.png` (title and menu), `boards/` (one backdrop per track), `tiles/` (board space icons), `chips/` (scoring chips), `cards/` and `wildcards/` (card frames and the surprise card pictures). The game writes all numbers, names and rules text on top of the art.

## Keeping the download small

- `tools/build_site.py` packs the rules engine and Python's runtime (`*.packed`, gzip); `web/engine-worker.js` unpacks them, with `web/inflate.js` for browsers
  that can't do it themselves.
- It leaves out parts of Python's standard library the game cannot reach (`UNUSED_LIBRARY`). `node tools/test_engine_pack.mjs _site` plays matches on what is left
  and fails when a loaded module imports something left out.
- Full-size originals in `web/assets` that the game never loads stay out of the site (`NOT_SHIPPED`).

## Playing without internet, and new versions

A built site keeps itself on the player's device (`web/sw.js`), so a solo game opens and runs offline. `tools/build_site.py`
names each build after its contents (`web/build.js`) and gives `sw.js` the list of files with their checksums. From the source
folder (`make run`) all of this is off.

- A new version is downloaded beside the old one and counts only when every file matches the list.
- On a first visit everything a race needs comes first (`LATER` in `sw.js` is the rest: the manual's paintings and the racers' moving
  pictures). Solo play works offline from then on; a racer without its moving picture stands still.
- A new version takes over with a reload on the title screen, or before hosting or joining a game with friends (`web/offline.js`). Never during a race, while
  this device has a seat in a friends game, or while a second window has the game open.
- A new player can join a room only when both devices run the same scripts and rules engine (`CODE` in `build.js`).
- On raw.githack.com test builds it is off unless the link ends in `?offline`.

After changing files inside a built `_site`, run `python3 tools/build_site.py --stamp _site`. `tools/test_offline.cjs` checks all of the above.
