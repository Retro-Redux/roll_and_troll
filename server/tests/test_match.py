"""Plays whole matches through the same calls the web client makes."""
import time

import pytest

from derby.cast import CAST
from derby.match import HAND_SIZE, RACES, Match
from magsim.core.registry import RACER_ABILITIES


def play_to_end(match: Match, limit: float = 60.0) -> None:
    deadline = time.monotonic() + limit
    while match.status not in ("finished", "error"):
        assert time.monotonic() < deadline, f"match stalled in {match.status} with {match.pending}"
        view = match.view()
        pending = view["pending"]
        if pending is None:
            time.sleep(0.002)
            continue
        if pending["type"] == "select":
            me = view["players"][0]
            match.act("select", next(card for card in view["hand"] if card not in me["used"]))
        elif pending["type"] == "decision":
            match.act("decision", pending["options"][0]["id"])
        else:
            match.act(pending["type"], None)
        while match.pending is pending and match.status not in ("finished", "error"):
            time.sleep(0.001)


def test_every_cast_member_exists_in_the_engine() -> None:
    assert len(CAST) == 36
    assert all(entry["engine"] in RACER_ABILITIES for entry in CAST.values())


@pytest.mark.parametrize("seed", range(12))
def test_a_person_can_finish_a_match_against_cpu_players(seed: int) -> None:
    match = Match("Tester", opponents=1 + seed % 5, seed=seed)
    match.start()
    play_to_end(match)
    assert match.error is None
    assert match.status == "finished"
    assert all(len(player.used) == len(RACES) for player in match.players)
    assert all(len(player.hand) == HAND_SIZE for player in match.players)
    assert sum(player.score for player in match.players) > 0


def test_rejects_actions_that_are_not_expected() -> None:
    match = Match("Tester", opponents=2, seed=1)
    match.start()
    while match.pending is None:
        time.sleep(0.001)
    with pytest.raises(ValueError):
        match.act("roll", None)
    with pytest.raises(ValueError):
        match.act("select", "not-a-card")
    match.close()
