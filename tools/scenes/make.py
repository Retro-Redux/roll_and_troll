"""Development only: picks short moments out of real computer-played races, for looking at every animation one at a time.

Nothing here is drawn by hand. The matches are played by the real rules engine, and each moment is the frames of one
turn of such a race, which the real game page then plays (see scenes.html). Never part of the published game.
Run from server/:  python ../tools/scenes/make.py ../tools/scenes/scenes.json [matches]
"""
import json
import random
import sys
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server" / "src"))
from derby.cast import CAST  # noqa: E402
from derby.match import HumanAgent, Match, ability_card, wildcard_list  # noqa: E402

# The person decides like a computer player, so whole matches run by themselves.
HumanAgent.make_boolean_decision = lambda self, e, ctx: ctx.source.get_auto_boolean_decision(e, ctx)
HumanAgent.make_selection_decision = lambda self, e, ctx: ctx.source.get_auto_selection_decision(e, ctx)
RESULTS = ("move", "warp", "trip")


class Recorded(Match):
    def __init__(self, *args, **kwargs):
        self.prng = random.Random(str(args))
        self.kept = []
        super().__init__(*args, **kwargs)

    def _ask(self, pending):
        kind = pending["type"]
        if kind == "draft":
            return self.prng.choice(self.draft["pool"])
        if kind == "select":
            me = self.players[0]
            return {0: self.prng.choice([card for card in me.hand if card not in me.used])}
        if kind == "decision":
            return self.prng.choice(pending["options"])["id"]
        if kind == "continue":
            seen = self.view()
            self.kept.append(json.loads(json.dumps({**seen, "pending": None, "status": "racing"})))
        return True


def merged(frames, turn):
    """Everything before the turn, as one frame: the board and the racers as they stood."""
    out = {"seq": turn - 1, "kind": "state", "text": "", "racers": None}
    beast = None
    for frame in frames[:turn]:
        if frame["kind"] == "wildcard":
            out["kind"] = "wildcard"
        if frame.get("board"):
            out["board"] = dict(frame["board"])
            beast = frame["board"].get("beast")
        if frame["kind"] == "beast":
            beast = None if frame.get("away") else frame["to"]
        if frame.get("lineup"):
            out["lineup"] = frame["lineup"]
        if frame.get("racers"):
            out["racers"] = frame["racers"]
    if out.get("board"):
        out["board"]["beast"] = beast
    return out


def moments(view):
    """(name, score, first frame, end, the frame it is about) for everything worth seeing in one race. A higher score is a
    better example. What comes before the frame it is about is played out of sight (scene.html)."""
    frames = view["frames"]
    length = view["race"]["length"]
    turns = [at for at, frame in enumerate(frames) if frame["kind"] == "turn"] + [len(frames)]
    spans = [(0, turns[0])] + list(zip(turns, turns[1:]))
    for start, end in spans:
        part = frames[start:end]
        before = frames[start - 1].get("racers") if start else None
        for at, frame in enumerate(part):
            prior = next((each["racers"] for each in reversed(frames[: start + at]) if each.get("racers")), None) or []
            was = {racer["idx"]: racer for racer in prior}
            short = -(end - start) / 8
            source = frame.get("source")
            here = start + at
            # Where a move brings something about (a tile, a star, a finish), that move is seen too.
            arriving = next((back for back in range(here - 1, start, -1) if frames[back]["kind"] in ("move", "warp")), here)
            if frame["kind"] == "power" or (frame["kind"] in RESULTS and frame.get("by") is not None):
                by = frame["racer"] if frame["kind"] == "power" else frame["by"]
                touched = {each["racer"] for each in part if each["kind"] in RESULTS and each.get("source") == source and each.get("by") == by}
                yield f"power {source}", short + min(3, len(touched)) * 2, start, end, here
            elif frame["kind"] == "move" and was.get(frame["racer"]) and was[frame["racer"]]["pos"] is not None:
                now = next(racer for racer in frame["racers"] if racer["idx"] == frame["racer"])
                old, new = was[frame["racer"]]["pos"], now["pos"]
                if frame.get("source") == "MoveDeltaTile":
                    yield f"tile arrow {'forward' if new > old else 'back'}", short, start, end, arriving
                    continue
                others = [racer["pos"] for racer in prior if racer["idx"] != frame["racer"] and racer["pos"] is not None]
                low, high = sorted((old, new))
                plain = not any(each["kind"] in ("power", "warp", "trip") for each in part)
                yield "move 1" if abs(new - old) == 1 else "move 6" if new - old == 6 else "move", short + 3 * plain, start, end, here
                if new < length and others.count(new) == 1:
                    yield "landing beside one", short + 3 * plain, start, end, here
                if new < length and others.count(new) > 1:
                    yield "landing in a crowd", short + 3 * plain + others.count(new), start, end, here
                if new < length and others.count(new) == 4:
                    yield "six on a space" , short + 3 * plain, start, end, here
                if any(low < pos < high for pos in others) and not others.count(new):
                    yield "passing", short + 3 * plain, start, end, here
            elif frame["kind"] == "warp":
                yield "portal" if frame.get("source") == "WarpTile" else "warp by a card", short, start, end, arriving
            elif frame["kind"] == "trip":
                yield "trip space", short, start, end, arriving
            elif frame["kind"] == "state" and prior:
                for racer in frame["racers"]:
                    gain = racer["points"] - was[racer["idx"]]["points"]
                    if gain and not racer["place"]:
                        tile = view["race"]["tiles"].get(str(racer["pos"]), {})
                        yield f"points {'star' if tile.get('kind') == 'star' else 'other'} {'gain' if gain > 0 else 'loss'}", short, start, end, arriving
                for racer in frame["racers"]:
                    if racer["has"] and racer["has"] != was[racer["idx"]]["has"] and racer["card"] == ability_card("CopyLead"):
                        yield "copying the leader", short, start, end, here
                    if was[racer["idx"]]["has"] and not racer["has"] and not racer.get("muted") and not racer["out"] and not racer["place"]:
                        yield "nobody to reflect", short, start, end, here
            elif frame["kind"] == "start":
                for racer in frame["racers"]:
                    if racer["has"]:
                        yield f"copied before the race: {racer['card']}", short, start, end, here
            elif frame["kind"] == "finish":
                if any(each.get("title") == "Encore" for each in frames):
                    second = sum(each["kind"] == "finish" for each in frames[: start + at]) > 1
                    yield f"encore {'final' if second else 'first finish'} {frame['place']}", short, start, end, arriving
                yield f"finish {frame['place']}", short + 3 * (len(part) < 9), start, end, arriving
                thrown = next((each for each in part if each["kind"] == "dice"), None)
                if thrown and len(thrown["dice"]) == 1 and part[0]["kind"] == "turn" and part[0]["racer"] == frame["racer"]:
                    yield f"tense finish: {'1st' if frame['place'] == 1 else '2nd'}", short, start, end, start + 1
            elif frame["kind"] == "roll" and frame.get("move"):
                now = was.get(frame["racer"])
                if now and now["pos"] is not None and not now["place"] and now["pos"] + frame["move"] < length <= now["pos"] + 6 and length - now["pos"] - frame["move"] <= 2:
                    yield "near miss", short + 2, start, end, start + 1
                    thrown = part[at - 1]
                    if thrown["kind"] == "dice" and len(thrown["dice"]) == 1 and not any(each["kind"] in ("power", "trip", "warp") for each in part):
                        yield "tense finish: just short", short + 2, start, end, start + 1
            elif frame["kind"] == "out" and frame["racer"] in [seat["idx"] for seat in view["lineup"] if seat["player"] == 0] and len(frames) - end > 20:
                yield "skip ahead after a knock-out", -abs(len(frames) - end - 90) / 10 - 50 * any(each["kind"] == "beast" for each in frames), start, len(frames), here
            elif frame["kind"] in ("out", "wildcard", "beast", "trade", "recast", "countdown", "skip"):
                yield frame["kind"], short, start, end, here


