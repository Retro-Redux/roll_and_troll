"""Shuffled boards: the same special spaces on every track, in new places.

A shuffle only says where each marked space moves to, so a track always keeps exactly the spaces it has.
Places are drawn at random until they pass the rules below, which were set by looking at the original tracks
(N, 2027-01-02: nothing silly, such as a row of portals or back arrows, or a portal that goes one space).
"""
from __future__ import annotations

import random
from typing import Any

from magsim.engine.board import Board, MoveDeltaTile, VictoryPointTile, WarpTile

# The space before the finish stays plain, as on the originals.
LAST_SPACE = 28
# The surprise moves at most this far from its usual space, either way.
SURPRISE_REACH = 3
# Every third of the track has something on it, and no third is crammed.
THIRDS = (range(1, 11), range(11, 21), range(21, 30))
PER_THIRD = (2, 5)
LONGEST_PLAIN_STRETCH = 6
# The longest row of special spaces, and how far apart two of the same kind are, at least.
LONGEST_ROW = 2
LONGEST_PORTAL_ROW = 3  # the original has portals on 22, 23 and 24
APART = {"trip": 4, "star": 6, "ahead": 3, "back": 4}
# How far one portal carries a racer, and all of a track's together (22 on the original).
PORTAL_JUMP = range(2, 8)
PORTAL_JUMPS_TOGETHER = range(18, 27)


def _kind(feature: Any) -> str:
    if isinstance(feature, MoveDeltaTile):
        return "ahead" if feature.delta > 0 else "back"
    if isinstance(feature, WarpTile):
        return "portal"
    return "star" if isinstance(feature, VictoryPointTile) else "trip"


def _spread_out(places: list[int], longest_row: int) -> bool:
    """`places` in order: no long row, no long empty stretch, and something in every third."""
    row = 1
    for before, after in zip(places, places[1:], strict=False):
        row = row + 1 if after == before + 1 else 1
        if row > longest_row or after - before - 1 > LONGEST_PLAIN_STRETCH:
            return False
    return (places[0] - 1 <= LONGEST_PLAIN_STRETCH and 29 - places[-1] <= LONGEST_PLAIN_STRETCH
            and all(PER_THIRD[0] <= sum(place in third for place in places) <= PER_THIRD[1] for third in THIRDS))


def _draw_portals(count: int, rng: random.Random) -> list[tuple[int, int]] | None:
    """That many pairs on free spaces, each the length of an allowed jump, or None when they did not fit."""
    free, pairs = set(range(1, LAST_SPACE + 1)), []
    for _ in range(count):
        one = rng.choice(sorted(free))
        other = one + rng.choice(PORTAL_JUMP)
        if other not in free:
            return None
        free -= {one, other}
        pairs.append((one, other))
    return pairs


def _portals_make_sense(pairs: list[tuple[int, int]]) -> bool:
    jumps = [other - one for one, other in pairs]
    if sum(jumps) not in PORTAL_JUMPS_TOGETHER:
        return False
    # Only one of the shortest jumps, and no two portals side by side that lead to two places side by side.
    return jumps.count(PORTAL_JUMP[0]) <= 1 and not any(
        {abs(a - c), abs(b - d)} == {1} for index, (a, b) in enumerate(pairs) for c, d in pairs[index + 1:])


def _spaces_make_sense(placed: dict[int, Any]) -> bool:
    by_kind: dict[str, list[int]] = {}
    for place, feature in sorted(placed.items()):
        by_kind.setdefault(_kind(feature), []).append(place)
        if isinstance(feature, MoveDeltaTile):
            # An arrow always leads to a plain space: never to another arrow, a trip or a star, nor off the track.
            lands = place + feature.delta
            if not 1 <= lands <= LAST_SPACE + 1 or lands in placed:
                return False
    return all(after - before >= APART[kind] for kind, places in by_kind.items()
               for before, after in zip(places, places[1:], strict=False))


def shuffle_plan(board: Board, rng: random.Random) -> dict[str, Any]:
    """Where everything on this track goes: {"spaces": {usual place: new place}, "surprise": space or None}."""
    usual = sorted(board.static_features)
    surprise = board.twist_after_tile
    plan: dict[str, Any] = {"spaces": {}, "surprise": None if surprise is None
                            else surprise + rng.randint(-SURPRISE_REACH, SURPRISE_REACH)}
    if not usual:
        return plan
    features = {place: board.static_features[place][0] for place in usual}
    pairs = [(place, feature.target) for place, feature in features.items()
             if isinstance(feature, WarpTile) and place < feature.target]
    while True:
        if pairs:
            drawn = _draw_portals(len(pairs), rng)
            if drawn is None or not _portals_make_sense(drawn):
                continue
            moved = {place: new for pair, to in zip(pairs, drawn, strict=True) for place, new in zip(pair, to, strict=True)}
        else:
            moved = dict(zip(usual, rng.sample(range(1, LAST_SPACE + 1), len(usual)), strict=True))
            if not _spaces_make_sense({moved[place]: feature for place, feature in features.items()}):
                continue
        if not _spread_out(sorted(moved.values()), LONGEST_PORTAL_ROW if pairs else LONGEST_ROW):
            continue
        return {**plan, "spaces": moved}


def lay_out(board: Board, plan: dict[str, Any]) -> Board:
    """Move a freshly made track's special spaces to where the plan puts them."""
    moved = plan["spaces"]
    for features in board.static_features.values():
        for feature in features:
            if isinstance(feature, WarpTile):
                feature.remap_positions(moved.__getitem__)
    board.static_features = dict(sorted((moved[place], features) for place, features in board.static_features.items()))
    if plan["surprise"] is not None:
        board.twist_after_tile = plan["surprise"]
    return board
