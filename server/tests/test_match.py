"""Plays whole matches through the same calls the web client makes."""
import time

import pytest

from derby.cast import CAST
from derby.local import LocalMatch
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
        elif pending["type"] == "draft":
            match.act("draft", view["draft"]["pool"][0])
        elif pending["type"] == "decision":
            match.act("decision", pending["options"][0]["id"])
        else:
            match.act(pending["type"], None)
        # Wait until the match has taken the answer.
        while match._answer is not None and match.status not in ("finished", "error"):
            time.sleep(0.001)


def test_every_cast_member_exists_in_the_engine() -> None:
    assert len(CAST) == 72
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


@pytest.mark.parametrize("seed", range(4))
def test_a_drafted_match_gives_everyone_a_full_team_and_plays_to_the_end(seed: int) -> None:
    match = Match("Tester", opponents=2 + seed, seed=seed, draft=True)
    assert match.view()["status"] == "draft"
    match.start()
    play_to_end(match)
    assert match.error is None and match.status == "finished"
    hands = [card for player in match.players for card in player.hand]
    assert len(hands) == len(set(hands)) == len(match.players) * HAND_SIZE
    assert match.draft["pool"] == []


def test_scores_are_explained_race_by_race() -> None:
    match = Match("Tester", opponents=3, seed=5)
    match.start()
    play_to_end(match)
    assert len(match.history) == len(RACES)
    for player in match.players:
        rows = [row for race in match.history for row in race["results"] if row["player"] == player.id]
        assert sum(row["placing"] + row["bonus"] for row in rows) == player.score


def _race_with(human: str, cpus: list[str], seed: int, answer: int = 0) -> tuple[list[dict], list[dict], list[tuple[int, int]]]:
    """One race with chosen racers: the frames, the questions asked, and the dice the engine really rolled."""
    import magsim.engine.roll as roll

    match = Match("Tester", opponents=len(cpus), seed=seed, racers="both")
    match.players[0].hand = [human] + [card for card in sorted(CAST) if card != human and card not in cpus][:4]
    for player, card in zip(match.players[1:], cpus, strict=True):
        player.hand = [card]
    rolled: list[tuple[int, int]] = []
    original = roll._roll_die

    def spy(engine, roller):  # noqa: ANN001, ANN202
        value = original(engine, roller)
        if engine is match.engine:
            rolled.append((roller, value))
        return value

    roll._roll_die = spy
    questions: list[dict] = []
    try:
        match.start()
        deadline = time.monotonic() + 60
        while True:
            assert time.monotonic() < deadline and match.status != "error", match.error
            pending = match.pending
            if pending is None:
                time.sleep(0.001)
                continue
            if pending["type"] == "continue":
                break
            if pending["type"] == "select":
                match.act("select", human)
            elif pending["type"] == "decision":
                questions.append({**pending, "frames_before": len(match.frames)})
                match.act("decision", pending["options"][min(answer, len(pending["options"]) - 1)]["id"])
            else:
                match.act(pending["type"], None)
            while match.pending is pending:
                time.sleep(0.001)
        return list(match.frames), questions, rolled
    finally:
        roll._roll_die = original
        match.close()


@pytest.mark.parametrize(("human", "cpus"), [
    ("mr_dice_guy", ["duelist", "dicemonger"]), ("duelist", ["legs", "inchworm", "alchemist"]),
    ("show_off", ["party_pooper", "nemesis"]), ("nemesis", ["duelist", "party_pooper"]),
    ("alchemist", ["cheatah", "mr_dice_guy", "show_off"]),
])
@pytest.mark.parametrize("seed", [1, 2, 3])
def test_every_die_reaches_the_client_in_order_with_its_roller(human: str, cpus: list[str], seed: int) -> None:
    frames, _, rolled = _race_with(human, cpus, seed)
    # A frame repeats the dice of a throw that a rerolled die interrupted; `fresh` says where the new ones start.
    sent = [(die["racer"], die["value"]) for frame in frames if frame["kind"] == "dice"
            if not frame.get("guess") for die in frame["dice"][frame.get("fresh", 0):] if not die.get("void")]
    assert sent == rolled
    assert [frame["seq"] for frame in frames] == list(range(len(frames)))


