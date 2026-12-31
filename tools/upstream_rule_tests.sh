#!/usr/bin/env bash
# Runs the rule tests of the engine we started from (pschonev/magsim, MIT) against our copy of it.
#
# Their tests are fetched at a fixed commit each time and never stored here. Our engine files are laid
# over theirs, so every test exercises our code. Usage: tools/upstream_rule_tests.sh [extra pytest args]
set -euo pipefail

COMMIT=d5ecc77
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

git clone --quiet https://github.com/pschonev/magsim.git "$WORK/upstream"
git -C "$WORK/upstream" checkout --quiet "$COMMIT"

mkdir -p "$WORK/overlay"
cp -r "$WORK/upstream/src/magsim" "$WORK/overlay/magsim"
cp -r "$ROOT/server/src/magsim/." "$WORK/overlay/magsim/"

# Where we rule differently on purpose (see server/tests/test_rule_conflicts.py):
#  - two racers with the same prediction power no longer both take second place;
#  - a loop of powers now ends when it repeats, instead of stopping the race with an error;
#  - racers pulled in by the once-per-race round-up land together, so no stop-on-my-space power goes off,
#    the toll included (that racer's own fine print).
# The third needs a newer table library than theirs pins and has nothing to do with rules.
cd "$WORK/upstream"
PYTHONPATH="$WORK/overlay" uv run --no-project --python 3.13 \
  --with "pytest>=8.3,<9" --with rich --with cappa --with msgspec --with tqdm --with polars --with duckdb-engine \
  python -m pytest tests/racers tests/engine tests/core tests/misc -q -p no:cacheprovider \
  --deselect tests/racers/test_open_questions.py::test_understudy_copying_mastermind_and_mastermind_both_claim_second \
  --deselect tests/engine/test_loop_detection.py::test_scoocher_understudy_cascade_on_bonkbug_board_is_aborted \
  --deselect tests/racers/test_hotel.py::test_hotel_charges_racer_warped_onto_it \
  --deselect tests/misc/test_racer_speed_stat.py \
  "$@"
