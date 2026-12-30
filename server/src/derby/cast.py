"""The game's own cast: display names and card text for each racer the rules engine knows."""
from __future__ import annotations

import json
from pathlib import Path

CAST: dict[str, dict[str, str]] = json.loads((Path(__file__).parent / "cast.json").read_text())
for _entry in CAST.values():
    _entry.setdefault("set", "base")  # "base" is the first set of racers, "second" is the second set
ENGINE_TO_ID = {entry["engine"]: racer_id for racer_id, entry in CAST.items()}
ENGINE_NAMES = frozenset(ENGINE_TO_ID)


def card_id(engine_name: str) -> str:
    return ENGINE_TO_ID.get(engine_name, engine_name)


def display_name(engine_name: str) -> str:
    racer_id = ENGINE_TO_ID.get(engine_name)
    return CAST[racer_id]["name"] if racer_id else engine_name