def test_six_dice_arrive_as_one_throw_before_the_question_about_them() -> None:
    frames, questions, _ = _race_with("mr_dice_guy", ["legs", "alchemist"], seed=1)
    asked = [question for question in questions if question["power"] == "MrDiceGuyMore"]
    assert asked
    for question in asked:
        throw = frames[question["frames_before"] - 1]
        assert throw["kind"] == "dice" and len([die for die in throw["dice"] if not die.get("void")]) == 6
        assert question["dice"] == throw["dice"]
        live = [die["value"] for die in throw["dice"] if not die.get("void")]
        repeated = {value for value in live if live.count(value) > 1}
        assert {option["label"] for option in question["options"]} - {"Pass"} == {str(value) for value in repeated}


def test_a_showdown_sends_both_dice_together_before_the_winner_moves() -> None:
    frames, _, _ = _race_with("duelist", ["legs", "inchworm", "alchemist"], seed=2)
    pairs = [frame for frame in frames if frame["kind"] == "dice" and len({die["racer"] for die in frame["dice"]}) == 2]
    assert pairs
    first = pairs[0]
    assert len(first["dice"]) == 2
    after = frames[first["seq"] + 1]
    assert after["racers"] != first["racers"] or after["kind"] in ("turn", "move")


def test_a_question_about_a_roll_carries_that_roll_as_values() -> None:
    _, questions, _ = _race_with("nemesis", ["duelist", "party_pooper"], seed=4)
    asked = [question for question in questions if question["power"] == "NemesisGrudgeMatch"]
    assert asked and all(len(question["dice"]) == 1 and question["dice"][0]["racer"] != question["racer"]
                         for question in asked)
    assert all(str(question["dice"][0]["value"]) in question["note"] for question in asked)


def _record_frames(match: Match) -> list[dict]:
    """Every frame of every race, in order (the match itself only keeps the current race's)."""
    frames: list[dict] = []
    add = match._frame

    def recording(kind: str, **extra) -> None:
        before = len(match.frames)
        add(kind, **extra)
        frames.extend(match.frames[before:])

    match._frame = recording
    return frames


@pytest.mark.parametrize("seed", range(6))
def test_the_loose_beast_shows_its_roll_and_move_before_its_knock_outs(seed: int, monkeypatch: pytest.MonkeyPatch) -> None:
    from derby import match as game

    def with_beast(build):
        def board():
            made = build()
            if made.twist_after_tile is not None:
                made.forced_twists = ["Alchemy Lab"]
            return made
        return board

    monkeypatch.setattr(game, "BOARD_DEFINITIONS", {name: with_beast(build) for name, build in game.BOARD_DEFINITIONS.items()})
    match = Match("Tester", opponents=3 + seed % 3, seed=seed, tracks="second")
    frames = _record_frames(match)
    match.start()
    play_to_end(match)
    assert match.error is None

    moves = [frame for frame in frames if frame["kind"] == "beast"]
    assert moves, "the beast never moved"
    for move in moves:
        assert 1 <= move["die"] <= 6
        assert move["to"] - move["from"] == move["die"] or move["away"]
        # The board that goes with the frame already has the beast where it lands.
        assert move["board"]["beast"] == (None if move["away"] else move["to"])
    # A knocked-out racer stays on the board until the frame that shows it leaving.
    for earlier, frame in zip(frames, frames[1:]):
        if frame["kind"] == "out":
            assert next(racer for racer in earlier["racers"] if racer["idx"] == frame["racer"])["pos"] is not None
            assert next(racer for racer in frame["racers"] if racer["idx"] == frame["racer"])["out"]
    last = None
    for frame in frames:
        if frame["kind"] == "beast":
            last, standing = frame, {racer["idx"]: racer["pos"] for racer in frame["racers"]}
        elif frame["kind"] == "out" and frame.get("by") == "beast":
            assert last is not None and last["from"] < standing[frame["racer"]] < last["to"]
            # The beast's own frame already named everyone it was about to run over.
            assert frame["racer"] in last["caught"]
        elif frame["kind"] == "turn":
            last = None
    # A racer the beast caught is listed as lost to the surprise card, not to whoever's turn it was.
    caught = {(frame["racer"]) for frame in frames if frame.get("by") == "beast"}
    if caught:
        assert any(row["outBy"] == {"kind": "wildcard"} for race in match.history for row in race["results"] if row["out"])
        assert any(row["fate"] == "beast" and row["out"] for race in match.history for row in race["results"])


