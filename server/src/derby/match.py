"""A match: one person against CPU players over four races.

The rules engine runs on its own thread. When the person has to act (pick a
racer, roll, answer a power's question) the thread parks on `_ask` until the
web client posts an answer. Everything the engine does is recorded as a list
of frames the client replays in order.
"""
from __future__ import annotations

import random
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from magsim.core.agent import Agent
from magsim.core.registry import RACER_ABILITIES
from magsim.core.state import GameRules, GameState, LogContext, RacerState
from magsim.engine import ENGINE_ID_COUNTER
from magsim.engine.board import BOARD_DEFINITIONS, MoveDeltaTile, TripTile, VictoryPointTile
from magsim.engine.game_engine import GameEngine

from derby.cast import CAST, ENGINE_NAMES, card_id, display_name

RACES = (
    {"track": "Standard", "title": "Sunny Sprint", "rewards": (3, 1)},
    {"track": "Standard", "title": "Sunny Sprint", "rewards": (4, 2)},
    {"track": "WildWilds", "title": "Tangle Trail", "rewards": (4, 2)},
    {"track": "WildWilds", "title": "Tangle Trail", "rewards": (5, 3)},
)
HAND_SIZE = 5
CPU_NAMES = ("Dot", "Fizz", "Moxie", "Pip", "Juno")
# Powers whose question must be answered with one of the options.
MUST_CHOOSE = frozenset({"EggCopy", "TwinCopy", "CopyLead"})


class MatchClosed(Exception):
    """Raised inside the engine thread when the match is abandoned."""


@dataclass
class Player:
    id: int
    name: str
    human: bool
    hand: list[str] = field(default_factory=list)
    used: list[str] = field(default_factory=list)
    score: int = 0


class HumanAgent(Agent):
    """Routes a power's question to the person instead of the CPU logic."""

    def __init__(self, match: Match) -> None:
        self.match = match

    def _simulated(self, engine: GameEngine) -> bool:
        # CPU players think ahead by running copies of the game; never ask the person during those.
        return engine.log_context.engine_level > 0

    def make_boolean_decision(self, engine, ctx):  # noqa: ANN001, ANN201
        if self._simulated(engine):
            return ctx.source.get_auto_boolean_decision(engine, ctx)
        answer = self.match.ask_decision(ctx, [{"id": "yes", "label": "Yes"}, {"id": "no", "label": "No"}])
        return answer == "yes"

    def make_selection_decision(self, engine, ctx):  # noqa: ANN001, ANN201
        if self._simulated(engine):
            return ctx.source.get_auto_selection_decision(engine, ctx)
        options = list(ctx.options)
        if not options:
            return None
        choices = [{"id": str(index), **self.match.describe_option(option)} for index, option in enumerate(options)]
        if ctx.source.name not in MUST_CHOOSE:
            choices.append({"id": "pass", "label": "Pass"})
        answer = self.match.ask_decision(ctx, choices)
        return None if answer == "pass" else options[int(answer)]


