"""Whole races and whole matches with every rule checked after every turn.

The single rulings live in test_rule_conflicts.py. These run racers against each other in bulk: every
pairing once, mixed fields of two to seven, whole matches as the browser plays them, and the line-ups
that once broke a rule. A broken rule raises RuleBroken with the line-up, track and seed to replay it.
"""

from __future__ import annotations

import itertools
import random

import pytest
from rules_harness import TRACKS, play_match, run_race

from derby.cast import CAST
from derby.match import REWARDS, WILDCARDS

CARDS = sorted(CAST)
PAIRS = list(itertools.combinations(CARDS, 2))
FILLER = "re_runner"  # a third racer, so powers that need "another racer" have one


@pytest.mark.parametrize("part", range(8))
def test_every_pairing_of_racers_runs_a_clean_race(part: int) -> None:
    for number, (first, second) in enumerate(PAIRS):
        if number % 8 != part:
            continue
        lineup = (first, second, FILLER) if number % 2 else (second, FILLER, first)
        run_race(lineup, TRACKS[number % len(TRACKS)], number, points=(number % 3, 1, 0))


@pytest.mark.parametrize("part", range(4))
def test_mixed_fields_run_clean_races(part: int) -> None:
    for seed in range(part * 100, part * 100 + 100):
        pick = random.Random(seed)
        lineup = tuple(pick.sample(CARDS, pick.randint(2, 7)))
        points = tuple(pick.choice((0, 0, 1, 3, 6)) for _ in lineup)
        run_race(lineup, pick.choice(TRACKS), seed, points=points)


@pytest.mark.parametrize("wildcard", sorted(WILDCARDS))
def test_every_surprise_card_runs_clean_races(wildcard: str) -> None:
    for seed in range(12):
        pick = random.Random(f"{wildcard}{seed}")
        run_race(tuple(pick.sample(CARDS, pick.randint(3, 6))), "TwistyTwirl", seed, wildcard=wildcard)


ONCE_BROKEN = [
    (("penguin", "copycat", "understudy", "scoocher", "overtaker"), "WildWilds", 2915, (6, 3, 0, 1, 1), None),
    (("copycat", "null", "icarus"), "TwistyTwirl", 8052, (3, 6, 0), "Curse Wands"),
    (("streaker", "gunk", "centaur", "rocket_scientist", "mush"), "WildWilds", 3290, (0, 6, 0, 1, 0), None),
    (("null", "understudy", "re_runner"), "TwistyTwirl", 0, (0, 1, 0), None),
    (("cheerleader", "mouth", "re_runner"), "TwistyTwirl", 0, (0, 1, 0), None),
    (("coach", "copycat", "re_runner"), "Standard", 0, (0, 1, 0), None),
    (("coach", "nepo_baby", "doppelganger"), "Standard", 1, (0, 1, 0), None),
]


@pytest.mark.parametrize(("lineup", "track", "seed", "points", "wildcard"), ONCE_BROKEN)
def test_races_that_once_broke_a_rule_stay_fixed(lineup, track, seed, points, wildcard) -> None:  # noqa: ANN001
    lineup = tuple(card for card in lineup if card in CAST)
    run_race(lineup, track, seed, points=points[: len(lineup)], wildcard=wildcard)


@pytest.mark.parametrize(
    ("seed", "opponents", "racers", "tracks", "draft"),
    [
        (1, 1, "base", "base", False),
        (2, 2, "second", "second", True),
        (3, 3, "both", "both", False),
        (4, 4, "both", "second", True),
        (5, 5, "base", "both", False),
        (6, 2, "both", "both", False),
        (7, 3, "second", "base", False),
        (8, 1, "both", "second", False),
    ],
)
def test_whole_matches_add_up(seed: int, opponents: int, racers: str, tracks: str, draft: bool) -> None:  # noqa: FBT001
    match = play_match(seed, opponents=opponents, racers=racers, tracks=tracks, draft=draft)
    assert len(match.history) == len(REWARDS)
    assert len(match.winners) == sum(1 for race in match.history if any(row["place"] == 1 for row in race["results"]))


def test_cards_that_raced_are_out_of_the_deck_for_powers_that_draw() -> None:
    for seed in range(20, 24):
        match = play_match(seed, opponents=3, racers="both", tracks="both")
        raced = {CAST[row["card"]]["engine"] for race in match.history for row in race["results"]}
        assert raced <= match.spent, f"seed {seed}: still in the deck after racing: {sorted(raced - match.spent)}"
