"""The browser build's match must behave exactly like the server's."""
import json
import time

from derby.cast import CAST
from derby.local import LocalMatch, handle
from derby.match import Match


def answer_for(view):
    pending = view["pending"]
    kind = pending["type"]
    if kind == "select":
        return kind, next(card for card in view["hand"] if card not in view["players"][0]["used"])
    if kind == "draft":
        return kind, view["draft"]["pool"][0]
    if kind == "decision":
        return kind, pending["options"][0]["id"]
    return kind, None


def play_server(seed, draft, **sets):
    match = Match("Tester", 3, seed, draft=draft, **sets)
    match.start()
    races, deadline = [], time.monotonic() + 60
    while time.monotonic() < deadline:
        with match.lock:
            view = match.view()
            if view["status"] == "finished":
                return races, view
            assert view["status"] != "error", view["error"]
            if view["pending"] is None:
                match.lock.wait(timeout=0.05)
                continue
            kind, value = answer_for(view)
            if kind == "continue":
                races.append(view["frames"])
        match.act(kind, value)
        with match.lock:
            while match.pending is not None and match._answer is not None:
                match.lock.wait(timeout=0.05)
    raise AssertionError("server match did not finish")


def play_local(seed, draft, **sets):
    match = LocalMatch("Tester", 3, seed, draft=draft, **sets)
    races = []
    for _ in range(5000):
        match.tick()
        view = match.view()
        if view["status"] == "finished":
            return races, view
        assert view["status"] != "error", view["error"]
        if view["pending"] is None:
            continue
        kind, value = answer_for(view)
        if kind == "continue":
            races.append(view["frames"])
        match.act(kind, value)
    raise AssertionError("local match did not finish")


def test_local_match_matches_server_match():
    for seed in range(6):
        for draft in (False, True):
            server_races, server_view = play_server(seed, draft)
            local_races, local_view = play_local(seed, draft)
            assert local_races == server_races, (seed, draft)
            assert local_view["history"] == server_view["history"]
            assert [p["score"] for p in local_view["players"]] == [p["score"] for p in server_view["players"]]


def test_handle_routes():
    assert "tinker" in json.dumps(json.loads(handle("GET", "/api/cast"))["body"]).lower()
    created = json.loads(handle("POST", "/api/match", json.dumps({"name": "A", "opponents": 2, "seed": 3})))["body"]
    assert created["pending"]["type"] == "select"
    wrong = json.loads(handle("POST", f"/api/match/{created['id']}/act", json.dumps({"type": "roll"})))
    assert wrong["status"] == 409
    ok = json.loads(handle("POST", f"/api/match/{created['id']}/act", json.dumps({"type": "select", "value": created["hand"][0]})))
    assert ok["status"] == 200
    view = json.loads(handle("GET", f"/api/match/{created['id']}?since=0"))["body"]
    assert view["status"] == "racing" and view["frames"]
    assert json.loads(handle("GET", "/api/match/nope"))["status"] == 404


def play_random(seed, racers, tracks):
    """Play a whole match with random answers and return the final view and every frame shown."""
    import random

    picker = random.Random(seed)
    match = LocalMatch("Tester", picker.randint(1, 5), seed, draft=seed % 3 == 0, racers=racers, tracks=tracks)
    frames = []
    for _ in range(20000):
        match.tick()
        view = match.view()
        if view["status"] == "finished":
            return view, frames
        assert view["status"] != "error", f"{view['error']} with {[seat['card'] for seat in view['lineup']]}"
        pending = view["pending"]
        if pending is None:
            continue
        kind = pending["type"]
        if kind == "select":
            value = picker.choice([card for card in view["hand"] if card not in view["players"][0]["used"]])
        elif kind == "draft":
            value = picker.choice(view["draft"]["pool"])
        elif kind == "decision":
            value = picker.choice(pending["options"])["id"]
        else:
            value = None
            if kind == "continue":
                frames += view["frames"]
        match.act(kind, value)
    raise AssertionError("match did not finish")


def test_first_set_is_the_default_and_unchanged():
    view = LocalMatch("Tester", 3, 5).view()
    assert view["sets"] == {"racers": "base", "tracks": "base"}
    assert all(CAST[card]["set"] == "base" for card in view["hand"])
    assert view["race"]["title"] == "Sunny Sprint"


def test_racer_choice_decides_who_is_dealt():
    for racers, allowed in (("base", {"base"}), ("second", {"second"}), ("both", {"base", "second"})):
        seen = set()
        for seed in range(12):
            match = LocalMatch("Tester", 5, seed, racers=racers)
            seen |= {CAST[card]["set"] for player in match.players for card in player.hand}
        assert seen == allowed


def test_track_choice_decides_where_races_run():
    titles = {tracks: [race["title"] for race in LocalMatch("Tester", 2, 1, tracks=tracks).races]
              for tracks in ("base", "second", "both")}
    assert titles["base"] == ["Sunny Sprint", "Sunny Sprint", "Tangle Trail", "Tangle Trail"]
    assert titles["second"] == ["Wildcard Way", "Wildcard Way", "Portal Parade", "Portal Parade"]
    assert titles["both"] == ["Sunny Sprint", "Tangle Trail", "Wildcard Way", "Portal Parade"]


def test_second_set_matches_play_to_the_end():
    wildcards = 0
    for seed in range(24):
        racers, tracks = (("second", "second"), ("both", "both"), ("second", "base"), ("base", "second"))[seed % 4]
        view, frames = play_random(seed, racers, tracks)
        assert len(view["history"]) == 4
        assert sum(player["score"] for player in view["players"]) == sum(
            result["points"] for race in view["history"] for result in race["results"])
        wildcards += sum(frame["kind"] == "wildcard" for frame in frames)
    assert wildcards > 0


def test_browser_and_server_agree_with_the_second_set():
    server_races, server_view = play_server(11, False, racers="both", tracks="both")
    local_races, local_view = play_local(11, False, racers="both", tracks="both")
    assert local_races == server_races
    assert local_view["players"] == server_view["players"]
