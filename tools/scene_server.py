"""The real game with the scene fixed, for browser tests and for looking at rare moments.

Set BEAST=1 to turn over the Loose Beast card early in every race, TRIPS=1 to fill the first
stretch with trip spaces, and FIRST=<card id> to put that racer in the person's hand.
Run from server/: BEAST=1 TRIPS=1 PYTHONPATH=../tools uv run uvicorn scene_server:app --port 8001
"""
import os
from derby import app as web, match as game
from magsim.engine.board import TripTile

FIRST = os.environ.get("FIRST")          # card id the person plays first
TRIPS = os.environ.get("TRIPS")
BEAST = os.environ.get("BEAST")
builders = dict(game.BOARD_DEFINITIONS)

def scene(build):
    def board():
        made = build()
        if BEAST:
            if made.twist_after_tile is None:
                made.twist_after_tile = 3
            else:
                made.twist_after_tile = min(made.twist_after_tile, 3)
            made.forced_twists = ["Alchemy Lab"]
        if TRIPS:
            for space in range(2, 12):
                if not made.static_features.get(space):
                    made.static_features[space] = [TripTile(None)]
        return made
    return board

game.BOARD_DEFINITIONS = {name: scene(build) for name, build in builders.items()}

class Fixed(game.Match):
    def _deal(self):
        super()._deal()
        if FIRST:
            hand = self.players[0].hand
            for player in self.players[1:]:
                if FIRST in player.hand:
                    player.hand[player.hand.index(FIRST)] = hand[0]
            if FIRST in hand:
                hand.remove(FIRST)
            else:
                hand.pop(0)
            hand.insert(0, FIRST)

web.Match = Fixed
app = web.app