def test_watching_the_beast_does_not_change_how_a_match_plays_out(monkeypatch: pytest.MonkeyPatch) -> None:
    def played(watched: bool) -> list:
        match = Match("Tester", opponents=4, seed=2, tracks="second")
        if not watched:
            match._on_beast = lambda *move: None
        match.start()
        play_to_end(match)
        return match.history

    assert played(True) == played(False)


def _frames_by_race(match: Match) -> list[list[dict]]:
    """Plays the match and keeps each race's frames, which are cleared when the next race starts."""
    kept: list[list[dict]] = []
    original = match._ask

    def ask(pending: dict):  # noqa: ANN202
        if pending["type"] == "continue":
            kept.append(list(match.frames))
        return original(pending)

    match._ask = ask
    match.start()
    play_to_end(match)
    return kept


def test_a_race_that_runs_too_long_is_called_and_scored_by_position() -> None:
    match = Match("Tester", opponents=4, seed=3)
    match.stall_rounds = 3  # shorter than the menu allows, so every race here runs out of rounds
    races = _frames_by_race(match)
    assert match.status == "finished", match.error
    called = [race for race in match.history if race["called"]]
    assert called
    for race in called:
        placed = sorted((entry for entry in race["results"] if entry["place"]), key=lambda entry: entry["place"])
        assert [entry["place"] for entry in placed] == [1, 2]
        others = [entry["pos"] for entry in race["results"] if not entry["place"] and not entry["out"]]
        assert placed[0]["pos"] >= placed[1]["pos"] >= max(others, default=0)
    for race, frames in zip(match.history, races, strict=True):
        if race["called"]:
            # Three rounds: a warning with 2 left, then with 1, and never one before the first turn.
            warned = [frame["left"] for frame in frames if frame["kind"] == "countdown"]
            assert warned == [2, 1]
            assert frames[1]["kind"] != "countdown"


def test_the_round_limit_is_a_setting_with_warnings_as_it_nears() -> None:
    assert Match("Tester", opponents=2, seed=1).stall_rounds == 15
    assert Match("Tester", opponents=2, seed=1, stall_rounds=5).stall_rounds == 10
    assert Match("Tester", opponents=2, seed=1, stall_rounds=500).stall_rounds == 100
    # At the default, warnings only come in the last three rounds, which most races never reach.
    match = Match("Tester", opponents=3, seed=4)
    races = _frames_by_race(match)
    assert all(frame["left"] <= 3 for frames in races for frame in frames if frame["kind"] == "countdown")


def test_teams_have_four_racers_and_all_of_them_race() -> None:
    match = Match("Tester", opponents=3, seed=5)
    assert HAND_SIZE == 4 and all(len(player.hand) == 4 for player in match.players)
    match.start()
    play_to_end(match)
    assert all(sorted(player.used) == sorted(player.hand) for player in match.players)


def test_the_draft_is_two_snakes_each_from_a_fresh_line() -> None:
    match = Match("Tester", opponents=3, seed=2, draft=True)
    draft = match.draft
    count = len(match.players)
    assert len(draft["pool"]) == 2 * count and [len(line) for line in draft["lines"]] == [2 * count]
    first, second = draft["order"][:2 * count], draft["order"][2 * count:]
    assert first[count:] == first[:count][::-1] and second[count:] == second[:count][::-1]
    # The second line starts with the player after the one who started the first.
    assert second[:count] == first[1:count] + first[:1]
    lines = [set(draft["pool"]), set(draft["lines"][0])]
    match.start()
    play_to_end(match)
    for player in match.players:
        assert len(player.hand) == 4
        assert sum(card in lines[0] for card in player.hand) == 2 and sum(card in lines[1] for card in player.hand) == 2