def play(seed):
    match = Recorded("Nobody", 1 + seed % 5, seed, draft=False, racers="both", tracks="both" if seed % 2 else "base")
    best = {}
    try:
        match._run()
    except Exception as error:  # noqa: BLE001
        return {}, f"seed {seed}: {error!r}"
    for number, view in enumerate(match.kept):
        for name, score, start, end, about in moments(view):
            if name not in best or score > best[name][0]:
                best[name] = (score, number, start, end, about)
    picked = {}
    for name, (score, number, start, end, about) in best.items():
        view = match.kept[number]
        frames = ([merged(view["frames"], start)] if start else []) + view["frames"][start:end]
        if name.startswith("skip ahead"):
            view = {**view, "status": "race_over", "pending": {"type": "continue"}}
        picked[name] = (score, {"seed": seed, "turn": start or None, "about": about, "view": {**view, "frames": frames, "frameCount": end}})
    return picked, None


if __name__ == "__main__":
    best, problems = {}, []
    with Pool(4) as pool:
        for picked, problem in pool.imap_unordered(play, range(int(sys.argv[2]) if len(sys.argv) > 2 else 400), chunksize=8):
            if problem:
                problems.append(problem)
            for name, (score, scene) in picked.items():
                if name not in best or (score, -scene["seed"]) > (best[name][0], -best[name][1]["seed"]):
                    best[name] = (score, scene)
    cards = {name: scene for name, (_, scene) in sorted(best.items())}
    # Each power is listed under the racer whose card it is.
    def title(name):
        if not name.startswith("power "):
            lead, _, card = name.partition("race: ")  # the racers that copy before the race are kept by card
            return f"~ {lead}race: {CAST[card]['name']}" if card in CAST else f"~ {name}"
        card = ability_card(name[6:])
        if not card:
            return "Shared · a power several racers use"
        same = [other for other in cards if other.startswith("power ") and ability_card(other[6:]) == card]
        return f"{CAST[card]['name']} · {CAST[card]['power']}{f' ({same.index(name) + 1})' if len(same) > 1 else ''}"
    titles = {name: title(name) for name in cards}
    out = Path(sys.argv[1])
    out.write_text(json.dumps({"titles": titles, "scenes": cards}, separators=(",", ":")))
    keys = ("name", "power", "summary", "details", "set")
    out.with_name("cast.json").write_text(json.dumps({racer: {key: entry[key] for key in keys} for racer, entry in CAST.items()}))
    out.with_name("wildcards.json").write_text(json.dumps(wildcard_list()))
    print(len(cards), "scenes;", len(problems), "problems", problems[:3])
    print(", ".join(cards))
