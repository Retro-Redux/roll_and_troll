"""A match: one person, or several friends, against CPU players over four races.

The rules engine runs on its own thread. When the person has to act (pick a
racer, roll, answer a power's question) the thread parks on `_ask` until the
web client posts an answer. Everything the engine does is recorded as a list
of frames the client replays in order.
"""
from __future__ import annotations

import json
import random
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from magsim.core.agent import Agent
from magsim.core.registry import RACER_ABILITIES
from magsim.core.state import GameRules, GameState, LogContext, RacerState
from magsim.engine import ENGINE_ID_COUNTER
from magsim.engine.board import BOARD_DEFINITIONS, Board, MoveDeltaTile, TripTile, VictoryPointTile, WarpTile
from magsim.engine.flow import end_race, mark_finished, rank_reward
from magsim.engine.game_engine import GameEngine

from derby.cast import CAST, ENGINE_NAMES, card_id, display_name
from derby.shuffle import lay_out, shuffle_plan

# The name of the second set of racers and tracks, as players see it.
SECOND_SET_NAME = "Second Spin"
TRACK_TITLES = {"Standard": "Sunny Sprint", "WildWilds": "Tangle Trail",
                "TwistyTwirl": "Wildcard Way", "WhirlyWorld": "Portal Parade"}
REWARDS = ((3, 1), (4, 2), (4, 2), (5, 3))
# Which tracks a match visits, by the "tracks" choice on the menu.
TRACK_PLANS = {
    "base": ("Standard", "WildWilds", "Standard", "WildWilds"),
    "second": ("TwistyTwirl", "WhirlyWorld", "TwistyTwirl", "WhirlyWorld"),
    "both": ("Standard", "WildWilds", "TwistyTwirl", "WhirlyWorld"),
}


def plan_races(tracks: str) -> tuple[dict[str, Any], ...]:
    return tuple({"track": track, "title": TRACK_TITLES[track], "rewards": rewards}
                 for track, rewards in zip(TRACK_PLANS[tracks], REWARDS, strict=True))


RACES = plan_races("base")
# Normal races take about 7 rounds, and about 1 in 50 runs past 15. Past this many, the race is called.
# The person can change the number on the menu.
STALL_ROUNDS = 15
STALL_ROUNDS_RANGE = (10, 100)
# A warning is shown when this many rounds are left.
STALL_WARNINGS = (3, 2, 1)
TIME_IMP = "Time Imp"
LAP_DOG = "re_runner"
# The surprise cards of Wildcard Way: what the rules engine calls each one, and our name and wording for it.
WILDCARDS = {
    "Roast Chicken": ("Pep Talk", "Every racer in last place moves 7."),
    "Time Imp": ("Trapdoor", "The racer who turned this card over is out of this race, but runs in the next race as an extra racer for its player."),
    "Bonkbug": ("Rubber Wall", "Stopping on either of the last two spaces before the finish bounces a racer back 5."),
    "Pinata": ("Confetti Cannon", "Every empty space after the first corner gets a 1-point star. The first racer to stop there takes it."),
    "Conveyor Belt": ("Fresh Start", "Every racer warps to space 1, and all main moves get +3 for the rest of the race."),
    "Scrying Pool": ("Speed Trap", "For the rest of the race, a main move of 6 or more knocks that racer out instead."),
    "Randomness Ceased": ("Stuck Dice", "Every racer rolls once. That number is every roll they make for the rest of the race."),
    "Curse Wands": ("Musical Chairs", "After every turn a die is rolled and that many players are skipped."),
    "Alchemy Lab": ("Loose Beast", "A beast sets off from Start and moves a die roll after every turn. Racers it passes are out of the race."),
    "Mirror World": ("Flip Side", "When this turn ends the track flips end to end: a racer on space 10 lands on space 20, and so on."),
    "Swap Meet": ("Costume Change", "Every player draws a new racer and may swap it in for the racer they are running. It carries on from the same space, without its start-of-race power."),
    "Season Finale": ("Encore", "When the race ends, the top two race each other again from the second corner. The winner takes both the 1st and 2nd place points."),
    "Fans Demand Chaos": ("Double Feature", "Two more cards are turned over, one after the other."),
}


def wildcard_art(engine_name: str) -> str:
    """File name of a surprise card's picture under web/assets/wildcards."""
    return engine_name.lower().replace(" ", "_")


def wildcard_list() -> list[dict[str, str]]:
    return [{"title": title, "rule": rule, "art": wildcard_art(name)} for name, (title, rule) in WILDCARDS.items()]


ABILITY_CARDS = {ability: card_id(engine_name) for engine_name, abilities in RACER_ABILITIES.items()
                 for ability in abilities if engine_name in ENGINE_NAMES}


def ability_card(ability: str) -> str | None:
    """The card a power comes from, also for powers a racer hands to others (those carry its name in front)."""
    if ability in ABILITY_CARDS:
        return ABILITY_CARDS[ability]
    owner = max((name for name in ENGINE_NAMES if ability.lower().startswith(name.replace("_", "").replace(" ", "").lower())),
                key=len, default=None)
    return card_id(owner) if owner else None


HAND_SIZE = 4
# The draft is run twice. Each time, two racers per player are laid out and everyone takes two.
DRAFT_ROUNDS = 2
DRAFT_PICKS = HAND_SIZE // DRAFT_ROUNDS
# Powers that take the place of the roll: their question is the start of the turn, in place of the Roll button.
TURN_QUESTIONS = frozenset({"LongLegs", "CheatahSleightOfPaw"})
STATS = {entry["racer_name"]: entry for entry in json.loads(
    (Path(__file__).resolve().parents[1] / "magsim" / "data" / "racer_stats.json").read_text())}
CPU_NAMES = ("Dot", "Fizz", "Moxie", "Pip", "Juno", "Tango", "Bix", "Olive", "Rex", "Wren")
MAX_PLAYERS = 6
MAX_LEFT_OUT = 6  # racers a host can leave out of a game with friends
# Saying no to these is told by what happens next (the roll, the move), so no line of its own.
QUIET_PASSES = frozenset({"LongLegs", "CheatahSleightOfPaw", "ShowOffGuysWatch", "MoleTunnel"})
# Powers whose question must be answered with one of the options.
# Stunt Double is not among them: its card says "may", so the person can pass.
MUST_CHOOSE = frozenset({"EggCopy", "CopyLead", "MastermindPredict", "SoulmateWarp",
                         "UnderstudyMethod", "MrDiceGuyMore"})


class MatchClosed(Exception):
    """Raised inside the engine thread when the match is abandoned."""