class Match:
    def __init__(self, human_name: str, opponents: int, seed: int | None = None) -> None:
        self.id = uuid.uuid4().hex[:12]
        self.rng = random.Random(seed)
        self.players = [Player(0, human_name or "Player", human=True)]
        self.players += [Player(i + 1, CPU_NAMES[i], human=False) for i in range(max(1, min(5, opponents)))]
        self.lock = threading.Condition()
        self.frames: list[dict[str, Any]] = []
        self.status = "dealing"
        self.race_index = 0
        self.pending: dict[str, Any] | None = None
        self._answer: Any = None
        self.closed = False
        self.touched = time.monotonic()
        self.lineup: list[dict[str, Any]] = []
        self.engine: GameEngine | None = None
        self._last_snapshot: list[dict[str, Any]] | None = None
        self.error: str | None = None
        self._deal()
        self.thread = threading.Thread(target=self._run_guarded, name=f"match-{self.id}", daemon=True)

    def start(self) -> None:
        self.thread.start()

    # --- person-facing waits -------------------------------------------------
    def _ask(self, pending: dict[str, Any]) -> Any:
        with self.lock:
            self.pending = pending
            self._answer = None
            self.lock.notify_all()
            while self._answer is None:
                if self.closed:
                    raise MatchClosed
                self.lock.wait(timeout=1.0)
            answer, self._answer, self.pending = self._answer, None, None
            return answer

    def act(self, kind: str, value: Any) -> None:
        with self.lock:
            self.touched = time.monotonic()
            pending = self.pending
            if pending is None or pending["type"] != kind:
                raise ValueError("That action is not expected right now.")
            if kind == "select":
                me = self.players[0]
                if value not in me.hand or value in me.used:
                    raise ValueError("Pick a racer from your hand that has not raced yet.")
            if kind == "decision" and value not in {option["id"] for option in pending["options"]}:
                raise ValueError("Pick one of the offered options.")
            self._answer = value if value is not None else True
            self.lock.notify_all()

    def close(self) -> None:
        with self.lock:
            self.closed = True
            self.lock.notify_all()

    def describe_option(self, option: Any) -> dict[str, Any]:
        if isinstance(option, int):
            return {"label": str(option)}
        idx = getattr(option, "idx", None)
        name = getattr(option, "name", None) or getattr(option, "racer_name", None)
        if name:
            described: dict[str, Any] = {"label": display_name(name), "card": card_id(name)}
            if idx is not None:
                described["racer"] = idx
            return described
        return {"label": str(option)}

    def ask_decision(self, ctx: Any, options: list[dict[str, Any]]) -> str:
        return self._ask({
            "type": "decision",
            "power": ctx.source.name,
            "racer": ctx.source_racer_idx,
            "options": options,
        })

    # --- match flow ------------------------------------------------------------
    def _deal(self) -> None:
        deck = sorted(CAST)
        self.rng.shuffle(deck)
        for player in self.players:
            player.hand = sorted(deck.pop() for _ in range(HAND_SIZE))

    def _run_guarded(self) -> None:
        try:
            self._run()
        except MatchClosed:
            pass
        except Exception as error:  # noqa: BLE001 - surface the failure to the client instead of hanging
            with self.lock:
                self.error = f"{type(error).__name__}: {error}"
                self.status = "error"
                self.lock.notify_all()

    def _run(self) -> None:
        for race_index in range(len(RACES)):
            self.race_index = race_index
            self._run_race(race_index)
        with self.lock:
            self.status = "finished"
            self.lock.notify_all()

    def _run_race(self, race_index: int) -> None:
        race = RACES[race_index]
        with self.lock:
            self.status = "select"
        picked = self._ask({"type": "select"})
        picks: dict[int, str] = {0: picked}
        for player in self.players[1:]:
            picks[player.id] = self.rng.choice([card for card in player.hand if card not in player.used])
        for player in self.players:
            player.used.append(picks[player.id])

        # The first seat rotates each race.
        order = [self.players[(race_index + offset) % len(self.players)] for offset in range(len(self.players))]
        racers = [RacerState(idx, CAST[picks[player.id]]["engine"]) for idx, player in enumerate(order)]
        board = BOARD_DEFINITIONS[race["track"]]()
        state = GameState(racers, board=board, rules=GameRules(winner_vp=race["rewards"]))
        # Keep powers that draw extra racers inside this game's cast.
        state.remove_racers([name for name in RACER_ABILITIES if name not in ENGINE_NAMES])

        human = HumanAgent(self)
        human_idx = next(idx for idx, player in enumerate(order) if player.human)
        with self.lock:
            self.lineup = [{"idx": idx, "player": player.id, "card": picks[player.id]} for idx, player in enumerate(order)]
            self.frames = []
            self._last_snapshot = None
            self.status = "racing"
        self.engine = None
        engine = GameEngine(
            state,
            self.rng,
            log_context=LogContext(engine_id=next(ENGINE_ID_COUNTER), engine_level=0, parent_engine_id=None),
            agents={human_idx: human},
            verbose=False,
        )
        self.engine = engine
        engine.on_event_processed = self._on_event
        self._frame("start", text=f"Race {race_index + 1} begins on {race['title']}.", force=True)

        while state.race_active:
            current = state.racers[state.current_racer_idx]
            if state.current_racer_idx == human_idx and current.active:
                self._ask({"type": "roll", "racer": human_idx, "tripped": current.tripped})
            engine.run_turn()
            engine.advance_turn()

        results = []
        for idx, player in enumerate(order):
            racer = state.racers[idx]
            player.score += racer.victory_points
            results.append({"player": player.id, "card": picks[player.id], "points": racer.victory_points,
                            "place": racer.finish_position})
        self._frame("race_over", text="The race is over.", force=True, results=results)
        with self.lock:
            self.status = "race_over"
        self._ask({"type": "continue"})

    # --- recording what the engine does -------------------------------------
    def _snapshot(self) -> list[dict[str, Any]]:
        assert self.engine is not None
        length = self.engine.state.board.length
        return [{
            "idx": racer.idx,
            "pos": None if racer.position is None else max(0, min(racer.position, length)),
            "tripped": racer.tripped,
            "place": racer.finish_position,
            "out": racer.eliminated,
            "points": racer.victory_points,
            "card": card_id(racer.name),
        } for racer in self.engine.state.racers]

    def _frame(self, kind: str, *, text: str = "", force: bool = False, **extra: Any) -> None:
        snapshot = self._snapshot()
        if not force and snapshot == self._last_snapshot:
            return
        self._last_snapshot = snapshot
        with self.lock:
            self.frames.append({"seq": len(self.frames), "kind": kind, "text": text, "racers": snapshot,
                                "turn": self.engine.state.current_racer_idx if self.engine else 0, **extra})
            self.lock.notify_all()

    def _name(self, idx: int | None) -> str:
        if idx is None or self.engine is None:
            return "Someone"
        return display_name(self.engine.state.racers[idx].name)

    def _on_event(self, engine: GameEngine, event: Any) -> None:
        if engine is not self.engine:
            return
        kind = type(event).__name__
        target = getattr(event, "target_racer_idx", None)
        if kind == "TurnStartEvent":
            self._frame("turn", text=f"{self._name(target)}'s turn.", force=True, racer=target)
        elif kind == "RollResultEvent":
            die, final = event.dice_value, event.final_value
            text = f"{self._name(target)} rolls {die}." if die is not None else f"{self._name(target)} moves {final}."
            if die is not None and final != die:
                text += f" Moves {final}."
            self._frame("roll", text=text, force=True, racer=target, die=die, move=final)
        elif kind == "AbilityTriggeredEvent":
            owner = event.responsible_racer_idx
            power = CAST.get(card_id(engine.state.racers[owner].name), {}).get("power", "a power")
            self._frame("power", text=f"{self._name(owner)} uses {power}.", force=True, racer=owner,
                        target=event.target_racer_idx, source=str(event.source))
        elif kind in ("PostMoveEvent", "PostWarpEvent"):
            self._frame("warp" if kind == "PostWarpEvent" else "move", racer=target,
                        text=f"{self._name(target)} {'warps' if kind == 'PostWarpEvent' else 'moves'}.")
        elif kind == "PostTripEvent":
            self._frame("trip", text=f"{self._name(target)} trips!", force=True, racer=target)
        elif kind == "TripRecoveryEvent":
            self._frame("recover", text=f"{self._name(target)} gets back up and skips the move.", force=True, racer=target)
        elif kind == "MainMoveSkippedEvent":
            self._frame("skip", text=f"{self._name(target)} skips the main move.", force=True, racer=target)
        elif kind == "RacerFinishedEvent":
            place = engine.state.racers[target].finish_position
            self._frame("finish", text=f"{self._name(target)} finishes {'1st' if place == 1 else '2nd'}!", force=True,
                        racer=target, place=place)
        elif kind == "RacerEliminatedEvent":
            self._frame("out", text=f"{self._name(target)} is out of the race.", force=True, racer=target)
        else:
            self._frame("state")

    # --- what the client sees ---------------------------------------------
    def view(self, since: int = 0) -> dict[str, Any]:
        with self.lock:
            self.touched = time.monotonic()
            race = RACES[min(self.race_index, len(RACES) - 1)]
            board = BOARD_DEFINITIONS[race["track"]]()
            tiles = {}
            for tile, features in board.static_features.items():
                for feature in features:
                    if isinstance(feature, MoveDeltaTile):
                        tiles[tile] = {"kind": "move", "amount": feature.delta}
                    elif isinstance(feature, TripTile):
                        tiles[tile] = {"kind": "trip"}
                    elif isinstance(feature, VictoryPointTile):
                        tiles[tile] = {"kind": "star", "amount": feature.amount}
            me = self.players[0]
            return {
                "id": self.id,
                "status": self.status,
                "error": self.error,
                "race": {"number": self.race_index + 1, "of": len(RACES), "title": race["title"],
                         "rewards": list(race["rewards"]), "length": board.length, "tiles": tiles,
                         "secondCorner": board.second_turn},
                "players": [{"id": p.id, "name": p.name, "human": p.human, "score": p.score,
                             "used": p.used if p.human else len(p.used)} for p in self.players],
                "hand": me.hand,
                "lineup": self.lineup,
                "pending": self.pending,
                "frames": self.frames[since:],
                "frameCount": len(self.frames),
            }
