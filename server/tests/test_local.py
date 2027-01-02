"""The browser build's match must behave exactly like the server's."""
import json
import time

import pytest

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
    assert titles["base"] == ["Sunny Sprint", "Tangle Trail", "Sunny Sprint", "Tangle Trail"]
    assert titles["second"] == ["Wildcard Way", "Portal Parade", "Wildcard Way", "Portal Parade"]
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


def play_friends(seed, humans, cpus, draft):
    """Several people in one match, each answering only what is theirs to answer."""
    match = LocalMatch("Host", cpus, seed, draft=draft, friends=[f"Friend {n}" for n in range(1, humans)])
    asked = set()
    for _ in range(20000):
        match.tick()
        views = [match.view(0, seat) for seat in range(humans)]
        if views[0]["status"] == "finished":
            return match, asked
        assert views[0]["status"] != "error", views[0]["error"]
        mine = [view for view in views if view["pending"] and view["pending"]["mine"]]
        if not mine:
            continue
        kind = mine[0]["pending"]["type"]
        asked.add(kind)
        if kind == "select":
            assert all(view["pending"]["type"] == "select" for view in views)
        else:
            assert len(mine) == 1, "one person answers at a time"
            for view in views:
                if not view["pending"]["mine"]:
                    assert "options" not in view["pending"] and "dice" not in view["pending"]
        view = mine[-1]
        you = view["you"]
        if kind == "select":
            value = next(card for card in view["hand"] if card not in view["players"][you]["used"])
        else:
            kind, value = answer_for(view)
        # Nobody else may answer for them.
        other = (you + 1) % humans
        if humans > 1 and not views[other]["pending"]["mine"]:
            try:
                match.act(kind, value, other)
            except ValueError:
                pass
            else:
                raise AssertionError("another player answered")
        match.act(kind, value, you)
    raise AssertionError("match with friends did not finish")


def test_friends_play_a_whole_match_together():
    for seed, humans, cpus, draft in ((1, 2, 0, False), (2, 3, 2, True), (3, 6, 0, True), (4, 4, 1, False)):
        match, asked = play_friends(seed, humans, cpus, draft)
        assert [player.human for player in match.players] == [True] * humans + [False] * cpus
        assert len(match.history) == 4
        assert {"select", "roll", "continue"} <= asked
        for player in match.players:
            assert len(player.used) == 4


def test_a_hand_is_only_shown_to_its_owner():
    match = LocalMatch("Host", 1, 7, friends=["Friend"])
    host, friend = match.view(0, 0), match.view(0, 1)
    assert host["hand"] != friend["hand"] and host["you"] == 0 and friend["you"] == 1
    assert isinstance(host["players"][1]["used"], int) and isinstance(friend["players"][1]["used"], list)
    # Picks are secret and made at the same time: the first pick waits for the second.
    match.act("select", friend["hand"][0], 1)
    assert match.view(0, 1)["pending"] == {"type": "select", "waiting": [0], "mine": False, "picked": friend["hand"][0]}
    assert match.view(0, 0)["pending"]["picked"] is None and match.view(0, 0)["status"] == "select"
    match.act("select", host["hand"][0], 0)
    assert match.view(0, 0)["status"] == "racing"
    # A CPU seat has no view.
    try:
        match.view(0, 2)
    except ValueError:
        pass
    else:
        raise AssertionError("a CPU seat gave a view")


def test_friends_reach_the_match_through_the_browser_requests():
    made = json.loads(handle("POST", "/api/match", json.dumps({"name": "Host", "friends": ["Ann", "Bo"], "opponents": 0})))["body"]
    assert [player["name"] for player in made["players"]] == ["Host", "Ann", "Bo"]
    seen = json.loads(handle("GET", f"/api/match/{made['id']}?since=0&viewer=2"))["body"]
    assert seen["you"] == 2 and seen["pending"]["mine"]
    refused = json.loads(handle("POST", f"/api/match/{made['id']}/act", json.dumps({"type": "select", "value": seen["hand"][0], "player": 1})))
    assert refused["status"] == 409
    taken = json.loads(handle("POST", f"/api/match/{made['id']}/act", json.dumps({"type": "select", "value": seen["hand"][0], "player": 2})))
    assert taken["status"] == 200


