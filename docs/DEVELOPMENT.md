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
