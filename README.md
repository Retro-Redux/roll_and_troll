# Roll & Troll

![Four cartoon racers run over rainbow hills beneath the Roll & Troll logo](web/assets/ui/share.webp)

A dice race where every racer bends the rules. Play solo in the browser against one to five computer players: get dealt five racers, send one into each of four races, and score points for finishing first or second.

## Play it in a browser

https://retro-redux.github.io/roll_and_troll/

The whole game runs inside the page: the Python rules engine is loaded with Pyodide, so there is
no server. Every push to `main` rebuilds and republishes the page (`.github/workflows/pages.yml`).
`make site` builds the same static site into `_site/`.

## Play it locally

You need [uv](https://docs.astral.sh/uv/) and Python 3.12 or newer.

```
make run
```

Then open http://localhost:8000.

## How a game goes

1. Each player is dealt five racer cards.
2. Before each race, every player secretly picks one racer that has not raced yet.
3. On your turn, roll the die and move. Every racer has a power that changes the rules for itself or for everyone else.
4. The first two racers across the finish line score the race's points. Some spaces and powers award bonus points.
5. After four races, the highest total wins.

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
| `tools/make_art.py` | Regenerates the legacy SVG placeholders and chips. Leaves WebP artwork untouched |

## Tests

```
make test
```

The tests play complete matches through the same calls the browser makes.

## Credits

The rules engine in `server/src/magsim` is from [pschonev/magsim](https://github.com/pschonev/magsim) by Philipp Schoneville, used under the MIT license. Its license text is in `THIRD_PARTY_LICENSES/magsim-LICENSE`. The analysis, simulation and command-line parts of magsim are not included.

The game's name, racers, card text, artwork and screens are original to this project.

The title screen's alternate fonts in `web/assets/fonts` (Shrikhand, Monoton, Bungee Shade, Righteous, Lobster, Rye, Modak, Fascinate) are used under the SIL Open Font License 1.1. Their license texts are in `THIRD_PARTY_LICENSES/fonts`.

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
