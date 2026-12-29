"""The browser build's match must behave exactly like the server's."""
import json
import time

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


def play_server(seed, draft):
    match = Match("Tester", 3, seed, draft=draft)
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


def play_local(seed, draft):
    match = LocalMatch("Tester", 3, seed, draft=draft)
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
