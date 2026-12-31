"""Runs races and whole matches while checking that the rules hold after every turn.

The checks are the rules themselves, not only "it did not crash": nobody shares a space
that cannot be shared, a power stops working when its racer leaves the race, a tripped racer
does not roll, places and points add up, and so on. Racers are named by their card ids.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Any

from derby.cast import CAST
from derby.match import STATS
from magsim.core.mixins import ExternalAbilityMixin
from magsim.core.registry import RACER_ABILITIES
from magsim.core.state import GameRules, GameState, LogContext, RacerState
from magsim.engine import ENGINE_ID_COUNTER
from magsim.engine.board import BOARD_DEFINITIONS
from magsim.engine.game_engine import GameEngine

TRACKS = ("Standard", "WildWilds", "TwistyTwirl", "WhirlyWorld")
ROUND_LIMIT = 40
# The steed outlives its first rider on purpose: it stays with whoever took it.
OUTLIVES_OWNER = {"HogKnightHog"}


class RuleBroken(AssertionError):
    pass


@dataclass
class RaceReport:
    cards: tuple[str, ...]
    track: str
    seed: int
    turns: int = 0
    called: bool = False
    loops: str | None = None
    wildcards: tuple[str, ...] = ()
    places: dict[int, int] = field(default_factory=dict)
    gained: list[int] = field(default_factory=list)


def build_race(cards: tuple[str, ...], track: str, seed: int, *, points: tuple[int, ...] | None = None,
               wildcard: str | None = None, rewards: tuple[int, int] = (4, 2)) -> GameEngine:
    racers = [RacerState(idx, CAST[card]["engine"]) for idx, card in enumerate(cards)]
    board = BOARD_DEFINITIONS[track]()
    if wildcard is not None:
        board.forced_twists.append(wildcard)
    state = GameState(racers, board=board, rules=GameRules(winner_vp=rewards))
    for idx, racer in enumerate(racers):
        racer.victory_points = racer.starting_vp = points[idx] if points else 0
    # As in a real match: racers the engine keeps no record for are never drawn by a power.
    state.remove_racers([name for name in RACER_ABILITIES if name not in STATS])
    return GameEngine(state, random.Random(seed), verbose=False,
                      log_context=LogContext(engine_id=next(ENGINE_ID_COUNTER), engine_level=0, parent_engine_id=None))


def _fail(engine: GameEngine, what: str) -> None:
    state = engine.state
    lineup = ", ".join(f"{r.idx}:{r.name}@{r.position}{'T' if r.tripped else ''}" for r in state.racers)
    raise RuleBroken(f"{what} [{lineup}] turn of {state.current_racer_idx}, cards drawn {state.board.twists}")


def check_state(engine: GameEngine, blockers: set[int] | None = None, shared: set[tuple[int, int]] = frozenset()) -> None:
    """Everything that must be true whenever a turn has fully resolved."""
    state = engine.state
    board = state.board
    active = [r for r in state.racers if r.active]
    finished = [r for r in state.racers if r.finished]
    # A loop the rules allow is run a few times and then stopped, as the rulebook says. Only a hard stop is a fault.
    if engine.bug_reason == "CRITICAL_LOOP_DETECTED":
        _fail(engine, "the engine had to abandon a turn over an endless loop")
    for racer in active if state.race_active else []:
        if not 0 <= racer.position < board.length:
            _fail(engine, f"{racer.name} is still racing but stands off the track at {racer.position}")
    ranks = sorted(r.finish_position for r in finished)
    if len(finished) > 2 or ranks != list(range(1, len(finished) + 1)):
        _fail(engine, f"places handed out wrongly: {ranks}")
    if state.race_active and (len(finished) >= 2 or len(active) < 2):
        _fail(engine, "the race goes on with two finishers or with fewer than two racers left")
    for racer in state.racers:
        if racer.victory_points < 0:
            _fail(engine, f"{racer.name} has {racer.victory_points} points")
        own = [a.name for a in racer.active_abilities if not isinstance(a, ExternalAbilityMixin)]
        if not racer.active and own and state.race_active:
            _fail(engine, f"{racer.name} left the race but still has powers {sorted(own)}")
        if racer.eliminated and racer.position is not None:
            _fail(engine, f"{racer.name} is out of the race but still on space {racer.position}")
        if not state.race_active:
            continue
        for modifier in racer.modifiers:
            owner = modifier.owner_idx
            if owner is not None and owner != racer.idx and not state.racers[owner].active and modifier.name not in OUTLIVES_OWNER:
                _fail(engine, f"{modifier.name} from {state.racers[owner].name}, who left the race, still affects {racer.name}")
    if not state.race_active:
        return
    for racer in active:
        names = racer.abilities
        here = [other for other in active if other.position == racer.position and other is not racer]
        if ("HugeBabyPush" in names and "CopyLead" not in names and racer.position > 0
                and blockers is not None and racer.idx in blockers
                and not any("NullVoid" in o.abilities for o in active)  # its power may have been off when they met
                and any((o.idx, racer.idx) not in shared for o in here if not {"HugeBabyPush", "NullVoid"} & o.abilities)):
            _fail(engine, f"{here[0].name} shares a space with {racer.name}, which nobody may")
        if "NullVoid" in names and "CopyLead" not in names:
            for other in active:
                if other.position > racer.position and [a for a in other.active_abilities if not isinstance(a, ExternalAbilityMixin)]:
                    _fail(engine, f"{other.name} is ahead of {racer.name} but still has powers {sorted(other.abilities)}")
        if "GunkSlime" in names:
            for other in active:
                if other is not racer and not any(m.name == "GunkSlimeModifier" and m.owner_idx == racer.idx for m in other.modifiers):
                    _fail(engine, f"{other.name} is not slowed by {racer.name}")
        for modifier in racer.modifiers:
            owner = None if modifier.owner_idx is None else state.racers[modifier.owner_idx]
            if modifier.name == "CoachBoost" and (owner is None or owner.position != racer.position
                                                  or "CoachAura" not in owner.abilities):
                _fail(engine, f"{racer.name} keeps the shared-space bonus away from its owner")
            if modifier.name == "GunkSlimeModifier" and (owner is None or "GunkSlime" not in owner.abilities):
                _fail(engine, f"{racer.name} is slowed by a racer that no longer has that power")
        if "CoachAura" in names:
            for other in [racer, *here]:
                if not any(m.name == "CoachBoost" and m.owner_idx == racer.idx for m in other.modifiers):
                    _fail(engine, f"{other.name} shares a space with {racer.name} but gets no bonus")


def run_race(cards: tuple[str, ...], track: str, seed: int, *, points: tuple[int, ...] | None = None,
             wildcard: str | None = None, round_limit: int = ROUND_LIMIT) -> RaceReport:
    """One race with every rule checked after every turn. Raises RuleBroken on the first broken rule."""
    engine = build_race(cards, track, seed, points=points, wildcard=wildcard)
    state = engine.state
    report = RaceReport(cards, track, seed)
    rolled: list[int] = []
    moved: list[int] = []

    def watch(_engine: GameEngine, event: Any) -> None:
        kind = type(event).__name__
        if kind == "RollResultEvent":
            rolled.append(event.target_racer_idx)
        elif kind == "PostMoveEvent" and getattr(event, "source", None) == "System":
            moved.append(event.target_racer_idx)

    engine.on_event_processed = watch
    check_state(engine)
    count = len(state.racers)
    blockers: set[int] | None = None
    shared: set[tuple[int, int]] = set()
    while state.race_active:
        if report.turns >= round_limit * count:
            report.called = True
            break
        report.turns += 1
        current = state.racers[state.current_racer_idx]
        if not current.active:
            _fail(engine, f"{current.name} is given a turn after leaving the race")
        skips = current.tripped and not engine.rolls_while_tripped(current.idx)
        rolled.clear()
        moved.clear()
        engine.run_turn()
        if skips and (current.idx in rolled or current.idx in moved):
            _fail(engine, f"{current.name} was tripped but rolled or made a main move anyway")
        if len(moved) > 1 and len(set(moved)) == 1 and moved.count(moved[0]) > 1:
            _fail(engine, f"{state.racers[moved[0]].name} made more than one main move in a turn")
        second_race = state.race_number
        engine.advance_turn()
        if state.race_number != second_race:
            blockers = None  # the two finalists of an encore start together on the second corner
        check_state(engine, blockers, shared)
        # A racer that only now cannot be shared with does not push away whoever already stands there.
        blockers = {r.idx for r in state.racers if r.active and "HugeBabyPush" in r.abilities}
        shared = {(a.idx, b.idx) for a in state.racers for b in state.racers
                  if a.active and b.active and a is not b and a.position == b.position}
    report.loops = engine.bug_reason
    report.wildcards = tuple(state.board.twists)
    report.places = {r.idx: r.finish_position for r in state.racers if r.finished}
    report.gained = [r.victory_points - r.starting_vp for r in state.racers]
    return report


# --- whole matches ----------------------------------------------------------------------------

def play_match(seed: int, *, opponents: int, racers: str, tracks: str, draft: bool = False,
               hands: dict[int, list[str]] | None = None) -> Any:
    """A whole match as the browser plays it, the person answering at random, with every rule checked.

    Raises RuleBroken on the first broken rule and returns the finished match otherwise.
    """
    from derby.local import LocalMatch  # noqa: PLC0415
    from derby.match import REWARDS  # noqa: PLC0415

    choose = random.Random(seed * 7919 + 1)
    original = GameEngine.advance_turn

    def checked(engine: GameEngine) -> None:
        original(engine)
        if engine.log_context.engine_level == 0:
            check_state(engine)

    GameEngine.advance_turn = checked  # type: ignore[method-assign]
    try:
        match = LocalMatch("Tester", opponents, seed, draft=draft, racers=racers, tracks=tracks)
        if hands:
            for player, hand in hands.items():
                match.players[player].hand = list(hand)
            match._checkpoint = None  # noqa: SLF001 - the hands changed, so the first race starts over
            match._advance()  # noqa: SLF001
        for _ in range(20000):
            match.tick()
            view = match.view()
            if view["status"] == "error":
                raise RuleBroken(f"the match stopped: {view['error']}")
            if view["status"] == "finished":
                break
            pending = view["pending"]
            if pending is None:
                continue
            kind = pending["type"]
            if kind == "select":
                value: Any = choose.choice([card for card in view["hand"] if card not in view["players"][0]["used"]])
            elif kind == "draft":
                value = choose.choice(view["draft"]["pool"])
            elif kind == "decision":
                value = choose.choice(pending["options"])["id"]
            else:
                value = None
            match.act(kind, value)
        else:
            raise RuleBroken("the match never finished")
    finally:
        GameEngine.advance_turn = original  # type: ignore[method-assign]

    if len(match.history) != len(REWARDS):
        raise RuleBroken(f"{len(match.history)} races were played instead of {len(REWARDS)}")
    totals = {player.id: 0 for player in match.players}
    for race, rewards in zip(match.history, REWARDS, strict=True):
        rows = race["results"]
        places = sorted(row["place"] for row in rows if row["place"])
        if places not in ([], [1], [1, 2]):
            raise RuleBroken(f"race {race['race']}: places {places}")
        if sum(row["placing"] for row in rows) > sum(rewards):
            raise RuleBroken(f"race {race['race']}: more placing points paid than the race is worth")
        for row in rows:
            if row["points"] != row["placing"] + row["bonus"]:
                raise RuleBroken(f"race {race['race']}: a result row does not add up: {row}")
            if row["place"] and row["out"]:
                raise RuleBroken(f"race {race['race']}: a racer both placed and was knocked out: {row}")
            totals[row["player"]] += row["points"]
    for player in match.players:
        if player.score != totals[player.id] or player.score < 0:
            raise RuleBroken(f"{player.name} has {player.score} points but the races add up to {totals[player.id]}")
        if len(set(player.used)) != len(REWARDS):
            raise RuleBroken(f"{player.name} raced {player.used}")
    return match