def test_with_friends_captions_name_players_and_questions_say_who_they_are_about():
    match, _ = play_friends(2, 3, 2, True)
    assert match.friends and match.view(0, 0)["friends"]
    # Frames are kept for the last race only; that is enough to see whose racer each caption is about.
    turns = [frame["text"] for frame in match.frames if frame["kind"] == "turn"]
    assert turns and all(any(text.startswith(f"{player.name}'s turn (") for player in match.players) for text in turns)
    rolls = [frame["text"] for frame in match.frames if frame["kind"] == "roll"]
    assert rolls and all(any(text.startswith(f"{player.name}'s ") for player in match.players) for text in rolls)
    # Alone, captions stay as they were.
    solo = LocalMatch("Tester", 3, 5)
    assert not solo.friends and not solo.view()["friends"]


def test_a_friend_guesses_the_secret_die_and_everyone_else_is_told_who_is_guessing():
    asked = 0
    for seed in range(8):
        match = LocalMatch("Host", 0, seed, racers="second", friends=["Friend"])
        match.players[1].hand = ["cheatah"] + [card for card in match.players[1].hand if card != "cheatah"][:3]
        match.players[0].hand = [card for card in sorted(match.deck) if card not in match.players[1].hand][:4]
        match._checkpoint = None
        match._advance()
        for _ in range(4000):
            views = [match.view(0, seat) for seat in (0, 1)]
            if views[0]["status"] == "finished":
                break
            assert views[0]["status"] != "error", views[0]["error"]
            pending = match.pending
            if pending["type"] == "select":
                for seat in pending["waiting"][:]:
                    hand = views[seat]["hand"]
                    used = views[seat]["players"][seat]["used"]
                    match.act("select", "cheatah" if "cheatah" in hand and "cheatah" not in used else next(c for c in hand if c not in used), seat)
                continue
            owner = pending.get("player", 0)
            if pending.get("power") == "CardSharkGuess":
                asked += 1
                # The host guesses the die their friend set; the friend is told who is guessing and sees no options.
                assert owner == 0 and views[0]["pending"]["mine"]
                other = views[1]["pending"]
                assert other["mine"] is False and "options" not in other and other["about"] == pending["racer"]
            if pending.get("power") == "CheatahSleightOfPaw":
                assert "options" not in views[1 - owner]["pending"] and "note" not in views[1 - owner]["pending"]
            kind, value = answer_for(views[owner])
            match.act(kind, value, owner)
        else:
            raise AssertionError("match did not finish")
        told = [frame["text"] for frame in match.frames if frame.get("guess")]
        assert all("Host guesses" in text for text in told)
    assert asked


def test_a_computer_player_never_shares_a_name_with_a_person():
    match = LocalMatch("dot", 5, 3, friends=["FIZZ"])
    names = [player.name.lower() for player in match.players]
    assert len(names) == 6 and len(set(names)) == 6
    assert [player.name for player in LocalMatch("Ann", 5, 3).players][1:] == ["Dot", "Fizz", "Moxie", "Pip", "Juno"]


def test_a_saved_match_is_restored_to_exactly_where_it_stopped():
    """Saved after a choice in the draft, mid-race and between races: the copy shows every player the same thing."""
    import json as _json
    import random as _random
    for seed, draft in ((5, True), (6, False)):
        match = LocalMatch("Host", 1, seed, draft=draft, friends=["Friend 1", "Friend 2"])
        pick = _random.Random(seed)
        compared = 0
        for step in range(20000):
            match.tick()
            views = [match.view(0, seat) for seat in range(3)]
            if views[0]["status"] == "finished":
                break
            mine = [view for view in views if view["pending"] and view["pending"]["mine"]]
            if not mine:
                continue
            view = mine[-1]
            kind = view["pending"]["type"]
            if kind == "select":
                value = next(card for card in view["hand"] if card not in view["players"][view["you"]]["used"])
            else:
                kind, value = answer_for(view)
            match.act(kind, value, view["you"])
            if pick.random() < 0.08:
                copy = LocalMatch.restore(_json.loads(_json.dumps(match.save())))
                assert copy.id == match.id
                for seat in range(3):
                    assert copy.view(0, seat) == match.view(0, seat)
                compared += 1
        assert compared > 5
        assert match.view()["status"] == "finished"
        final = LocalMatch.restore(match.save())
        assert final.view() == match.view()


