"""The same match, run without a server or threads, for the browser build.

The rules engine cannot pause in the middle of a turn without a thread, so a
race is replayed from its start every time the person answers: the dice are
seeded, so the replay always reaches the same point, uses the answers given
so far, and stops again at the next question.
"""
from __future__ import annotations

import copy
import json
from typing import Any

from derby.cast import CAST
from derby.match import STALL_ROUNDS, Match, wildcard_list


class NeedInput(Exception):
    """The match cannot go on until the person answers."""


class LocalMatch(Match):
    def __init__(self, human_name: str, opponents: int, seed: int | None = None, *, draft: bool = False,
                 racers: str = "base", tracks: str = "base", stall_rounds: int = STALL_ROUNDS,
                 friends: tuple[str, ...] | list[str] = ()) -> None:
        super().__init__(human_name, opponents, seed, draft=draft, racers=racers, tracks=tracks, stall_rounds=stall_rounds,
                         friends=friends)
        self.stage = "draft" if draft else "race"
        self._answers: list[Any] = []
        self._cursor = 0
        self._checkpoint: tuple[Any, ...] | None = None
        self._advance()

    def start(self) -> None:  # nothing to start: there is no thread
        pass

    def _ask(self, pending: dict[str, Any]) -> Any:
        if self._cursor < len(self._answers):
            self._cursor += 1
            return self._answers[self._cursor - 1]
        self.pending = pending
        raise NeedInput

    def _save(self) -> None:
        self._checkpoint = (self.rng.getstate(), copy.deepcopy(self.players), copy.deepcopy(self.history))
        self._answers = []
        self._picks = {}

    def _restore(self) -> None:
        assert self._checkpoint is not None
        rng_state, players, history = self._checkpoint
        self.rng.setstate(rng_state)
        self.players = copy.deepcopy(players)
        self.history = copy.deepcopy(history)
        self._cursor = 0
        self.pending = None

    def _advance(self) -> None:
        try:
            if self.stage == "draft":
                self._draft_step()
            elif self.stage == "race":
                if self._checkpoint is None:
                    self._save()
                self._restore()
                try:
                    self._play_race(self.race_index)
                except NeedInput:
                    return
                self.stage = "after"
                self.pending = {"type": "continue", "player": 0}
        except Exception as error:  # noqa: BLE001 - show the failure instead of a frozen page
            self.error = f"{type(error).__name__}: {error}"
            self.status = "error"

    def _draft_step(self) -> None:
        """Seat the person's pick, or let one CPU player pick, so picks show up one at a time."""
        assert self.draft is not None
        draft = self.draft
        if draft["turn"] < len(draft["order"]):
            player = self.players[draft["order"][draft["turn"]]]
            if player.human:
                if not self._answers:
                    self.pending = {"type": "draft", "player": player.id}
                    return
                card = self._answers.pop()
                self.pending = None
            else:
                card = self._cpu_draft_pick(draft["pool"])
            self._draft_take(player, card)
        if draft["turn"] >= len(draft["order"]):
            self.stage = "race"
            self._advance()
        elif self.players[draft["order"][draft["turn"]]].human:
            self.pending = {"type": "draft", "player": draft["order"][draft["turn"]]}

    def tick(self) -> None:
        """Called on each poll: CPU draft picks happen one per tick."""
        if self.stage == "draft" and self.pending is None:
            self._advance()

    def act(self, kind: str, value: Any, player: int = 0) -> None:
        answer = self._submit(kind, value, player)
        if answer is None:
            return  # still waiting for other players to pick
        if kind == "continue":
            self.pending = None
            self._checkpoint = None
            if self.race_index + 1 < len(self.races):
                self.race_index += 1
                self.stage = "race"
                self._advance()
            else:
                self.stage = "done"
                self.status = "finished"
            return
        self._answers.append(answer)
        self._advance()


_matches: dict[str, LocalMatch] = {}


def handle(method: str, path: str, body: str = "") -> str:
    """Answer the same requests the server does. Returns JSON: {"status": ..., "body": ...}."""
    data = json.loads(body) if body else {}
    path, _, query = path.partition("?")
    parts = [part for part in path.split("/") if part][1:]  # drop "api"
    try:
        if parts == ["cast"]:
            result: Any = {racer_id: {key: entry[key] for key in ("name", "power", "summary", "details", "set")}
                           for racer_id, entry in CAST.items()}
        elif parts == ["wildcards"]:
            result = wildcard_list()
        elif parts == ["match"]:
            _matches.clear()  # one game at a time in the browser
            match = LocalMatch(str(data.get("name") or "Player").strip()[:24], int(data.get("opponents", 3)),
                               data.get("seed"), draft=bool(data.get("draft")),
                               racers=str(data.get("racers") or "base"), tracks=str(data.get("tracks") or "base"),
                               stall_rounds=int(data.get("rounds") or STALL_ROUNDS),
                               friends=[str(name).strip()[:24] for name in data.get("friends") or []][:5])
            _matches[match.id] = match
            result = match.view()
        elif len(parts) >= 2 and parts[0] == "match":
            match = _matches.get(parts[1])
            if match is None:
                return json.dumps({"status": 404, "body": {"detail": "That game no longer exists."}})
            if method == "DELETE":
                del _matches[parts[1]]
                result = {"ok": True}
            elif len(parts) == 3 and parts[2] == "act":
                match.act(str(data.get("type")), data.get("value"), int(data.get("player") or 0))
                result = {"ok": True}
            else:
                asked = dict(pair.split("=") for pair in query.split("&") if "=" in pair)
                viewer = int(asked.get("viewer", 0))
                if viewer == 0:
                    match.tick()  # only the host's page moves the CPU draft along, so it keeps one pace
                result = match.view(max(0, int(asked.get("since", 0))), viewer)
        else:
            return json.dumps({"status": 404, "body": {"detail": "Not found."}})
    except ValueError as error:
        return json.dumps({"status": 409, "body": {"detail": str(error)}})
    return json.dumps({"status": 200, "body": result})