@dataclass
class Player:
    id: int
    name: str
    human: bool
    hand: list[str] = field(default_factory=list)
    used: list[str] = field(default_factory=list)
    lap_dog: bool = False  # holds Lap Dog after its first race, so it runs as an extra racer
    returning: list[str] = field(default_factory=list)  # racers that run once more in the next race, as extra racers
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
        if len(options) == 1 and ctx.source.name == "CopyLead" and not self.match.asks_lone_leader:
            return options[0]  # Mirror has to copy the only racer in the lead: nothing to ask (N, 2027-01-02)
        choices = [{"id": str(index), **self.match.describe_option(option)} for index, option in enumerate(options)]
        if ctx.source.name not in MUST_CHOOSE:
            choices.append({"id": "pass", "label": "Pass"})
        answer = self.match.ask_decision(ctx, choices)
        return None if answer == "pass" else options[int(answer)]


def check_left_out(cards: tuple[str, ...] | list[str], *, hosted: bool) -> tuple[str, ...]:
    """The host's list of racers to leave out of a game with friends, or an error the host can read."""
    if not cards:
        return ()
    if not hosted:
        raise ValueError("Racers can only be left out of a game with friends.")
    if not isinstance(cards, (list, tuple)) or not all(isinstance(card, str) for card in cards):
        raise ValueError("The list of racers to leave out cannot be read.")
    if len(cards) > MAX_LEFT_OUT:
        raise ValueError(f"At most {MAX_LEFT_OUT} racers can be left out.")
    if len(set(cards)) != len(cards):
        raise ValueError("A racer can only be left out once.")
    if any(card not in CAST for card in cards):
        raise ValueError("A racer on the list of racers to leave out is not in this game.")
    return tuple(cards)