def test_tracks_alternate() -> None:
    assert [race["track"] for race in Match("Tester", 2, 1, tracks="base").races] == ["Standard", "WildWilds"] * 2
    assert [race["track"] for race in Match("Tester", 2, 1, tracks="second").races] == ["TwistyTwirl", "WhirlyWorld"] * 2


def test_whoever_trailed_the_last_race_opens_the_next() -> None:
    openers = set()
    for seed in range(8):
        match = Match("Tester", opponents=3, seed=seed, racers="both")
        openers.add(match.first_seat)
        opened: list[int] = []
        original = match._ask

        def ask(pending: dict, original=original, opened=opened, match=match):  # noqa: ANN001, ANN202
            if pending["type"] == "continue":
                opened.append(match.lineup[0]["player"])
            return original(pending)

        match._ask = ask
        match.start()
        play_to_end(match)
        assert match.status == "finished", match.error
        for race, nxt in zip(match.history, opened[1:], strict=False):
            rows = race["results"]
            out = [row for row in rows if row["out"]]
            if out:
                assert nxt in {row["player"] for row in out}
            else:
                behind = min(row["pos"] for row in rows if not row["place"])
                assert nxt in {row["player"] for row in rows if not row["place"] and row["pos"] == behind}
    assert len(openers) > 1, "the first race is opened by a roll-off, not always by the same seat"


def test_every_trip_shown_is_counted_in_the_race_result() -> None:
    seen = 0
    for seed in range(4):
        match, shown = Match("Tester", opponents=3, seed=seed, racers="both", tracks="both"), []
        act = match.act

        def count_then_act(kind: str, value: object) -> None:
            if kind == "continue":
                shown.append(sum(frame["kind"] == "trip" for frame in match.frames))  # noqa: B023
            act(kind, value)  # noqa: B023

        match.act = count_then_act
        match.start()
        play_to_end(match)
        assert match.status == "finished", match.error
        assert [sum(race["trips"].values()) for race in match.history] == shown
        seen += sum(shown)
    assert seen


def test_trapdoor_sends_its_racer_on_to_the_next_race(monkeypatch: pytest.MonkeyPatch) -> None:
    from derby import match as match_module

    build = match_module.BOARD_DEFINITIONS["TwistyTwirl"]

    def wildcard_way():  # noqa: ANN202
        made = build()
        made.forced_twists = ["Time Imp"]
        return made

    monkeypatch.setitem(match_module.BOARD_DEFINITIONS, "TwistyTwirl", wildcard_way)
    for seed in range(4):
        match = Match("Tester", opponents=3, seed=seed, tracks="second")
        match.start()
        play_to_end(match)
        assert match.status == "finished", match.error
        first, second, third, fourth = match.history
        sent = [row for row in first["results"] if row["returns"]]
        assert len(sent) == 1 and sent[0]["out"] and sent[0]["outBy"] == {"kind": "wildcard"}
        assert sent[0]["fate"] == "trapdoor"
        assert all(set(race["trips"]) <= {"0", "1", "2", "3"} for race in match.history)
        # It runs in the next race for the same player, beside the racer that player picked, and only once.
        again = [row for row in second["results"] if row["card"] == sent[0]["card"]]
        assert len(again) == 1 and again[0]["player"] == sent[0]["player"]
        assert len(second["results"]) == len(match.players) + 1
        assert sent[0]["card"] not in [row["card"] for row in fourth["results"]]
        # The third race is on the surprise track again, and its racer returns for the last one.
        assert len(fourth["results"]) == len(match.players) + 1
        for player in match.players:
            rows = [row for race in match.history for row in race["results"] if row["player"] == player.id]
            assert sum(row["points"] for row in rows) == player.score