def test_a_saved_match_that_would_play_out_differently_is_refused():
    """After an update of the rules the same dice and choices may lead elsewhere: that is said, not passed over."""
    match = LocalMatch("Ann", 2, 4, draft=True)
    while match.stage == "draft":
        view = match.view()
        if view["pending"]:
            match.act("draft", view["draft"]["pool"][0])
        match.tick()
    saved = match.save()  # the last draft picks came after the last choice
    assert LocalMatch.restore(saved).view() == match.view()
    saved["stands"][2][0] += 1
    with pytest.raises(ValueError, match="updated since"):
        LocalMatch.restore(saved)
    del saved["stands"]  # kept by an earlier version, which did not write it down
    assert LocalMatch.restore(saved).id == match.id


def test_a_pass_while_the_race_is_being_set_up_does_not_stop_the_match() -> None:
    # A power can ask its question before the race exists. Turning it down is told to the others once it does.
    for seed in (3, 11):
        match = LocalMatch("Ann", 0, seed=seed, draft=False, friends=["Ben", "Cleo", "Dev"])
        for _ in range(5000):
            views = [match.view(10**6, player) for player in range(4)]
            assert views[0]["status"] != "error", views[0].get("error")
            if views[0]["status"] == "finished":
                break
            for player, view in enumerate(views):
                pending = view.get("pending")
                if not pending or not pending.get("mine"):
                    continue
                value = None
                if pending["type"] == "decision":
                    ids = [option["id"] for option in pending["options"]]
                    value = "pass" if "pass" in ids else "no" if "no" in ids else ids[0]
                elif pending["type"] == "select":
                    value = next(card for card in view["hand"] if card not in view["players"][view["you"]]["used"])
                match.act(pending["type"], value, player)
                break
        else:
            raise AssertionError("the match did not finish")


def _mirror_match(seed: int, asks: bool = False):
    """One race with Mirror in the person's hands against Shadow. Returns the match, the options Mirror was asked
    about each time, and where everyone stood at each move."""
    match = LocalMatch("Ann", 3, seed)
    match.asks_lone_leader = asks
    match.players[0].hand[0], match.players[1].hand = "copycat", ["scoocher"]
    match._save()  # noqa: SLF001
    asked = []
    match.act("select", "copycat")
    while match.stage == "race":
        assert match.status != "error", match.error
        pending = match.pending
        value = pending["options"][0]["id"] if pending["type"] == "decision" else None
        if pending.get("power") == "CopyLead":
            asked.append(len(pending["options"]))
        match.act(pending["type"], value)
    assert match.status != "error", match.error
    return match, asked, [[racer["pos"] for racer in frame["racers"]] for frame in match.frames]


def test_mirror_is_only_asked_when_there_is_a_choice_and_the_race_is_the_same():
    before = after = 0
    for seed in range(12):
        _, old, old_race = _mirror_match(seed, asks=True)
        _, new, race = _mirror_match(seed)
        assert race == old_race
        assert all(options > 1 for options in new) and len(new) == sum(options > 1 for options in old)
        before, after = before + len(old), after + len(new)
    assert after < before


def test_a_match_saved_while_mirror_was_still_asked_every_time_can_be_opened():
    for seed in range(200):
        match = LocalMatch("Ann", 3, seed)
        if "copycat" in match.players[0].hand:
            break
    match.asks_lone_leader = True
    match.act("select", "copycat")
    lone = 0
    while match.stage == "race" and lone < 3:
        kind, value = answer_for(match.view())
        lone += match.pending.get("power") == "CopyLead" and len(match.pending["options"]) == 1
        match.act(kind, value)
    assert lone == 3
    saved = match.save()
    del saved["asksLoneLeader"]
    copy = LocalMatch.restore(saved)
    assert copy.view() == match.view() and copy.save()["asksLoneLeader"] is True
