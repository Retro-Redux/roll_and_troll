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

# The tall paintings an upright phone shows on the picture pages, and the other tall art approved with them.
TALL = {
    "cover": "76169778cce28e4e9fd34c1b05e9d47f4fe32ac651a8dd4fc9c34178120ed944",
    "roll": "052f90ecf54843ca1a3f6b3120ee016aac0f4f11c1be0b8f837ca80ff08fd906",
    "chaos": "f7f12dc8749e0340ecd64e3647f1de70857c737eaf82e09cd8798b75e32ab4c4",
    "powers": "2846a1d2d43eec707ecf66eaa4a1a42c9b7f400a237cf17ca828342872927ce3",
    "four-races": "bd3f92fcb4b8feefa7a84c0b9840701ace1b9df92ea4f6a4d3d25a990f8ac46a",
}
TALL_ART = {
    "cards/wildcard-frame-tall": "63a8acd654523751116584b58a1c3a43fbe2a8997b40d012417aab4909ca3740",
    "cards/wildcard-back-tall": "7e3a64199b26aec9b2f51f834d070f549e8e521aea956d379eb40d659157c481",
    "ui/confetti-tall": "1857557e9f3b96cf5ca7a05f4420c1c555b14931bbb24c9bed5d026863e642ff",
}


def test_the_approved_paintings_are_untouched_and_all_used():
    folder = Path(__file__).resolve().parents[2] / "web" / "assets" / "manual"
    assert sorted(path.name for path in folder.iterdir()) == sorted([f"{name}.webp" for name in PAINTINGS] + [f"{name}-tall.webp" for name in TALL])
    for name, digest in TALL.items():
        assert hashlib.sha256((folder / f"{name}-tall.webp").read_bytes()).hexdigest() == digest, f"{name}-tall"
    for name, digest in TALL_ART.items():
        assert hashlib.sha256((folder.parent / f"{name}.webp").read_bytes()).hexdigest() == digest, name
    for name, digest in PAINTINGS.items():
        assert hashlib.sha256((folder / f"{name}.webp").read_bytes()).hexdigest() == digest, name
    described = re.search(r"const PAINTED = \{(.+?)\n\};", MANUAL, re.S).group(1)
    assert sorted(re.findall(r'^  "?([\w-]+)"?: "', described, re.M)) == sorted(PAINTINGS)


def test_the_powers_page_reads_its_captions_from_the_cards():
    # The three explanations under the powers painting come from the racers' own card text, never typed into the manual.
    assert 'caption("banana")}${caption("legs")}${caption("gunk")}' in MANUAL
    for racer in ("banana", "legs", "gunk"):
        assert json.loads((Path(match.__file__).parent / "cast.json").read_text())[racer]["summary"] not in MANUAL