def test_the_person_guesses_the_die_of_a_card_shark_on_their_left() -> None:
    guesses = caught = 0
    for seed in range(6):
        # Two players: the person always sits to the right of the other player's racer.
        match = Match("Tester", opponents=1, seed=seed, racers="second")
        match.players[1].hand = ["cheatah"] + [card for card in match.players[1].hand if card != "cheatah"][:3]
        match.players[0].hand = [card for card in sorted(match.deck) if card not in match.players[1].hand][:4]
        asked: list[dict] = []
        original = match._ask

        def ask(pending: dict, original=original, asked=asked):  # noqa: ANN001, ANN202
            if pending.get("power") == "CardSharkGuess":
                asked.append(pending)
            return original(pending)

        match._ask = ask
        races = _frames_by_race(match)
        assert match.status == "finished", match.error
        guesses += len(asked)
        assert all([option["id"] for option in question["options"]] == list("123456") for question in asked)
        told = [frame for frames in races for frame in frames if frame.get("guess")]
        assert all("You guess 1" in frame["text"] for frame in told)  # play_to_end always answers with the first option
        caught += sum(frame["guess"]["caught"] for frame in told)
    assert guesses and caught


def test_a_die_that_is_rolled_again_is_shown_crossed_out_and_the_throw_stays_whole() -> None:
    frames, questions, rolled = _race_with("mr_dice_guy", ["party_pooper", "inchworm"], seed=1)
    thrown_out = [frame for frame in frames if frame["kind"] == "dice" and frame.get("more")]
    assert thrown_out
    for frame in thrown_out:
        out = frame["dice"][-1]
        assert out["void"] and out["value"] == 6 and "rolled again" in frame["text"]
        # The power's own move comes after the die it threw out, and the throw carries on in a later frame.
        later = next(other for other in frames[frame["seq"] + 1:] if other["kind"] == "dice")
        assert later["fresh"] == len(frame["dice"]) and later["dice"][:later["fresh"]] == frame["dice"]
    # The die frame tells it, so the power is not announced a second time.
    assert not [frame for frame in frames if frame["kind"] == "power" and frame.get("source") == "PartyPooperNoiseComplaint"]
    for question in (question for question in questions if question["power"] == "MrDiceGuyMore"):
        assert len([die for die in question["dice"] if not die.get("void")]) == 6


def test_a_skipped_move_says_why() -> None:
    frames, _, _ = _race_with("mr_dice_guy", ["party_pooper", "inchworm"], seed=1)
    skips = [frame["text"] for frame in frames if frame["kind"] == "skip"]
    assert any("a 1 came up" in text and "Snail" in text for text in skips)


def test_a_roll_thrown_away_is_crossed_out_before_the_new_one() -> None:
    frames, _, _ = _race_with("dicemonger", ["legs", "inchworm"], seed=3, answer=0)
    crossed = [frame for frame in frames if frame["kind"] == "dice" and frame.get("discard")]
    assert crossed
    for frame in crossed:
        before = next(other for other in reversed(frames[:frame["seq"]]) if other["kind"] == "dice")
        after = frames[frame["seq"] + 1]
        # The same dice as were on show, now void, named with the power, and the new throw follows at once.
        assert [die["value"] for die in frame["dice"]] == [die["value"] for die in before["dice"] if not die.get("void")]
        assert all(die["void"] for die in frame["dice"]) and frame["text"].startswith("Second Chance: ")
        assert after["kind"] == "dice" and not after.get("discard")


def test_a_showdown_is_told_by_its_dice_alone() -> None:
    frames, _, _ = _race_with("duelist", ["legs", "inchworm", "alchemist"], seed=2)
    assert [frame for frame in frames if frame.get("showdown")]
    assert not [frame for frame in frames if frame["kind"] == "power" and frame.get("source") == "DuelistDuel"]