class Match:
    # Matches saved before Mirror stopped being asked about a lone leader hold those answers, and go on being asked.
    asks_lone_leader = False

    def __init__(self, human_name: str, opponents: int, seed: int | None = None, *, draft: bool = False,
                 cpu_delay: float = 0.0, racers: str = "base", tracks: str = "base",
                 stall_rounds: int = STALL_ROUNDS, friends: tuple[str, ...] | list[str] = (),
                 shuffled: bool = False, left_out: tuple[str, ...] | list[str] = ()) -> None:
        self.stall_rounds = max(STALL_ROUNDS_RANGE[0], min(STALL_ROUNDS_RANGE[1], int(stall_rounds)))
        self.racer_set = racers if racers in TRACK_PLANS else "base"
        self.track_set = tracks if tracks in TRACK_PLANS else "base"
        self.races = plan_races(self.track_set)
        self.shuffled = shuffled
        if shuffled:
            # Every race gets its own shuffle. It has dice of its own, made from the match's seed, so a saved match
            # comes back with the same boards, and everything else falls as it would without the shuffle.
            places = random.Random(None if seed is None else f"boards {seed}")
            for race in self.races:
                race["plan"] = shuffle_plan(BOARD_DEFINITIONS[race["track"]](), places)
        # The racers the host leaves out are in nobody's hand, and no power that draws a racer can find them either.
        self.left_out = check_left_out(left_out, hosted=bool(friends))
        self.deck = sorted(card for card, entry in CAST.items()
                           if self.racer_set in ("both", entry["set"]) and card not in self.left_out)
        self._board_shown: dict[str, Any] = {}
        self._wildcards_shown = 0
        self._out_by: dict[int, dict[str, Any]] = {}
        self._out_shown: set[int] = set()
        self._dice: list[dict[str, int]] = []
        self._streak: list[int] = []
        self._partial: list[dict[str, Any]] = []
        self._crossed = False  # the roll on show was thrown away and nothing has been rolled since
        self._owe_roll: int | None = None  # a racer whose turn has not been started by the person yet
        self._turn_told: int | None = None  # a racer whose turn was announced ahead of its first question
        self.id = uuid.uuid4().hex[:12]
        self.rng = random.Random(seed)
        # The person who set the match up is player 0. Friends playing along take the next seats, then the CPU players.
        people = [human_name or "Player", *(str(name) or "Player" for name in friends)][:MAX_PLAYERS]
        self.players = [Player(seat, name, human=True) for seat, name in enumerate(people)]
        cpus = max(1 if len(people) == 1 else 0, min(MAX_PLAYERS - len(people), opponents))
        # No two players share a name: a computer player steps aside for a person called the same.
        taken = {name.strip().lower() for name in people}
        spare = [name for name in CPU_NAMES if name.lower() not in taken]
        self.players += [Player(len(people) + i, spare[i], human=False) for i in range(cpus)]
        self._picks: dict[int, str] = {}  # racers picked for the next race while others are still choosing
        # Several people at one table: captions say whose racer it is, and choices nobody else saw are announced.
        self.friends = len(people) > 1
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
        self.history: list[dict[str, Any]] = []
        self.cpu_delay = cpu_delay
        self.draft: dict[str, Any] | None = None
        self._returns: int | None = None  # the racer a surprise card sends on to the next race
        self._carried: dict[str, list[str]] = {}  # the powers such a racer had collected, which it keeps
        self.winners: list[str] = []  # the racer that won each race so far, for the power that copies a winner
        self.spent: set[str] = set()  # racers that left the deck in an earlier race: drawn and kept, or swapped in
        self._out_order: list[int] = []
        self._person_guessed = False
        self.first_seat = 0
        if draft:
            self._prepare_draft()
        else:
            self._deal()
        # The roll-off for who opens the first race.
        self.first_seat = self.rng.randrange(len(self.players))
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

    def _submit(self, kind: str, value: Any, player: int = 0) -> Any:
        """Checks an answer from one player. Returns what the match goes on with, or None while it still waits
        for other players (everyone picks a racer at the same time, in secret)."""
        pending = self.pending
        if pending is None or pending["type"] != kind:
            raise ValueError("That action is not expected right now.")
        if kind == "select":
            if player not in pending["waiting"]:
                raise ValueError("You have already picked a racer for this race.")
            me = self.players[player]
            if value not in me.hand or value in me.used:
                raise ValueError("Pick a racer from your hand that has not raced yet.")
            self._picks[player] = value
            pending["waiting"] = [seat for seat in pending["waiting"] if seat != player]
            if pending["waiting"]:
                return None
            picks, self._picks = self._picks, {}
            return picks
        if pending.get("player", 0) != player:
            raise ValueError("It is not your turn to answer.")
        if kind == "draft" and (self.draft is None or value not in self.draft["pool"]):
            raise ValueError("Pick a racer that is still in the pool.")
        if kind == "decision" and value not in {option["id"] for option in pending["options"]}:
            raise ValueError("Pick one of the offered options.")
        return value if value is not None else True

    def act(self, kind: str, value: Any, player: int = 0) -> None:
        with self.lock:
            self.touched = time.monotonic()
            if self._answer is not None:  # an answer is already in and the match has not taken it yet
                raise ValueError("That action is not expected right now.")
            answer = self._submit(kind, value, player)
            if answer is not None:
                self._answer = answer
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

    def _decision_note(self, ctx: Any) -> str:
        """The facts the person needs to answer: mostly the roll the question is about."""
        source, engine = ctx.source, self.engine
        if source.name == "ShowOffGuysWatch":
            return (f"Last roll {source.last}, total so far {source.total}. Roll again? "
                    "The same number or lower means no move at all.")
        if source.name == "MrDiceGuyMore":
            return "Pick one of the numbers that came up more than once. That is how far you move."
        if source.name == "SwapMeetTwist":
            drawn = display_name(ctx.options[0].racer_name)
            return (f"You drew {drawn}. Swap it in for {self._plain(ctx.source_racer_idx)} on the same space, "
                    "or pass to keep racing as you are.")
        if source.name == "SwitcharooSwap":
            return "Trade racers with the player of a racer within 1 space, or pass to keep this one."
        if source.name == "CheatahSleightOfPaw":
            return "Set your die in secret, or pass to roll normally."
        event = ctx.event
        if engine is None or type(event).__name__ not in ("RollModificationWindowEvent", "RollResultEvent"):
            return ""
        roller = getattr(event, "target_racer_idx", None)
        dice = engine.state.roll_state.dice_values
        if roller is None or not dice:
            return ""
        who = "You" if roller == ctx.source_racer_idx else self._name(roller)
        return f"{who} rolled {', '.join(str(die) for die in dice)}."

    def _decision_dice(self, ctx: Any, thrown: list[dict[str, int]]) -> list[dict[str, int]]:
        """The dice a question is about, as values: the throw just made, or the main roll being reacted to."""
        if thrown:
            # A single die keeps to itself; a throw of several also shows the dice that were rolled again.
            live = [die for die in thrown if not die.get("void")]
            return thrown if len(live) > 1 else live
        event, engine = ctx.event, self.engine
        if engine is None or type(event).__name__ not in ("RollModificationWindowEvent", "RollResultEvent"):
            return []
        roller = getattr(event, "target_racer_idx", None)
        if roller is None:
            return []
        return [{"racer": roller, "value": die} for die in engine.state.roll_state.dice_values]

    def ask_decision(self, ctx: Any, options: list[dict[str, Any]]) -> str:
        # Show the dice before the question about them.
        thrown = self._flush_dice()
        self._show_wildcards()  # a card that asks a question is turned over first
        opens = ctx.source.name in TURN_QUESTIONS and self._owe_roll == ctx.source_racer_idx
        if opens:
            # The turn is announced before its first question, not after the answer.
            self._owe_roll = None
            self._turn_told = ctx.source_racer_idx
            self._frame("turn", text=self._turn_text(ctx.source_racer_idx), force=True, racer=ctx.source_racer_idx)
        # Who else the question is about (the racer that rolled or moved), and the roll everyone has already seen.
        about = getattr(ctx.event, "target_racer_idx", None)
        public = type(ctx.event).__name__ in ("RollModificationWindowEvent", "RollResultEvent") and self.engine is not None
        answer = self._ask({
            "opens_turn": opens,
            "type": "decision",
            "about": about if about != ctx.source_racer_idx else None,
            "rolled": list(self.engine.state.roll_state.dice_values) if public else [],
            "player": self.engine.teams[ctx.source_racer_idx] if self.engine else 0,
            "power": ctx.source.name,
            "racer": ctx.source_racer_idx,
            "card": ability_card(ctx.source.name),
            # A question from a surprise card is explained with that card, not with the racer's power.
            "wildcard": ({"title": WILDCARDS["Swap Meet"][0], "rule": WILDCARDS["Swap Meet"][1], "art": wildcard_art("Swap Meet")}
                         if ctx.source.name == "SwapMeetTwist" else None),
            "note": self._decision_note(ctx),
            "dice": self._decision_dice(ctx, thrown),
            "options": options,
        })
        if self.friends and answer in ("pass", "no") and ctx.source.name not in QUIET_PASSES:
            # Nobody else saw the question, so they are told it was turned down.
            who = self._owner(ctx.source_racer_idx).name
            title = (WILDCARDS["Swap Meet"][0] if ctx.source.name == "SwapMeetTwist"
                     else CAST.get(ability_card(ctx.source.name) or "", {}).get("power", "a power"))
            told = {"text": f"{who} passes on {title}.", "racer": ctx.source_racer_idx}
            if self.engine is None:
                # Asked while the race is still being set up: there is no board to show yet, so it is told right after.
                self._late_passes.append(told)
            else:
                self._frame("pass", force=True, **told)
        return answer

    # --- match flow ------------------------------------------------------------
    def _deal(self) -> None:
        deck = list(self.deck)
        self.rng.shuffle(deck)
        for player in self.players:
            player.hand = sorted(deck.pop() for _ in range(HAND_SIZE))

    def _prepare_draft(self) -> None:
        deck = list(self.deck)
        self.rng.shuffle(deck)
        seats = [player.id for player in self.players]
        self.rng.shuffle(seats)
        # Each line is a snake: once around the table, then back the other way. The next line starts one seat along.
        count, order, lines = len(seats), [], []
        for line in range(DRAFT_ROUNDS):
            around = seats[line % count:] + seats[:line % count]
            order += [seat for lap in range(DRAFT_PICKS) for seat in (around if lap % 2 == 0 else around[::-1])]
            lines.append(sorted(deck[line * count * DRAFT_PICKS:(line + 1) * count * DRAFT_PICKS]))
        self.draft = {"pool": lines[0], "lines": lines[1:], "line": 1, "order": order, "turn": 0}
        self.status = "draft"

    def _cpu_draft_pick(self, pool: list[str]) -> str:
        # Look at a few cards and take the one with the best track record, so CPU teams are decent but varied.
        seen = self.rng.sample(pool, k=min(3, len(pool)))
        return max(seen, key=lambda card: STATS.get(CAST[card]["engine"], {}).get("avg_vp", 0))

    def _run_draft(self) -> None:
        assert self.draft is not None
        draft = self.draft
        while draft["turn"] < len(draft["order"]):
            player = self.players[draft["order"][draft["turn"]]]
            if player.human:
                card = self._ask({"type": "draft", "player": player.id})
            else:
                if self.cpu_delay:
                    time.sleep(self.cpu_delay)
                if self.closed:
                    raise MatchClosed
                card = self._cpu_draft_pick(draft["pool"])
            self._draft_take(player, card)

    def _draft_take(self, player: Player, card: str) -> None:
        assert self.draft is not None
        draft = self.draft
        with self.lock:
            draft["pool"].remove(card)
            player.hand.append(card)
            draft["last"] = {"player": player.id, "card": card}
            draft["turn"] += 1
            if not draft["pool"] and draft["lines"]:
                # The first line is gone: lay out the next one.
                draft["pool"] = draft["lines"].pop(0)
                draft["line"] += 1
            if draft["turn"] >= len(draft["order"]):
                for each in self.players:
                    each.hand.sort()
            self.lock.notify_all()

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
        if self.draft is not None:
            self._run_draft()
        for race_index in range(len(self.races)):
            self.race_index = race_index
            self._play_race(race_index)
            self._ask({"type": "continue", "player": 0})
        with self.lock:
            self.status = "finished"
            self.lock.notify_all()

    @staticmethod
    def _board(race: dict[str, Any]) -> Board:
        """A fresh board for this race, with its special spaces where this match has them."""
        board = BOARD_DEFINITIONS[race["track"]]()
        return lay_out(board, race["plan"]) if "plan" in race else board

    def _play_race(self, race_index: int) -> None:
        race = self.races[race_index]
        with self.lock:
            self.status = "select"
        self._picks = {}
        picks: dict[int, str] = dict(self._ask({"type": "select", "waiting": [p.id for p in self.players if p.human]}))
        for player in self.players:
            if not player.human:
                picks[player.id] = self.rng.choice([card for card in player.hand if card not in player.used])
        for player in self.players:
            player.used.append(picks[player.id])

        order = [self.players[(self.first_seat + offset) % len(self.players)] for offset in range(len(self.players))]
        # One seat per racer. A player who holds Lap Dog after its first race runs it as a second racer,
        # straight after the racer they picked. A racer sent on from the last race runs once more the same way.
        seats: list[tuple[Player, str]] = []
        for player in order:
            seats.append((player, picks[player.id]))
            if player.lap_dog and picks[player.id] != LAP_DOG:
                seats.append((player, LAP_DOG))
            for card in player.returning:
                if card not in [seated for _, seated in seats]:
                    seats.append((player, card))
            player.returning = []
        cards = [card for _, card in seats]
        control = [player for player, _ in seats]
        racers = [RacerState(idx, CAST[card]["engine"]) for idx, card in enumerate(cards)]
        board = self._board(race)
        state = GameState(racers, board=board, rules=GameRules(winner_vp=race["rewards"]))
        # A racer brings its player's points into the race: some powers count them or take them.
        for idx, player in enumerate(control):
            racers[idx].victory_points = racers[idx].starting_vp = player.score
        # Keep powers that draw extra racers inside the set of racers this match is played with.
        in_play = {CAST[card]["engine"] for card in self.deck}
        # A racer the engine has no record for cannot be drawn either (Swap Meet's power is ours, not the engine's).
        state.remove_racers([name for name in RACER_ABILITIES if name not in in_play or name not in STATS])
        # Powers that draw a racer draw from the deck: the cards nobody was dealt and nobody has taken since.
        dealt = {CAST[card]["engine"] for player in self.players for card in player.hand}
        state.remove_racers(sorted(dealt | self.spent))
        # The power that copies an earlier winner picks from the racers that really won.
        state.earlier_winners = list(self.winners)
        out_of_deck = set(state._removed_racers)  # noqa: SLF001

        human = HumanAgent(self)
        with self.lock:
            # Who controls whom when the race starts. A trade arrives later as a frame with the new lineup,
            # so the screen changes hands at the moment the trade is shown.
            self.lineup = [{"idx": idx, "player": player.id, "card": cards[idx]} for idx, player in enumerate(control)]
            self.frames = []
            self._last_snapshot = None
            self._board_shown = {}
            self._wildcards_shown = 0
            self._out_by = {}
            self._beast_caught: set[int] = set()
            self._control = control  # the same list, so a trade of racers shows here too
            self._trips: dict[str, int] = {}
            self._out_shown = set()
            self._returns = None
            self._sent_with: list[str] = []
            self._out_order = []
            self._dice = []
            self._streak = []
            self._partial = []
            self._crossed = False
            self._owe_roll = self._turn_told = None
            self.status = "racing"
        self.engine = None
        self._late_passes: list[dict[str, Any]] = []
        engine = GameEngine(
            state,
            self.rng,
            log_context=LogContext(engine_id=next(ENGINE_ID_COUNTER), engine_level=0, parent_engine_id=None),
            agents={idx: human for idx, player in enumerate(control) if player.human},
            verbose=False,
        )
        self.engine = engine
        for told in self._late_passes:
            self._frame("pass", force=True, **told)
        self._late_passes = []
        engine.on_event_processed = self._on_event
        engine.on_die_rolled = self._on_die
        engine.on_die_rejected = self._on_reject
        engine.on_roll_discarded = self._on_discard
        engine.on_secret_die = self._on_secret
        engine.on_guess = lambda owner: self._guess(owner, control)
        engine.on_sent_on = self._on_sent_on
        engine.teams = {idx: player.id for idx, player in enumerate(control)}

        def trade(mine: int, theirs: int) -> None:
            """Swap Meet's power: two players trade the racers they control."""
            control[mine], control[theirs] = control[theirs], control[mine]
            engine.agents[mine], engine.agents[theirs] = engine.agents[theirs], engine.agents[mine]
            engine.teams = {idx: player.id for idx, player in enumerate(control)}
            self._frame("trade", force=True, racer=mine, target=theirs,
                        lineup=[{"idx": idx, "player": player.id, "card": cards[idx]} for idx, player in enumerate(control)],
                        text=f"{control[mine].name} and {control[theirs].name} trade racers: {control[mine].name} now runs "
                             f"{self._plain(mine)}, and {control[theirs].name} runs {self._plain(theirs)}.")

        engine.on_control_swap = trade
        # Costume Change deals from the racers nobody holds, so no card turns up twice in a match.
        engine.undrawable = dealt | self.spent
        # A racer a surprise card sent on from the last race keeps the powers it had collected there.
        for idx, card in enumerate(cards):
            for name in self._carried.get(card, []):
                collector = next((a for a in racers[idx].active_abilities if hasattr(a, "copied_racers")), None)
                if collector is not None and racers[idx].active:
                    collector.copied_racers.append(name)
                    for ability in engine.instantiate_racer_abilities(name):
                        engine.grant_ability(idx, ability, persistent=True)

        def recast(idx: int, old: str, new: str) -> None:
            """Costume Change: a player swapped the racer on the track for the one they drew."""
            self._show_wildcards()  # the card is turned over before anyone acts on it
            cards[idx] = card_id(new)
            self._frame("recast", force=True, racer=idx,
                        lineup=[{"idx": seat, "player": player.id, "card": cards[seat]} for seat, player in enumerate(control)],
                        text=f"{control[idx].name} swaps {display_name(old)} for {display_name(new)}.")

        engine.on_racer_swapped = recast
        engine.on_piece_moved = self._on_beast
        self._frame("start", text=f"Race {race_index + 1} begins on {race['title']}.", force=True)

        turns, called = 0, False
        while state.race_active:
            if turns >= self.stall_rounds * len(racers):
                called = True
                self._call_race(engine)
                break
            left = self.stall_rounds - turns // len(racers)
            if turns and turns % len(racers) == 0 and left in STALL_WARNINGS:
                self._frame("countdown", force=True, left=left,
                            text=("Last round! If nobody finishes, the race is called." if left == 1 else
                                  f"{left} rounds left before this race is called."))
            turns += 1
            current = state.racers[state.current_racer_idx]
            self._owe_roll = None
            if control[state.current_racer_idx].human and current.active:
                if not current.tripped and TURN_QUESTIONS & set(current.abilities):
                    # The power's own question starts this turn. Roll is only asked if that question never comes.
                    self._owe_roll = state.current_racer_idx
                else:
                    self._ask({"type": "roll", "player": control[state.current_racer_idx].id,
                               "racer": state.current_racer_idx, "tripped": current.tripped})
            engine.run_turn()
            engine.advance_turn()
            self._flush_dice()

        self._out_shown = {racer.idx for racer in state.racers}
        results = []
        for idx, player in enumerate(control):
            racer = state.racers[idx]
            place = racer.finish_position
            # What the place really paid: in an encore the winner takes both awards and the loser none.
            placing = rank_reward(state, place) if place in (1, 2) else 0
            # Points travel with the player through a trade, so each racer ends holding its player's tally.
            # Two racers of one player draw on the same points, so together they cannot spend more than there are.
            points = max(racer.victory_points - racer.starting_vp, -player.score)
            player.score += points
            if cards[idx] == LAP_DOG:
                # Lap Dog runs again for whoever holds its card when its race ends.
                for other in self.players:
                    other.lap_dog = other is player
            if idx == self._returns and race_index + 1 < len(self.races) and cards[idx] != LAP_DOG:
                player.returning.append(cards[idx])
                if self._sent_with:
                    self._carried[cards[idx]] = list(self._sent_with)
            if place == 1:
                self.winners.append(racer.name)
            self.spent.add(racer.name)
            # How the racer ended the race, kept with the result so the results screen
            # still knows who was knocked out and where everyone stood after a reload.
            last = None if racer.position is None else max(0, min(racer.position, state.board.length))
            results.append({"player": player.id, "card": cards[idx], "points": points,
                            "place": place, "placing": placing, "bonus": points - placing,
                            "idx": idx, "out": bool(racer.eliminated or racer.sidelined), "pos": last,
                            "outBy": self._out_by.get(idx),
                            # Two fates the trophies tell apart from other knock-outs.
                            "fate": "beast" if idx in self._beast_caught else "trapdoor" if idx == self._returns else None,
                            "returns": cards[idx] in player.returning})
        # Cards that left the deck during this race stay out of it: drawn and kept, copied, or swapped in.
        self.spent |= set(state._removed_racers) - out_of_deck  # noqa: SLF001
        self.first_seat = self._trailing_player(state, control).id
        self.history.append({"race": race_index + 1, "title": race["title"], "results": results,
                             "wildcards": [WILDCARDS.get(name, (name, ""))[0] for name in state.board.twists],
                             "called": called, "trips": dict(self._trips)})
        self._frame("race_over", text="The race is over.", force=True, results=results)
        with self.lock:
            self.status = "race_over"

    def _trailing_player(self, state: GameState, control: list[Player]) -> Player:
        """Who opens the next race: the player of the first racer knocked out, or else of the racer furthest behind."""
        if self._out_order:
            return control[self._out_order[0]]
        count = len(state.racers)
        # Furthest behind first; on a tie, whoever sat nearer the front of this race's turn order.
        trailing = min((racer for racer in state.racers if not racer.finished and racer.position is not None),
                       key=lambda racer: (racer.position, racer.idx), default=None)
        return control[trailing.idx] if trailing is not None else control[count - 1]

    def _on_sent_on(self, idx: int) -> None:
        """A surprise card knocked this racer out and sends it on to the next race."""
        self._returns = idx
        racer = self.engine.state.racers[idx] if self.engine else None
        self._sent_with = [name for ability in (racer.active_abilities if racer else [])
                           for name in getattr(ability, "copied_racers", [])]

    def _guess(self, owner: int, control: list[Player]) -> int | None:
        """The guess at a die set in secret. The player sitting before its owner guesses: the person, if that is them."""
        seats = list(dict.fromkeys(player.id for player in control))
        mine = control[owner]
        guesser = self.players[seats[seats.index(mine.id) - 1]]
        if not guesser.human or guesser is mine:
            return None  # the game guesses for a computer player
        self._flush_dice()
        if self._turn_told != owner:
            self._turn_told = owner
            self._frame("turn", text=self._turn_text(owner), force=True, racer=owner)
        answer = self._ask({
            "opens_turn": False, "type": "decision", "power": "CardSharkGuess", "racer": owner,
            "player": guesser.id, "about": owner, "rolled": [],
            "card": ability_card("CheatahSleightOfPaw"), "dice": [],
            "note": f"{self._name(owner)} has set its die in secret. You sit to its right, so the guess is yours. "
                    "Guess the number and it does not move.",
            "options": [{"id": str(face), "label": str(face)} for face in range(1, 7)],
        })
        self._person_guessed = guesser.name if self.friends else True
        return int(answer)

    def _call_race(self, engine: GameEngine) -> None:
        """Ends a race nobody can finish: the racers furthest along take the open places."""
        state = engine.state
        state.finale_pending = False
        self._frame("called", force=True,
                    text="Nobody can reach the finish, so the race is called. The racers furthest along take the open places.")
        count = len(state.racers)
        # Furthest along first; on a tie, whoever would have moved sooner.
        waiting = sorted((racer for racer in state.racers if racer.active and not racer.finished),
                         key=lambda racer: (-(racer.position or 0), (racer.idx - state.current_racer_idx) % count))
        for racer in waiting:
            if not state.race_active:
                break
            mark_finished(engine, racer)
        if state.race_active:
            end_race(engine)
        self._flush_dice()

    # --- recording what the engine does -------------------------------------
    def _snapshot(self) -> list[dict[str, Any]]:
        assert self.engine is not None
        length, muted = self.engine.state.board.length, self._muted()
        # A racer knocked out stays where it stood until its own "out" frame, so the board can show it
        # leaving; the engine takes it off the track a few events earlier.
        waiting = {racer.idx for racer in self.engine.state.racers
                   if racer.eliminated and racer.idx not in self._out_shown}
        if waiting and self._last_snapshot:
            held = {entry["idx"]: entry for entry in self._last_snapshot}
            return [held[racer.idx] if racer.idx in waiting and racer.idx in held else self._racer_view(racer, length, muted)
                    for racer in self.engine.state.racers]
        return [self._racer_view(racer, length, muted) for racer in self.engine.state.racers]

    @staticmethod
    def _racer_view(racer: Any, length: int, muted: frozenset[int] = frozenset()) -> dict[str, Any]:
        return {
            "idx": racer.idx,
            "pos": None if racer.position is None else max(0, min(racer.position, length)),
            "tripped": racer.tripped,
            "place": racer.finish_position,
            "out": racer.eliminated or racer.sidelined,
            "points": racer.victory_points,
            "card": card_id(racer.name),
            "steed": any(modifier.name == "HogKnightHog" for modifier in racer.modifiers),
            "beast": "WeremouthRampage" in racer.abilities,
            "has": Match._borrowed(racer),
            **Match._lasting(racer, muted),
        }

    @staticmethod
    def _lasting(racer: Any, muted: frozenset[int]) -> dict[str, Any]:
        """What else holds for this racer until further notice, sent only while it does: its powers are switched off,
        whom it picked for a power that goes by that racer, and the number its die is stuck on."""
        told: dict[str, Any] = {}
        if racer.idx in muted:
            told["muted"] = True
        picks = {}
        for ability in racer.active_abilities:
            # Duckling keeps the number of the racer it picked, Seer the racer itself.
            picked = getattr(ability, "soulmate_idx", None)
            if picked is None:
                picked = getattr(getattr(ability, "prediction", None), "idx", None)
            if picked is not None and (card := ABILITY_CARDS.get(ability.name)):
                picks[card] = picked
        if picks:
            told["picks"] = picks
        stuck = next((modifier.value for modifier in racer.modifiers if modifier.name == "FixedDie"), None)
        if stuck is not None:
            told["stuck"] = stuck
        return told

    def _muted(self) -> frozenset[int]:
        """The racers whose powers Static has switched off just now."""
        assert self.engine is not None
        return frozenset(idx for racer in self.engine.state.racers for ability in racer.active_abilities
                         for idx in getattr(ability, "stash", ()))

    @staticmethod
    def _borrowed(racer: Any) -> list[str]:
        """The cards whose powers this racer has now besides its own: copied, stolen, drawn or picked ones."""
        own = card_id(racer.name)
        cards = (ABILITY_CARDS.get(ability.name) for ability in racer.active_abilities)
        return list(dict.fromkeys(card for card in cards if card and card != own))

    @staticmethod
    def _tiles(board: Any) -> dict[int, dict[str, Any]]:
        """The marked spaces of a track, including ones a surprise card added during the race."""
        tiles: dict[int, dict[str, Any]] = {}
        for tile in sorted({*board.static_features, *board.dynamic_modifiers}):
            for feature in board.get_modifiers_at(tile):
                if isinstance(feature, MoveDeltaTile):
                    tiles[tile] = {"kind": "move", "amount": feature.delta}
                elif isinstance(feature, TripTile):
                    tiles[tile] = {"kind": "trip"}
                elif isinstance(feature, VictoryPointTile):
                    tiles[tile] = {"kind": "star", "amount": feature.amount}
                elif isinstance(feature, WarpTile):
                    tiles[tile] = {"kind": "warp", "to": feature.target}
                else:
                    continue
                break
        return tiles

    @staticmethod
    def _plainly(snapshot: list[dict[str, Any]] | None) -> list[dict[str, Any]] | None:
        return snapshot and [{key: value for key, value in racer.items() if key not in ("muted", "picks", "stuck")} for racer in snapshot]

    def _board_view(self) -> dict[str, Any]:
        assert self.engine is not None
        state = self.engine.state
        beast = next((modifier.position for racer in state.racers for modifier in racer.modifiers
                      if modifier.name == "WeremouthPiece"), None)
        if beast is not None and beast >= state.board.length:
            beast = None
        return {"tiles": self._tiles(state.board), "beast": beast}

    def _frame(self, kind: str, *, text: str = "", force: bool = False, **extra: Any) -> None:
        snapshot = self._snapshot()
        # What only explains a racer travels with the next frame; it never makes one of its own.
        if not force and self._plainly(snapshot) == self._plainly(self._last_snapshot) and self._board_view() == self._board_shown:
            return
        self._last_snapshot = snapshot
        board = self._board_view()
        if board != self._board_shown:
            # Only sent when a space or the beast changed, so most frames stay small.
            self._board_shown = board
            extra = {**extra, "board": board}
        with self.lock:
            self.frames.append({"seq": len(self.frames), "kind": kind, "text": text, "racers": snapshot,
                                "turn": self.engine.state.current_racer_idx if self.engine else 0, **extra})
            self.lock.notify_all()

    def _on_die(self, roller: int, value: int) -> None:
        """Every die the engine rolls, in order. Thinking-ahead copies of the game have no such hook."""
        self._dice.append({"racer": roller, "value": value})
        self._crossed = False

    def _on_reject(self, roller: int, value: int, owner: int) -> None:
        """A die that a power throws out. It is shown crossed out, at once, before what the power does next."""
        self._dice.append({"racer": roller, "value": value, "void": True, "by": owner})
        self._flush_dice()

    def _on_discard(self, roller: int, values: tuple[int, ...], source: str) -> None:
        """A whole main roll thrown away for a new one. The dice on show are crossed out before the new throw."""
        self._flush_dice()
        if not values or self.engine is None or self._crossed:
            return
        self._crossed = True
        power = CAST.get(ability_card(source) or "", {}).get("power", "A power")
        rolled = ", ".join(str(value) for value in values)
        text = f"{power}: {self._name(roller)}'s {rolled} {'is' if len(values) == 1 else 'are'} rolled again."
        self._streak = []
        with self.lock:
            self.frames.append({"seq": len(self.frames), "kind": "dice", "text": text, "discard": True,
                                "dice": [{"racer": roller, "value": value, "void": True} for value in values],
                                "racers": self._last_snapshot or self._snapshot(),
                                "turn": self.engine.state.current_racer_idx})
            self.lock.notify_all()

    def _on_secret(self, owner: int, face: int, guess: int | None) -> None:
        """A die set in secret, shown beside the rival's guess before the move it allows or costs."""
        self._flush_dice()
        if self.engine is None:
            return
        name, caught = self._name(owner), guess == face
        guessed = self._person_guessed
        who, self._person_guessed = (f"{guessed} guesses" if isinstance(guessed, str) else
                                     "You guess" if guessed else "A rival guesses"), False
        text = (f"{name} sets the die to {face}." if guess is None
                else f"{name} sets the die to {face}. {who} {guess} too, so {name} does not move." if caught
                else f"{name} sets the die to {face}. {who} {guess}, so {name} moves.")
        dice = [{"racer": owner, "value": face}] + ([] if guess is None else [{"racer": owner, "value": guess}])
        with self.lock:
            self.frames.append({"seq": len(self.frames), "kind": "dice", "text": text, "dice": dice,
                                "guess": {"caught": caught},
                                "racers": self._last_snapshot or self._snapshot(),
                                "turn": self.engine.state.current_racer_idx})
            self.lock.notify_all()

    def _on_beast(self, start: int, end: int, die: int) -> None:
        """The loose beast's own roll and move after a turn, sent ahead of the knock-outs it causes."""
        self._flush_dice()
        length = self.engine.state.board.length if self.engine else end
        # Who it runs over on the way, nearest first, so the board can show it stopping on them.
        caught = sorted((racer for racer in self.engine.get_active_racers() if start < racer.position < end),
                        key=lambda racer: racer.position) if self.engine else []
        self._frame("beast", text=f"The Beast rolls {die}.", force=True, die=die, caught=[racer.idx for racer in caught],
                    **{"from": start, "to": min(end, length), "away": end >= length})

    def _spray_text(self) -> str:
        """What the die means that Sprinkler's power rolls once its turn is over: nothing else on screen says so."""
        if self.engine is None or len(self._dice) != 1 or "Curse Wands" in self.engine.state.board.twists:
            return ""  # with Musical Chairs in play a die at the end of a turn can be that card's
        roller, value = self._dice[0]["racer"], self._dice[0]["value"]
        if "TheHosePowerWash" not in self.engine.state.racers[roller].abilities:
            return ""
        return f"{self._name(roller)} rolls {value} and sprays {value} space{'' if value == 1 else 's'} ahead."

    def _flush_dice(self, text: str = "") -> list[dict[str, int]]:
        """Send the dice rolled since the last frame as one throw, ahead of whatever they cause.

        Dice rolled together (a six-dice main roll, the two dice of a showdown) land in one frame;
        dice with a question or an event between them arrive as separate throws.
        """
        if not self._dice:
            return []
        # A die that was thrown out ends a frame but not the throw: the dice that follow join the ones on show.
        fresh = len(self._partial)
        thrown, self._dice = self._partial + self._dice, []
        more = bool(thrown[-1].get("void"))
        self._partial = thrown if more else []
        extra: dict[str, Any] = {}
        if fresh:
            extra["fresh"] = fresh
        live = [die for die in thrown if not die.get("void")]
        rollers = [die["racer"] for die in live]
        racers = self.engine.state.racers if self.engine else []
        if more:
            extra["more"] = True
            out = thrown[-1]
            power = CAST.get(card_id(racers[out["by"]].name), {}).get("power", "a power") if racers else "a power"
            text = f"{self._name(out['by'])}'s {power}: {self._name(out['racer'])}'s {out['value']} is rolled again."
        elif len(live) == 2 and rollers[0] != rollers[1] and "DuelistDuel" in racers[rollers[0]].abilities:
            # The challenger rolls first and wins ties.
            extra["showdown"] = {"challenger": rollers[0],
                                 "winner": rollers[0] if live[0]["value"] >= live[1]["value"] else rollers[1]}
        elif (len(live) == 1 and self.engine and rollers[0] == self.engine.state.current_racer_idx
              and "ShowOffGuysWatch" in racers[rollers[0]].abilities):
            # A racer who keeps rolling: every die of this main move so far, the newest last.
            self._streak.append(live[0]["value"])
            extra["run"] = list(self._streak)
        # Positions stay as last shown, so the move these dice cause is still sent as its own frame.
        with self.lock:
            self.frames.append({"seq": len(self.frames), "kind": "dice", "text": text, "dice": thrown, **extra,
                                "racers": self._last_snapshot or self._snapshot(),
                                "turn": self.engine.state.current_racer_idx if self.engine else 0})
            self.lock.notify_all()
        return thrown

    def _plain(self, idx: int | None) -> str:
        if idx is None or self.engine is None:
            return "Someone"
        return display_name(self.engine.state.racers[idx].name)

    def _owner(self, idx: int) -> Player:
        """The player running this racer right now (a trade can change it)."""
        return self.players[getattr(self.engine, "teams", {}).get(idx, 0)]

    def _name(self, idx: int | None) -> str:
        """A racer as captions call it: its name, and with friends at the table, whose it is ("Ann's Kite")."""
        if idx is None or self.engine is None or not self.friends:
            return self._plain(idx)
        return f"{self._owner(idx).name}'s {self._plain(idx)}"

    def _turn_text(self, idx: int) -> str:
        return f"{self._owner(idx).name}'s turn ({self._plain(idx)})." if self.friends else f"{self._plain(idx)}'s turn."

    def _show_wildcards(self) -> None:
        """Turn over any surprise card the engine has drawn and the screen has not shown yet."""
        if self.engine is None:
            return
        drawn = self.engine.state.board.twists
        while self._wildcards_shown < len(drawn):
            name = drawn[self._wildcards_shown]
            title, rule = WILDCARDS.get(name, (name, ""))
            self._wildcards_shown += 1
            self._frame("wildcard", text=f"Surprise card: {title}. {rule}", force=True, title=title, rule=rule,
                        art=wildcard_art(name))

    @staticmethod
    def _cause(event: Any) -> dict[str, Any]:
        """What moved or tripped a racer: the racer whose power it was (none for the racer's own roll, or a marked
        space) and the power, so the screen shows it as one moment without reading the caption."""
        source = str(event.source)
        return {"by": event.responsible_racer_idx, "source": source, "card": ability_card(source)}

    def _on_event(self, engine: GameEngine, event: Any) -> None:
        if engine is not self.engine:
            return
        kind = type(event).__name__
        target = getattr(event, "target_racer_idx", None)
        self._flush_dice(self._spray_text() if kind == "TurnEndEvent" else "")
        self._show_wildcards()
        if kind in ("TurnStartEvent", "RollResultEvent"):
            self._streak = []
        if kind == "TurnStartEvent":
            if self._turn_told != target:
                self._frame("turn", text=self._turn_text(target), force=True, racer=target)
            self._turn_told = None
            if self._owe_roll == target:
                self._owe_roll = None
                self._ask({"type": "roll", "player": self._owner(target).id, "racer": target,
                           "tripped": engine.state.racers[target].tripped})
        elif kind == "RollResultEvent":
            die, final = event.dice_value, event.final_value
            text = f"{self._name(target)} rolls {die}." if die is not None else f"{self._name(target)} moves {final}."
            if die is not None and final != die:
                text += f" Moves {final}."
            # Who changed the number of spaces, and by how many, so the screen can show it on the racers involved.
            mods = [{"by": mod.rolling_racer_idx, "delta": mod.delta} for mod in event.modifier_breakdown]
            self._frame("roll", text=text, force=True, racer=target, die=die, move=final,
                        dice=list(event.dice_values), base=event.base_value, mods=mods)
        elif (kind in ("AbilityTriggeredEvent", "MainMoveSkippedEvent")
              and str(event.source) in ("PartyPooperNoiseComplaint", "DuelistDuel", "CheatahSleightOfPaw")):
            pass  # already told with the dice: the die thrown out, the two dice of the showdown
        elif kind == "AbilityTriggeredEvent":
            owner = event.responsible_racer_idx
            # A borrowed power goes by the name on the card it came from.
            power = CAST.get(ability_card(str(event.source)) or card_id(engine.state.racers[owner].name), {}).get("power", "a power")
            text = f"{self._name(owner)} uses {power}."
            # A prediction is made out loud, so everyone at the table hears what it was.
            called = next((ability.prediction for ability in engine.state.racers[owner].active_abilities
                           if ability.name == str(event.source) and getattr(ability, "prediction", None) is not None), None)
            if str(event.source) == "GeniusPrediction" and called is not None:
                text = f"{self._name(owner)} predicts a {called}."
            elif str(event.source) == "MastermindPredict" and called is not None:
                text = (f"{self._name(owner)} predicts it will win itself." if called.idx == owner
                        else f"{self._name(owner)} predicts {self._name(called.idx)} will win.")
            self._frame("power", text=text, force=True, racer=owner,
                        target=event.target_racer_idx, source=str(event.source),
                        card=ability_card(str(event.source)))
        elif kind in ("PostMoveEvent", "PostWarpEvent"):
            self._frame("warp" if kind == "PostWarpEvent" else "move", racer=target, **self._cause(event),
                        **{"from": event.start_tile, "to": event.end_tile},
                        text=f"{self._name(target)} {'warps' if kind == 'PostWarpEvent' else 'moves'}.")
        elif kind == "PostTripEvent":
            owner = str(self._control[target].id)
            self._trips[owner] = self._trips.get(owner, 0) + 1
            self._frame("trip", text=f"{self._name(target)} trips!", force=True, racer=target,
                        **self._cause(event))
        elif kind == "TripRecoveryEvent":
            self._frame("recover", text=f"{self._name(target)} gets back up{' and skips the move' if event.lost_main_move else ''}.", force=True, racer=target)
        elif kind == "MainMoveSkippedEvent":
            by, source = event.responsible_racer_idx, str(getattr(event, "source", ""))
            if source == "MrDiceGuyMore":
                text = f"No number came up twice, so {self._name(target)} does not move."
            elif source == "InchwormCreep":
                power = CAST.get(card_id(engine.state.racers[by].name), {}).get("power", "a power")
                text = f"{self._name(by)}'s {power}: a 1 came up, so {self._name(target)} does not move."
            elif by is not None and by != target:
                power = CAST.get(card_id(engine.state.racers[by].name), {}).get("power", "a power")
                text = f"{self._name(by)}'s {power}: {self._name(target)} skips the main move."
            else:
                text = f"{self._name(target)} skips the main move."
            self._frame("skip", text=text, force=True, racer=target, by=by)
        elif kind == "RacerFinishedEvent":
            place = engine.state.racers[target].finish_position
            self._frame("finish", text=f"{self._name(target)} finishes {'1st' if place == 1 else '2nd'}!", force=True,
                        racer=target, place=place)
        elif kind == "RacerEliminatedEvent":
            self._out_order.append(target)
            # Remember what knocked the racer out, for the results screen.
            by = getattr(event, "responsible_racer_idx", None)
            source = getattr(event, "source", None)
            if source == "WeremouthPiece":
                self._beast_caught.add(target)
            # The loose beast belongs to its surprise card, whoever's turn it was when it ran past.
            if source in ("Board", "WeremouthPiece") or by is None:
                self._out_by[target] = {"kind": "wildcard"}
            elif by == target:
                self._out_by[target] = {"kind": "self"}
            else:
                self._out_by[target] = {"kind": "racer", "name": self._name(by)}
            # What the board shows doing it: the loose beast, a racer running as a beast, or nothing.
            self._out_shown.add(target)
            cause = ({"by": "beast"} if source == "WeremouthPiece"
                     else {"by": "racer", "biter": by} if source == "WeremouthRampage" else {})
            text = (f"The Beast knocks {self._name(target)} out of the race!" if source == "WeremouthPiece"
                    else f"{self._name(target)} is out of the race.")
            self._frame("out", text=text, force=True, racer=target, **cause)
        else:
            self._frame("state")

    # --- what the client sees ---------------------------------------------
    def _pending_view(self, viewer: int) -> dict[str, Any] | None:
        """What a player is told about the open question. Only the player it is for gets its details:
        the options and the dice can be secret."""
        pending = self.pending
        if pending is None:
            return None
        if pending["type"] == "select":
            return {**pending, "mine": viewer in pending["waiting"], "picked": self._picks.get(viewer)}
        owner = pending.get("player", 0)
        if owner == viewer:
            return {**pending, "player": owner, "mine": True}
        told = ("type", "racer", "power", "card", "tripped", "about", "rolled", "wildcard")
        return {key: pending[key] for key in told if key in pending} | {"player": owner, "mine": False}

    def view(self, since: int = 0, viewer: int = 0) -> dict[str, Any]:
        with self.lock:
            if not 0 <= viewer < len(self.players) or not self.players[viewer].human:
                raise ValueError("That seat is not a person's.")
            self.touched = time.monotonic()
            race = self.races[min(self.race_index, len(self.races) - 1)]
            board = self._board(race)
            tiles = self._tiles(board)
            me = self.players[viewer]
            return {
                "id": self.id,
                "you": viewer,
                "friends": self.friends,
                "status": self.status,
                "error": self.error,
                "race": {"number": self.race_index + 1, "of": len(self.races), "title": race["title"],
                         "track": race["track"],
                         "rewards": list(race["rewards"]), "length": board.length, "tiles": tiles,
                         "secondCorner": board.second_turn, "wildcardAfter": board.twist_after_tile},
                "sets": {"racers": self.racer_set, "tracks": self.track_set},
                "shuffled": self.shuffled,
                "leftOut": list(self.left_out),
                "players": [{"id": p.id, "name": p.name, "human": p.human, "score": p.score,
                             "used": p.used if p.id == viewer else len(p.used), "lapDog": p.lap_dog,
                             "returning": list(p.returning)} for p in self.players],
                "firstSeat": self.first_seat,
                "stallRounds": self.stall_rounds,
                "hand": me.hand,
                "draft": self.draft and {
                    "pool": list(self.draft["pool"]),
                    "picker": (self.draft["order"][self.draft["turn"]]
                               if self.draft["turn"] < len(self.draft["order"]) else None),
                    "last": self.draft.get("last"),
                    "teams": {player.id: list(player.hand) for player in self.players},
                    "size": HAND_SIZE,
                    "line": self.draft["line"],
                    "lines": DRAFT_ROUNDS,
                },
                "history": self.history,
                "lineup": self.lineup,
                "pending": self._pending_view(viewer),
                "frames": self.frames[since:],
                "frameCount": len(self.frames),
            }
