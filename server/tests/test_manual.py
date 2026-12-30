"""The manual quotes a few numbers and names from the match rules. Keep them in step."""
import hashlib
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


# The approved manual paintings (art/manual-pages-20261230 at dc8077c). They ship exactly as approved.
PAINTINGS = {
    "chaos": "564a2269fdfeace775ebfcf7c2138079408c9f53b806c6051d08a3d4abacbfc0",
    "cover": "9d64eeed2e70afa24abc308be9dbe132aa4f58fd6aea0e5d59a5791d08daf2e6",
    "example": "896a4c8be58566eecf271d3e2ede2cd674f9293da90cb097cac2f29116853a32",
    "final": "5d3c6f625694892adf5328885a20a12a45aef68e95cbfb5f10927297c3483466",
    "four-races": "84eb516f7cf27b1651186a7b501d8eec45ac05edf22c92c6b4eb2644157b711c",
    "odds": "20a1673bb0f55e3b46458ba6859cef39ddf34a837a2c774de13e2a48441e458e",
    "powers": "6f378663f6fb81c56f9c5c01a7af78d38d9c488508e8b0a85c4045a8fb8ed637",
    "race": "b0e9bb5dd6e14b3ea080d37d8dbbdc3069f1b1c2fb8665f5c4fb2ea59aa03233",
    "roll": "9def2fa9a9b3a14f188241939a9a12007627f310bdb050891749af2f8dab1354",
    "second": "71fc4b3484eb152f9152f19933d9f78841e2ff96e3d4118c3a36d8e752451bb8",
    "setup": "4b07b8a18b522170de3eaa653676d8c97e99318158c6473a5b1ec447c6336236",
}


def test_the_approved_paintings_are_untouched_and_all_used():
    folder = Path(__file__).resolve().parents[2] / "web" / "assets" / "manual"
    assert sorted(path.name for path in folder.iterdir()) == sorted(f"{name}.webp" for name in PAINTINGS)
    for name, digest in PAINTINGS.items():
        assert hashlib.sha256((folder / f"{name}.webp").read_bytes()).hexdigest() == digest, name
    described = re.search(r"const PAINTED = \{(.+?)\n\};", MANUAL, re.S).group(1)
    assert sorted(re.findall(r'^  "?([\w-]+)"?: "', described, re.M)) == sorted(PAINTINGS)


def test_the_powers_page_reads_its_captions_from_the_cards():
    # The three explanations under the powers painting come from the racers' own card text, never typed into the manual.
    assert 'caption("banana")}${caption("legs")}${caption("gunk")}' in MANUAL
    for racer in ("banana", "legs", "gunk"):
        assert json.loads((Path(match.__file__).parent / "cast.json").read_text())[racer]["summary"] not in MANUAL