def stacked(human_card: str, cpu_card: str, seed: int) -> Match:
    """A Second Spin match where the person holds one chosen card and the first CPU player another."""
    match = Match("Tester", opponents=2, seed=seed, racers="second", tracks="base")  # no surprise cards
    for player, card in ((match.players[0], human_card), (match.players[1], cpu_card)):
        if card not in player.hand:
            spare = next(held for held in player.hand if held not in (human_card, cpu_card))
            for other in match.players:  # whoever was dealt the card takes the spare instead
                other.hand = [spare if held == card else held for held in other.hand]
            player.hand[player.hand.index(spare)] = card
        player.hand.sort(key=lambda held: held != card)  # play_to_end picks the first card left
    return match


@pytest.mark.parametrize("seed", range(4))
def test_lap_dog_runs_again_beside_the_racer_its_player_picks(seed: int) -> None:
    match = stacked("re_runner", "bite_mark", seed)
    match.start()
    play_to_end(match)
    assert match.status == "finished", match.error
    assert len(match.history[0]["results"]) == 3
    holder = next(row["player"] for row in match.history[0]["results"] if row["card"] == "re_runner")
    for race in match.history[1:]:
        # One extra racer: Lap Dog, lined up straight after the racer its holder picked.
        cards = [row["card"] for row in race["results"]]
        assert len(cards) == 4 and cards.count("re_runner") == 1
        seats = {row["idx"]: row for row in race["results"]}
        dog = cards.index("re_runner")
        assert dog > 0 and match.players[holder].used[race["race"] - 1] == seats[dog - 1]["card"]
        holder = seats[dog]["player"]  # a trade during the race hands the card on
    for player in match.players:
        rows = [row for race in match.history for row in race["results"] if row["player"] == player.id]
        assert sum(row["points"] for row in rows) == player.score >= 0


def test_swap_meet_trades_racers_and_each_player_keeps_their_points() -> None:
    trades = 0
    for seed in range(12):
        match = stacked("switcharoo", "re_runner", seed)
        match.start()
        play_to_end(match)
        assert match.status == "finished", match.error
        for player in match.players:
            rows = [row for race in match.history for row in race["results"] if row["player"] == player.id]
            assert sum(row["points"] for row in rows) == player.score >= 0
        first = match.history[0]["results"]
        if next(row["player"] for row in first if row["card"] == "switcharoo") != 0:
            trades += 1
            # The person took someone else's racer, and that player took Swap Meet.
            assert [row["card"] for row in first if row["player"] == 0] != ["switcharoo"]
            assert sorted(row["player"] for row in first) == [0, 1, 2]
    assert trades, "Swap Meet never traded in any of these matches"


def test_a_die_set_in_secret_is_shown_with_the_guess_and_opens_the_turn() -> None:
    frames, questions, _ = _race_with("cheatah", ["legs", "inchworm"], seed=3)
    asked = [question for question in questions if question["power"] == "CheatahSleightOfPaw"]
    assert asked and all(question["opens_turn"] for question in asked)
    for question in asked:
        # The turn is announced, then the question, then the die beside the guess, then the move.
        turn, shown = frames[question["frames_before"] - 1], frames[question["frames_before"]]
        assert turn["kind"] == "turn" and turn["racer"] == question["racer"]
        assert shown["kind"] == "dice" and "guess" in shown and "sets the die to" in shown["text"]
        values = [die["value"] for die in shown["dice"]]
        assert shown["guess"]["caught"] == (len(values) == 2 and values[0] == values[1])
    assert not [frame for frame in frames if frame.get("source") == "CheatahSleightOfPaw"]
    assert [frame["kind"] for frame in frames].count("turn") == len({frame["seq"] for frame in frames if frame["kind"] == "turn"})


def test_metronome_is_asked_in_place_of_the_roll_button() -> None:
    frames, questions, _ = _race_with("legs", ["inchworm", "alchemist"], seed=5)
    asked = [question for question in questions if question["power"] == "LongLegs"]
    assert asked and all(question["opens_turn"] for question in asked)
    turns = [frame for frame in frames if frame["kind"] == "turn"]
    # Each turn is announced once, whether its question or its roll came first.
    assert all(one["racer"] != two["racer"] for one, two in zip(turns, turns[1:]))


