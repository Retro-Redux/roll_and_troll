"""The manual quotes a few numbers and names from the match rules. Keep them in step."""
import json
import re
from pathlib import Path

from derby import match

MANUAL = (Path(__file__).resolve().parents[2] / "web" / "manual.js").read_text()


def constant(name: str):
    found = re.search(rf"const {name} = (.+?);\n", MANUAL)
    assert found, name
    return json.loads(re.sub(r"(\w+):", r'"\1":', found.group(1)))


def test_manual_matches_the_match_rules():
    assert constant("RACE_POINTS") == [list(pair) for pair in match.REWARDS]
    assert constant("HAND_SIZE") == match.HAND_SIZE
    assert constant("DRAFT_PICKS") == match.DRAFT_PICKS
    assert constant("STALL_ROUNDS") == match.STALL_ROUNDS
    assert list(constant("TRACKS").values()) == [match.TRACK_TITLES[track] for track in match.TRACK_PLANS["both"]]
