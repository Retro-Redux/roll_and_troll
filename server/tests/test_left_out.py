"""The racers a host leaves out of a game with friends."""

import json
import random

import pytest
from fastapi.testclient import TestClient

from derby.app import app
from derby.cast import CAST
from derby.local import LocalMatch, handle
from derby.match import MAX_LEFT_OUT, Match

BASE = sorted(card for card, entry in CAST.items() if entry["set"] == "base")
SECOND = sorted(card for card, entry in CAST.items() if entry["set"] == "second")


def play(match: LocalMatch, seed: int, each=lambda match: None) -> set[str]:
    """The match with random answers from everyone. Returns every racer that was dealt, laid out, run or drawn."""
    pick, seen = random.Random(seed), set()
    for _ in range(20000):
        match.tick()
        assert match.status != "error", match.error
        if match.draft:
            seen |= {card for line in (match.draft["pool"], *match.draft["lines"]) for card in line}
        seen |= {card for player in match.players for card in player.hand}
        seen |= {racer["card"] for racer in match.lineup}
        seen |= {part for frame in match.frames for racer in frame["racers"] for part in str(racer.get("card")).split() if part in CAST}
        if match.status == "finished":
            return seen
        pending = match.pending
        if not pending:
            continue
        kind, value = pending["type"], None
        seat = pending["waiting"][0] if kind == "select" else pending.get("player", 0)
        if kind == "select":
            player = match.players[seat]
            value = pick.choice([card for card in player.hand if card not in player.used])
        elif kind == "draft":
            value = pick.choice(match.draft["pool"])
        elif kind == "decision":
            value = pick.choice(pending["options"])["id"]
            seen |= {option["card"] for option in pending["options"] if option.get("card")}
        match.act(kind, value, seat)
        each(match)
    raise AssertionError("the match did not finish")


@pytest.mark.parametrize(("draft", "racers", "seed"), [(True, "base", 3), (False, "base", 4), (False, "second", 5), (True, "both", 6)])
def test_a_racer_left_out_never_turns_up(draft: bool, racers: str, seed: int):
    # The ones most likely to come up in a full game of six: with the same seed they are in the match when allowed.
    people = {"friends": ["Ben", "Cleo"], "draft": draft, "racers": racers, "tracks": "both"}
    usual = play(LocalMatch("Ann", 3, seed, **people), seed)
    out = sorted(usual)[:MAX_LEFT_OUT]
    match = LocalMatch("Ann", 3, seed, **people, left_out=out)
    assert match.view()["leftOut"] == out
    seen = play(match, seed)
    assert seen and not seen & set(out)


def test_powers_cannot_draw_a_racer_left_out():
    for seed in range(4):
        match = LocalMatch("Ann", 3, seed, friends=["Ben"], racers="second", left_out=SECOND[:6])
        for seat in (0, 1):
            match.act("select", match.players[seat].hand[0], seat)
        gone = {CAST[card]["engine"] for card in SECOND[:6]}
        assert not match.engine.state.available_racers & gone


def test_a_list_from_the_other_set_changes_nothing():
    plain = LocalMatch("Ann", 2, 8, friends=["Ben"])
    other = LocalMatch("Ann", 2, 8, friends=["Ben"], left_out=SECOND[:6])
    assert [player.hand for player in plain.players] == [player.hand for player in other.players]


@pytest.mark.parametrize("bad", [BASE[:7], [BASE[0], BASE[0]], ["nobody"], [None], "robot"])
def test_a_list_that_cannot_be_right_is_refused(bad):
    answer = json.loads(handle("POST", "/api/match", json.dumps({"name": "Ann", "opponents": 1, "friends": ["Ben"], "leftOut": bad})))
    assert answer["status"] == 409 and answer["body"]["detail"]


def test_only_games_with_friends_can_leave_racers_out():
    with pytest.raises(ValueError):
        Match("Ann", 3, 1, left_out=BASE[:1])
    asked = {"name": "Ann", "opponents": 2, "leftOut": BASE[:1]}
    with TestClient(app) as client:
        assert client.post("/api/match", json=asked).status_code == 409
        hosted = client.post("/api/match", json={**asked, "friends": ["Ben"]}).json()
    assert hosted["leftOut"] == BASE[:1]


def test_the_list_comes_back_with_a_saved_match():
    match = LocalMatch("Ann", 1, 7, friends=["Ben"], left_out=BASE[:3])
    for seat in (0, 1):
        match.act("select", match.players[seat].hand[0], seat)
    again = LocalMatch.restore(json.loads(json.dumps(match.save())))
    assert again.view()["leftOut"] == BASE[:3]
    assert [player.hand for player in again.players] == [player.hand for player in match.players]
    saved = LocalMatch("Ann", 1, 7, friends=["Ben"]).save()
    del saved["leftOut"]  # a match saved before racers could be left out
    assert LocalMatch.restore(saved).view()["leftOut"] == []