def test_costume_change_lets_every_player_swap_in_a_racer_nobody_holds(monkeypatch: pytest.MonkeyPatch) -> None:
    from derby import match as match_module

    build = match_module.BOARD_DEFINITIONS["TwistyTwirl"]

    def wildcard_way():  # noqa: ANN202
        made = build()
        made.forced_twists = ["Swap Meet"]
        return made

    monkeypatch.setitem(match_module.BOARD_DEFINITIONS, "TwistyTwirl", wildcard_way)
    swapped = 0
    for seed in range(6):
        match = Match("Tester", opponents=3, seed=seed, racers="both", tracks="second")
        held = {card for player in match.players for card in player.hand}
        asked: list[dict] = []
        original = match._ask

        def ask(pending: dict, original=original, asked=asked):  # noqa: ANN001, ANN202
            if pending.get("wildcard"):
                asked.append(pending)
            return original(pending)

        match._ask = ask
        match.start()
        play_to_end(match)
        assert match.status == "finished", match.error
        for race in match.history[::2]:  # Wildcard Way is the first and third race
            assert race["wildcards"] == ["Costume Change"]
            for row in race["results"]:
                picked = match.players[row["player"]].used[race["race"] - 1]
                if row["card"] not in (picked, "re_runner"):
                    swapped += 1
                    assert row["card"] not in held, "the drawn racer is one nobody was dealt"
        # The person is asked with the card's own title, and is offered the racer they drew or to pass.
        assert asked and all(question["wildcard"]["title"] == "Costume Change" for question in asked)
        assert all([option["id"] for option in question["options"]] == ["0", "pass"] for question in asked)
        for player in match.players:
            rows = [row for race in match.history for row in race["results"] if row["player"] == player.id]
            assert sum(row["points"] for row in rows) == player.score
    assert swapped, "nobody ever took the racer they drew"


def _race_frames(human: str, cpus: list[str], seeds: range):
    """The frames of one race for every seed, the person always taking the first option."""
    for seed in seeds:
        match = LocalMatch("Tester", len(cpus), seed)
        for player, card in zip(match.players, [human, *cpus], strict=True):
            player.hand = [card, *[other for other in player.hand if other != card][:HAND_SIZE - 1]]
            if not player.human:
                player.used = [other for other in player.hand if other != card]
        match._checkpoint = None
        match._advance()
        match.act("select", human)
        while match.status == "racing" and match.pending["type"] != "continue":
            match.act(match.pending["type"], match.pending["options"][0]["id"] if match.pending["type"] == "decision" else None)
        assert match.error is None
        yield match


def test_points_held_during_a_race_add_up_to_its_result() -> None:
    # The list beside the board counts points from the frames, so it never runs ahead of the race on screen.
    for match in _race_frames("streaker", ["lovable_loser", "sisyphus", "hotel"], range(6)):
        last = {racer["idx"]: racer["points"] for racer in match.frames[-1]["racers"]}
        assert all(last[result["idx"]] == result["points"] for result in match.history[0]["results"])


def test_sled_is_not_told_it_skips_a_move_it_makes() -> None:
    told = [frame["text"] for match in _race_frames("penguin", ["banana", "kingtripper", "baba_yaga"], range(6))
            for frame in match.frames if frame["kind"] == "recover"]
    assert "Sled gets back up." in told
    assert "Sled gets back up and skips the move." not in told
    assert any(text.endswith("gets back up and skips the move.") for text in told)


def test_the_die_sprinkler_rolls_after_its_turn_says_what_it_does() -> None:
    for match in _race_frames("the_hose", ["legs", "gunk", "magician"], range(3)):
        frames = match.frames
        ends = [frame["dice"][0]["value"] for frame in frames if frame["kind"] == "dice" and "sprays" in frame["text"]]
        assert ends
        assert all(f"rolls {value} and sprays {value} space" in frame["text"] for value, frame in
                   zip(ends, [frame for frame in frames if "sprays" in frame["text"]], strict=True))
