"""Shuffled boards keep every special space of a track and never put them anywhere silly."""
import json
import random
from collections import Counter

import pytest
from magsim.engine.board import BOARD_DEFINITIONS

from derby.local import LocalMatch, handle
from derby.match import Match
from derby.shuffle import lay_out, shuffle_plan

SEEDS = range(400)


def tiles_of(track: str, seed: int) -> dict[int, dict]:
    plan = shuffle_plan(BOARD_DEFINITIONS[track](), random.Random(seed))
    return Match._tiles(lay_out(BOARD_DEFINITIONS[track](), plan))  # noqa: SLF001


def longest_row(places: list[int]) -> int:
    best = row = 1
    for before, after in zip(places, places[1:], strict=False):
        row = row + 1 if after == before + 1 else 1
        best = max(best, row)
    return best


def evenly_spread(places: list[int]) -> bool:
    edges = [0, *places, 29]
    return (all(1 <= place <= 28 for place in places)
            and all(after - before <= 7 for before, after in zip(edges, edges[1:], strict=False))
            and all(2 <= sum(low <= place <= high for place in places) <= 5 for low, high in ((1, 10), (11, 20), (21, 29))))


def test_tangle_trail_keeps_its_spaces_and_never_gets_silly():
    usual = Match._tiles(BOARD_DEFINITIONS["WildWilds"]())  # noqa: SLF001
    counted = Counter(json.dumps(tile) for tile in usual.values())
    seen = set()
    for seed in SEEDS:
        tiles = tiles_of("WildWilds", seed)
        seen.add(json.dumps(tiles))
        assert Counter(json.dumps(tile) for tile in tiles.values()) == counted
        places = sorted(tiles)
        assert evenly_spread(places) and longest_row(places) <= 2, places
        for place, tile in tiles.items():
            if tile["kind"] == "move":
                # Every arrow leads to a plain space on the track, so nobody is bounced back and forth.
                assert 1 <= place + tile["amount"] <= 29 and place + tile["amount"] not in tiles
        for alike, apart in ((lambda t: t["kind"] == "trip", 4), (lambda t: t["kind"] == "star", 6),
                             (lambda t: t.get("amount", 0) < 0, 4), (lambda t: t["kind"] == "move" and t["amount"] > 0, 3)):
            spots = [place for place in places if alike(tiles[place])]
            assert all(after - before >= apart for before, after in zip(spots, spots[1:], strict=False))
    assert len(seen) == len(SEEDS)


def test_portals_stay_in_pairs_that_go_somewhere():
    for seed in SEEDS:
        tiles = tiles_of("WhirlyWorld", seed)
        places = sorted(tiles)
        assert len(places) == 12 and evenly_spread(places) and longest_row(places) <= 3
        assert all(tiles[tile["to"]]["to"] == place for place, tile in tiles.items())
        jumps = [tile["to"] - place for place, tile in tiles.items() if tile["to"] > place]
        assert all(2 <= jump <= 7 for jump in jumps) and 18 <= sum(jumps) <= 26 and jumps.count(2) <= 1
        for place, tile in tiles.items():  # no two portals side by side that lead side by side
            assert place + 1 not in tiles or abs(tiles[place + 1]["to"] - tile["to"]) != 1


def test_the_surprise_stays_near_its_usual_space_and_plain_tracks_stay_plain():
    usual = BOARD_DEFINITIONS["TwistyTwirl"]().twist_after_tile
    spots = {shuffle_plan(BOARD_DEFINITIONS["TwistyTwirl"](), random.Random(seed))["surprise"] for seed in SEEDS}
    assert spots == set(range(usual - 3, usual + 4))
    assert tiles_of("Standard", 1) == {}


def play(match: LocalMatch, seed: int, each=lambda match: None) -> list[dict]:
    """The match with random answers. Returns what each race's board looked like when it started."""
    pick, boards = random.Random(seed), []
    for _ in range(20000):
        match.tick()
        view = match.view()
        assert view["status"] != "error", view["error"]
        if view["status"] == "finished":
            return boards
        pending = view["pending"]
        if view["race"]["number"] > len(boards):
            boards.append({key: view["race"][key] for key in ("track", "tiles", "wildcardAfter")})
        if not pending:
            continue
        kind = pending["type"]
        value = None
        if kind == "select":
            value = pick.choice([card for card in view["hand"] if card not in view["players"][0]["used"]])
        elif kind == "draft":
            value = pick.choice(view["draft"]["pool"])
        elif kind == "decision":
            value = pick.choice(pending["options"])["id"]
        match.act(kind, value)
        each(match)
    raise AssertionError("the match did not finish")


@pytest.mark.parametrize(("tracks", "seed"), [("base", 1), ("second", 2), ("both", 3)])
def test_a_shuffled_match_plays_out_and_comes_back_from_a_save_the_same(tracks: str, seed: int):
    often, compared = random.Random(seed), []

    def compare(match: LocalMatch) -> None:
        if often.random() < .15:
            copy = LocalMatch.restore(json.loads(json.dumps(match.save())))
            assert copy.view() == match.view()
            compared.append(copy.race_index)

    boards = play(LocalMatch("Ann", 3, seed, draft=True, racers="both", tracks=tracks, shuffled=True), seed, compare)
    assert len(compared) > 3
    assert len(boards) == 4
    usual = play(LocalMatch("Ann", 3, seed, racers="both", tracks=tracks), seed)
    for shuffled, plain in zip(boards, usual, strict=True):
        assert shuffled["track"] == plain["track"] and len(shuffled["tiles"]) == len(plain["tiles"])
        assert shuffled["tiles"] != plain["tiles"] or not plain["tiles"]
    if tracks == "base":  # a track raced twice is shuffled twice
        assert boards[1]["tiles"] != boards[3]["tiles"]


def test_the_race_is_run_on_the_board_that_is_shown():
    match = LocalMatch("Ann", 1, 9, tracks="second", shuffled=True)
    match.act("select", match.view()["hand"][0])
    view = match.view()
    assert match.engine.state.board.twist_after_tile == view["race"]["wildcardAfter"]
    opening = Match(" Ann", 1, 9, tracks="second", shuffled=True)
    assert [race["plan"] for race in opening.races] == [race["plan"] for race in match.races]


def test_boards_are_original_unless_shuffled_is_asked_for():
    asked = {"name": "Ann", "opponents": 1, "seed": 4, "tracks": "second"}
    plain = json.loads(handle("POST", "/api/match", json.dumps(asked)))["body"]
    assert plain["sets"]["shuffled"] is False and plain["race"]["wildcardAfter"] == 13
    mixed = json.loads(handle("POST", "/api/match", json.dumps({**asked, "shuffled": True})))["body"]
    assert mixed["sets"]["shuffled"] is True and mixed["hand"] == plain["hand"]
    # A match saved before boards could be shuffled.
    saved = LocalMatch("Ann", 1, 4).save()
    del saved["shuffled"]
    assert LocalMatch.restore(saved).shuffled is False
