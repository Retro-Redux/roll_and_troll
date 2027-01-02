"""Development only: every frame of a number of real computer-played matches, for tools/test_cues.mjs.

Run from server/:  python ../tools/scenes/frames.py [matches]
"""
import json
import sys
from multiprocessing import Pool

from make import CAST, Recorded, ability_card


def play(seed):
    match = Recorded("Nobody", 5, seed, draft=False, racers="both", tracks="both" if seed % 2 else "base")
    match._run()
    return [{"lineup": view["lineup"], "length": view["race"]["length"], "frames": view["frames"]} for view in match.kept]


if __name__ == "__main__":
    with Pool(4) as pool:
        races = [race for kept in pool.imap(play, range(int(sys.argv[1]) if len(sys.argv) > 1 else 60)) for race in kept]
    sources = {frame["source"] for race in races for frame in race["frames"] if frame.get("source")}
    json.dump({"cast": {card: {"name": entry["name"], "power": entry["power"], "summary": entry["summary"]} for card, entry in CAST.items()},
               "owners": {source: ability_card(source) for source in sorted(sources)}, "races": races}, sys.stdout, separators=(",", ":"))
