"""HTTP API and static site for the game."""
from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from derby.cast import CAST
from derby.local import LocalMatch
from derby.match import STALL_ROUNDS, STALL_ROUNDS_RANGE, Match, wildcard_list

WEB_ROOT = Path(__file__).resolve().parents[3] / "web"
IDLE_SECONDS = 2 * 60 * 60

app = FastAPI(title="Roll & Troll")
matches: dict[str, Match] = {}


class NewMatch(BaseModel):
    name: str = Field(default="Player", max_length=24)
    opponents: int = Field(default=3, ge=0, le=5)
    friends: list[str] = Field(default_factory=list, max_length=5)
    draft: bool = False
    racers: Literal["base", "second", "both"] = "base"
    tracks: Literal["base", "second", "both"] = "base"
    shuffled: bool = False
    leftOut: list[str] = Field(default_factory=list)
    rounds: int = Field(default=STALL_ROUNDS, ge=STALL_ROUNDS_RANGE[0], le=STALL_ROUNDS_RANGE[1])


class Restore(BaseModel):
    restore: dict[str, Any]


class Action(BaseModel):
    type: str
    value: Any = None
    player: int = 0


def _sweep() -> None:
    now = time.monotonic()
    for match_id, match in list(matches.items()):
        if now - match.touched > IDLE_SECONDS:
            match.close()
            del matches[match_id]


def _match(match_id: str) -> Match:
    match = matches.get(match_id)
    if match is None:
        raise HTTPException(status_code=404, detail="That game no longer exists.")
    return match


@app.get("/api/cast")
def cast() -> dict[str, dict[str, str]]:
    return {racer_id: {key: entry[key] for key in ("name", "power", "summary", "details", "set")}
            for racer_id, entry in CAST.items()}


@app.get("/api/wildcards")
def wildcards() -> list[dict[str, str]]:
    return wildcard_list()


# A match with friends runs the way it does in the browser build, where the host's page holds it:
# without a thread, so it can be saved after every choice and restored. One request at a time touches it.
_turns = threading.Lock()


@app.post("/api/match/restore")
def restore_match(body: Restore) -> dict[str, Any]:
    _sweep()
    try:
        with _turns:
            match = LocalMatch.restore(body.restore)
    except (KeyError, TypeError, ValueError) as error:
        raise HTTPException(status_code=409, detail="That saved game cannot be read.") from error
    matches[match.id] = match
    return match.view()


@app.get("/api/match/{match_id}/save")
def save_match(match_id: str) -> dict[str, Any]:
    match = _match(match_id)
    if not isinstance(match, LocalMatch):
        raise HTTPException(status_code=409, detail="Only a game with friends is saved.")
    with _turns:
        return match.save()


@app.post("/api/match")
def new_match(body: NewMatch) -> dict[str, Any]:
    _sweep()
    setup: dict[str, Any] = {"draft": body.draft, "racers": body.racers, "tracks": body.tracks, "stall_rounds": body.rounds,
                             "friends": [name.strip()[:24] for name in body.friends], "shuffled": body.shuffled,
                             "left_out": body.leftOut}
    try:
        if body.friends:
            with _turns:
                match: Match = LocalMatch(body.name.strip(), body.opponents, **setup)
            matches[match.id] = match
            return match.view()
        match = Match(body.name.strip(), body.opponents, cpu_delay=0.7 if body.draft else 0.0, **setup)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    matches[match.id] = match
    match.start()
    return match.view()


@app.get("/api/match/{match_id}")
def get_match(match_id: str, since: int = 0, viewer: int = 0) -> dict[str, Any]:
    match = _match(match_id)
    try:
        if isinstance(match, LocalMatch):
            with _turns:
                if viewer == 0:
                    match.tick()
                return match.view(max(0, since), viewer)
        return match.view(max(0, since), viewer)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/api/match/{match_id}/act")
def act(match_id: str, action: Action) -> dict[str, Any]:
    match = _match(match_id)
    try:
        if isinstance(match, LocalMatch):
            with _turns:
                match.act(action.type, action.value, action.player)
        else:
            match.act(action.type, action.value, action.player)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return {"ok": True}


@app.delete("/api/match/{match_id}")
def leave(match_id: str) -> dict[str, Any]:
    match = matches.pop(match_id, None)
    if match:
        match.close()
    return {"ok": True}


app.mount("/", StaticFiles(directory=WEB_ROOT, html=True), name="web")
