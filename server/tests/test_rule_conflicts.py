"""What happens when powers and rules collide, pinned down case by case.

Each test sets up a moment on the track, fixes the dice, lets one turn run and checks the
outcome against the card text and fine print in cast.json. Racers are named by their card ids.
"""
from __future__ import annotations

from typing import Any

import pytest

from derby.cast import CAST
from magsim.core.agent import Agent
from magsim.core.state import GameRules
from magsim.engine.board import BOARD_DEFINITIONS
from magsim.engine.scenario import GameScenario, RacerConfig


class Chooses(Agent):
    """Answers a power's questions: yes or no for all of them, and a pick by card id, number or position."""

    def __init__(self, yes: bool = True, pick: Any = "first") -> None:
        self.yes, self.pick = yes, pick

    def make_boolean_decision(self, engine, ctx):  # noqa: ANN001, ANN201
        return self.yes

    def make_selection_decision(self, engine, ctx):  # noqa: ANN001, ANN201
        options = list(ctx.options)
        if self.pick is None or not options:
            return None
        if self.pick == "first":
            return options[0]
        for option in options:
            name = getattr(option, "name", None) or getattr(option, "racer_name", None)
            if option == self.pick or (name is not None and name == CAST.get(str(self.pick), {}).get("engine")):
                return option
        raise AssertionError(f"{self.pick} is not on offer: {options}")


def track(*racers: tuple[Any, ...], dice: list[int], board: str = "Standard", rewards: tuple[int, int] = (4, 2),
          wildcard: str | None = None) -> GameScenario:
    """Racers as (card id, space) or (card id, space, agent); a card id of "plain" is a racer with no power."""
    configs = []
    for idx, (card, space, *rest) in enumerate(racers):
        plain = card == "plain"
        configs.append(RacerConfig(idx, "Centaur" if plain else CAST[card]["engine"], abilities=set() if plain else None,
                                   start_pos=space, agent=rest[0] if rest else Chooses()))
    made = BOARD_DEFINITIONS[board]()
    if wildcard:
        made.forced_twists.append(wildcard)
    game = GameScenario(configs, dice_rolls=dice, board=made, rules=GameRules(winner_vp=rewards), seed=0)
    for idx, (card, *_rest) in enumerate(racers):
        if card == "plain":  # the scenario gives every racer its own power, so take it away again
            game.engine.replace_core_abilities(idx, [])
    return game


def spaces(game: GameScenario) -> list[int | None]:
    return [racer.position for racer in game.state.racers]


# --- tripping ---------------------------------------------------------------------------------

def test_a_tripped_racer_skips_its_main_move_but_its_power_still_works() -> None:
    # Matchmaker lies tripped; a pair forms elsewhere, so it still moves 2. Then its own turn has no roll.
    game = track(("plain", 3), ("romantic", 10), ("plain", 5), dice=[2, 6])
    game.get_racer(1).tripped = True
    game.run_turn()
    assert spaces(game) == [5, 12, 5]
    game.run_turn()
    assert spaces(game)[1] == 12 and not game.get_racer(1).tripped


def test_a_trip_does_not_cut_the_move_short() -> None:
    game = track(("plain", 3), ("banana", 5), dice=[4])
    game.run_turn()
    assert spaces(game)[0] == 7 and game.get_racer(0).tripped


def test_stopping_on_puddle_or_starting_on_it_is_not_passing() -> None:
    game = track(("plain", 3), ("banana", 5), dice=[2, 1, 3])
    game.run_turn()  # stops on its space
    game.run_turn()  # Puddle moves on to 6
    game.run_turn()  # from 5 to 8, passing it
    assert not game.get_racer(1).tripped and game.get_racer(0).tripped


def test_bramble_trips_whoever_stops_on_it_and_whoever_it_stops_on() -> None:
    game = track(("plain", 3), ("baba_yaga", 5), ("plain", 7), dice=[2, 2])
    game.run_turn()
    assert game.get_racer(0).tripped
    game.run_turn()
    assert game.get_racer(2).tripped and not game.get_racer(1).tripped


def test_magnet_pulling_bramble_onto_its_space_trips_magnet() -> None:
    game = track(("hypnotist", 4, Chooses(pick="baba_yaga")), ("baba_yaga", 9), dice=[3])
    game.run_turn()
    # It trips at once, so the main move that should follow is lost.
    assert spaces(game) == [4, 4] and game.get_racer(0).tripped


def test_knuckles_can_call_a_showdown_with_bramble_and_trips_anyway() -> None:
    game = track(("duelist", 3), ("baba_yaga", 5), dice=[2, 6, 1])
    game.run_turn()
    assert game.get_racer(0).tripped
    assert spaces(game) == [7, 5]  # arrived on 5, won the showdown 6 to 1, moved 2


# --- sharing a space --------------------------------------------------------------------------

def test_boulder_puts_arrivals_on_the_space_behind_it_except_on_start() -> None:
    game = track(("plain", 3), ("huge_baby", 5), ("plain", 0), dice=[2])
    game.run_turn()
    assert spaces(game) == [4, 5, 0]
    start = track(("plain", 0), ("huge_baby", 0), dice=[3])
    assert spaces(start) == [0, 0]


def test_boulder_stopping_on_others_pushes_them_back() -> None:
    game = track(("huge_baby", 3), ("plain", 5), ("plain", 5), dice=[2])
    game.run_turn()
    assert spaces(game) == [5, 4, 4]


def test_boulder_pulled_onto_bonfires_space_pushes_everyone_there_back() -> None:
    game = track(("party_animal", 5), ("huge_baby", 6), ("plain", 5), dice=[1])
    game.run_turn()
    # Boulder steps back onto 5: Bonfire and the other racer are put on 4. Bonfire then rolls 1 alone.
    assert game.get_racer(1).position == 5
    assert game.get_racer(2).position == 4
    assert game.get_racer(0).position != 5


def test_a_pair_forming_moves_matchmaker_and_three_on_a_space_does_not() -> None:
    pair = track(("plain", 3), ("plain", 5), ("romantic", 10), dice=[2])
    pair.run_turn()
    assert spaces(pair)[2] == 12
    crowd = track(("plain", 3), ("plain", 5), ("plain", 5), ("romantic", 10), dice=[2])
    crowd.run_turn()
    assert spaces(crowd)[3] == 10


def test_pothole_swallows_one_racer_but_not_two() -> None:
    one = track(("mouth", 3), ("plain", 5), ("plain", 9), dice=[2])
    one.run_turn()
    assert one.get_racer(1).eliminated and one.state.race_active
    two = track(("mouth", 3), ("plain", 5), ("plain", 5), dice=[2])
    two.run_turn()
    assert not two.get_racer(1).eliminated and not two.get_racer(2).eliminated


def test_the_last_racer_left_takes_the_open_place_and_the_race_ends() -> None:
    game = track(("mouth", 3), ("plain", 5), dice=[2])
    game.run_turn()
    assert not game.state.race_active
    assert game.get_racer(0).finish_position == 1 and game.get_racer(0).victory_points == 4
    assert game.get_racer(1).finish_position is None and game.get_racer(1).victory_points == 0


# --- the number rolled and the distance moved --------------------------------------------------

def test_molasses_slows_the_move_but_a_rolled_six_is_still_a_six_for_valet() -> None:
    game = track(("plain", 0), ("gunk", 0), ("lackey", 3), dice=[6])
    game.run_turn()
    assert spaces(game) == [5, 0, 5]


def test_metronomes_five_is_a_main_move_so_molasses_and_lantern_change_it() -> None:
    game = track(("legs", 2, Chooses(yes=True)), ("gunk", 9), ("coach", 2), dice=[1])
    game.run_turn()
    assert spaces(game)[0] == 2 + 5 - 1 + 1


def test_a_one_gives_snail_its_step_then_cutter_the_next_turn_and_the_roller_stays() -> None:
    game = track(("plain", 4), ("inchworm", 6), ("plain", 0), ("skipper", 9), dice=[1])
    game.run_turn()
    assert spaces(game) == [4, 7, 0, 9]
    assert game.state.current_racer_idx == 3


def test_after_cutters_extra_turn_play_goes_on_to_its_left() -> None:
    game = track(("plain", 4), ("plain", 6), ("skipper", 9), ("plain", 0), dice=[1, 4])
    game.run_turn()
    assert game.state.current_racer_idx == 2
    game.run_turn()
    assert game.state.current_racer_idx == 3


def test_oracle_takes_another_turn_when_it_calls_its_roll() -> None:
    game = track(("genius", 4, Chooses(pick=3)), ("plain", 0), dice=[3, 2])
    game.run_turn()
    assert spaces(game)[0] == 7 and game.state.current_racer_idx == 0
    game.run_turn()
    assert spaces(game)[0] == 9 and game.state.current_racer_idx == 1


def test_a_reroll_makes_the_first_number_count_for_nothing() -> None:
    # Clover rolls a 6, rerolls into a 2: Valet never reacts to the 6 that was thrown away.
    game = track(("magician", 0, Chooses(yes=True)), ("lackey", 5), dice=[6, 2, 2])
    game.run_turn()
    assert spaces(game)[1] == 5


def test_bookie_steps_before_the_racer_that_rerolled_moves() -> None:
    game = track(("plain", 0, Chooses(yes=True)), ("dicemonger", 3), dice=[1, 3])
    game.run_turn()
    # Bookie is on 4 when the roller arrives on 3, so they do not share a space.
    assert spaces(game) == [3, 4]


def test_firecracker_decides_after_the_roll_finishes_the_move_and_then_trips() -> None:
    game = track(("rocket_scientist", 2, Chooses(yes=True)), ("plain", 0), dice=[4])
    game.run_turn()
    assert spaces(game)[0] == 10 and game.get_racer(0).tripped


def test_jinx_turns_the_whole_changed_move_around_and_two_turnarounds_cancel() -> None:
    back = track(("plain", 10), ("le_saboteur", 0), ("gunk", 0), dice=[3])
    back.run_turn()
    assert spaces(back)[0] == 8
    # Boomerang out in front already moves backwards; Jinx turns it forwards again.
    both = track(("blunderdog", 10), ("le_saboteur", 0), dice=[3])
    both.run_turn()
    assert spaces(both)[0] == 13


def test_boomerang_triples_only_while_last_and_only_forwards() -> None:
    last = track(("blunderdog", 2), ("plain", 5), dice=[2])
    last.run_turn()
    assert spaces(last)[0] == 8
    ahead = track(("blunderdog", 9), ("plain", 5), dice=[2])
    ahead.run_turn()
    assert spaces(ahead)[0] == 7


def test_comet_burns_out_on_the_number_rolled_not_on_the_total() -> None:
    six = track(("icarus", 2), ("plain", 0), ("plain", 0), dice=[6])
    six.run_turn()
    assert six.get_racer(0).eliminated
    three = track(("icarus", 2), ("plain", 0), ("plain", 0), dice=[3])
    three.run_turn()
    assert spaces(three)[0] == 8 and not three.get_racer(0).eliminated


def test_chaperone_has_a_six_rolled_again_which_saves_comet() -> None:
    game = track(("icarus", 2), ("party_pooper", 5), ("plain", 0), dice=[6, 4])
    game.run_turn()
    assert spaces(game) == [9, 6, 0] and not game.get_racer(0).eliminated


def test_card_sharks_set_die_is_not_a_roll() -> None:
    # It sets a 6 next to Valet and Comet-style watchers: nobody reacts, because nothing was rolled.
    game = track(("cheatah", 2, Chooses(pick=6)), ("lackey", 5), dice=[1])
    game.engine.on_guess = lambda owner: 1  # a wrong guess, so the 6 stands
    game.run_turn()
    assert spaces(game) == [8, 5]


def test_disco_ball_turns_every_roll_near_it_into_a_one_even_with_stuck_dice() -> None:
    game = track(("plain", 4), ("stunner", 5), dice=[5])
    game.run_turn()
    assert spaces(game)[0] == 5


# --- finishing ---------------------------------------------------------------------------------

def test_referee_stops_any_move_that_would_overshoot_the_finish() -> None:
    game = track(("plain", 28), ("stickler", 0), ("plain", 29), dice=[5, 3, 1])
    game.run_turn()
    assert spaces(game)[0] == 28
    game.run_turn()
    game.run_turn()
    assert game.get_racer(2).finish_position == 1  # exact count


def test_referee_also_stops_a_showdown_win_on_the_last_space() -> None:
    game = track(("duelist", 27), ("plain", 29), ("stickler", 0), dice=[2, 6, 1])
    game.run_turn()
    assert spaces(game)[0] == 29 and game.get_racer(0).finish_position is None


def test_hitchhiker_can_ride_across_the_finish_line() -> None:
    game = track(("plain", 27), ("suckerfish", 27, Chooses(yes=True)), ("plain", 0), dice=[5])
    game.run_turn()
    assert game.get_racer(0).finish_position == 1 and game.get_racer(1).finish_position == 2
    assert not game.state.race_active


def test_pickpocket_knocks_out_the_first_across_the_line_and_takes_its_power() -> None:
    game = track(("coach", 28), ("doppelgangster", 3), ("plain", 0), dice=[4])
    game.run_turn()
    first = game.get_racer(0)
    assert first.eliminated and first.finish_position is None and first.victory_points == 0
    assert "CoachAura" in game.get_racer(1).abilities
    assert game.state.race_active and not any(racer.finished for racer in game.state.racers)


def test_rain_cloud_calls_the_race_off_and_hammock_still_scores() -> None:
    game = track(("spoilsport", 2), ("gloth", 9), ("plain", 14), dice=[3])
    game.run_turn()
    assert not game.state.race_active
    assert [racer.victory_points for racer in game.state.racers] == [3, 3, 0]
    assert all(racer.finish_position is None for racer in game.state.racers)


# --- faults found by the pairing sweep, each kept fixed here -------------------------------------

def test_a_racer_that_finished_on_its_own_extra_turn_roll_gets_no_more_turns() -> None:
    game = track(("skipper", 29), ("plain", 0), ("plain", 0), dice=[1, 4])
    game.run_turn()
    assert game.get_racer(0).finish_position == 1
    assert game.state.current_racer_idx == 1
    oracle = track(("genius", 27, Chooses(pick=3)), ("plain", 0), ("plain", 0), dice=[3, 4])
    oracle.run_turn()
    assert oracle.get_racer(0).finish_position == 1 and oracle.state.current_racer_idx == 1


def test_a_computer_knuckles_can_weigh_a_racer_that_has_no_record() -> None:
    from magsim.ai.smart_agent import SmartAgent  # noqa: PLC0415

    game = track(("duelist", 3, SmartAgent()), ("switcharoo", 5, Chooses(pick=None)), ("plain", 20), dice=[2, 5, 1])
    game.run_turn()  # used to stop the match: it could not compare itself with Swap Meet
    assert spaces(game)[0] in (5, 7)


def test_two_lanterns_each_hand_out_their_own_bonus_and_take_only_their_own_back() -> None:
    game = track(("coach", 0), ("understudy", 0, Chooses(pick="coach")), ("plain", 0), dice=[2, 2, 2])
    lantern, parrot, other = game.state.racers
    bonus = lambda racer: sorted(m.owner_idx for m in racer.modifiers if m.name == "CoachBoost")  # noqa: E731
    assert bonus(lantern) == bonus(parrot) == bonus(other) == [0, 1]
    game.run_turn()  # Lantern: 2 + 2 = 4, away from the others
    assert spaces(game)[0] == 4
    assert bonus(lantern) == [0] and bonus(parrot) == [1] and bonus(other) == [1]


def test_silver_spoon_does_not_keep_the_start_bonus_it_walked_away_from() -> None:
    game = track(("nepo_baby", 0), ("coach", 0), dice=[3])
    assert spaces(game) == [12, 0]
    game.run_turn()
    assert spaces(game)[0] == 15


def test_kite_goes_by_where_it_began_its_turn() -> None:
    game = track(("blimp", 14), ("plain", 0), dice=[2])
    game.run_turn()
    assert spaces(game)[0] == 19
    late = track(("blimp", 15), ("plain", 0), dice=[2])
    late.run_turn()
    assert spaces(late)[0] == 16


def test_seer_may_call_its_own_win_and_then_takes_both_awards() -> None:
    game = track(("mastermind", 27, Chooses(pick="mastermind")), ("plain", 0), ("plain", 0), dice=[5])
    game.run_turn()
    seer = game.get_racer(0)
    assert seer.finish_position == 1 and seer.victory_points == 6 and not game.state.race_active
    assert all(racer.finish_position is None for racer in game.state.racers[1:])


def test_two_seers_who_both_called_it_do_not_both_take_second() -> None:
    game = track(("plain", 0), ("mastermind", 0, Chooses(pick="first")),
                 ("understudy", 0, Chooses(pick="first")), dice=[3, 3, 3, 6, 6, 6, 6, 6, 6, 6, 6, 6])
    for _ in range(40):
        if not game.state.race_active:
            break
        game.run_turn()
    assert sorted(racer.finish_position or 0 for racer in game.state.racers) == [0, 1, 2]
    assert sum(racer.victory_points for racer in game.state.racers) == 6


@pytest.mark.parametrize(("winners", "power"), [([], set()), (["Hare"], {"HareHubris"}), (["ReRunner"], set())])
def test_stunt_double_copies_a_racer_that_really_won_an_earlier_race(winners: list[str], power: set[str]) -> None:
    import random  # noqa: PLC0415

    from magsim.core.state import GameState, LogContext, RacerState  # noqa: PLC0415
    from magsim.engine import ENGINE_ID_COUNTER  # noqa: PLC0415
    from magsim.engine.game_engine import GameEngine  # noqa: PLC0415

    state = GameState([RacerState(0, "Twin"), RacerState(1, "Centaur")], board=BOARD_DEFINITIONS["Standard"](),
                      earlier_winners=winners)
    engine = GameEngine(state, random.Random(1), verbose=False,
                        log_context=LogContext(engine_id=next(ENGINE_ID_COUNTER), engine_level=0, parent_engine_id=None))
    assert engine.get_racer(0).abilities - {"TwinCopy"} == power


# --- the second set ------------------------------------------------------------------------------

def test_static_switches_off_powers_ahead_of_it_at_once_and_hands_them_back_behind_it() -> None:
    game = track(("hare", 3), ("null", 5), ("plain", 0), dice=[1, 6])
    game.run_turn()  # 1 + 2 = 3: level with Static, so the power stays
    assert spaces(game)[0] == 6 or "HareHubris" in game.get_racer(0).abilities
    ahead = track(("hare", 3), ("null", 5), ("plain", 9), dice=[2, 6])
    ahead.run_turn()  # 2 + 2 = 4, onto 7: ahead of Static now
    assert spaces(ahead)[0] == 7 and not ahead.get_racer(0).abilities
    ahead.run_turn()  # Static moves 6 to 11 and is in front again
    assert "HareHubris" in ahead.get_racer(0).abilities


def test_a_racer_passing_static_keeps_its_full_move_but_not_its_power() -> None:
    # Puddle is ahead of Static and switched off, so passing it trips nobody.
    game = track(("plain", 3), ("null", 5), ("banana", 7), dice=[6])
    game.run_turn()
    assert spaces(game)[0] == 9 and not game.get_racer(0).tripped


def test_lasso_brings_everyone_at_once_so_stopping_together_sets_nothing_off() -> None:
    """Its fine print: they all arrive at the same moment. Bramble used to trip Lasso itself, Matchmaker
    moved, and a lone Pothole pulled onto Lasso swallowed it."""
    game = track(("kraken", 6, Chooses(yes=True)), ("baba_yaga", 2), ("romantic", 20), ("hotel", 11), dice=[2])
    for racer in game.state.racers:
        racer.victory_points = 2
    game.run_turn()
    assert spaces(game) == [8, 6, 6, 6]
    assert all(racer.tripped for racer in game.state.racers[1:]) and not game.get_racer(0).tripped
    assert [racer.victory_points for racer in game.state.racers] == [2, 2, 2, 2]  # no toll either
    alone = track(("kraken", 6, Chooses(yes=True)), ("mouth", 11), dice=[2])
    alone.run_turn()
    assert not alone.get_racer(0).eliminated and spaces(alone) == [8, 6]


def test_sled_trips_when_passed_then_rolls_double_and_gets_up() -> None:
    game = track(("plain", 3), ("penguin", 5), dice=[4, 3])
    game.run_turn()
    assert game.get_racer(1).tripped
    game.run_turn()
    assert spaces(game)[1] == 11 and not game.get_racer(1).tripped


def test_paper_plane_scores_one_point_however_many_it_passes() -> None:
    game = track(("streaker", 3), ("plain", 4), ("plain", 5), dice=[4])
    game.run_turn()
    assert game.get_racer(0).victory_points == 1


def test_toll_booth_takes_a_point_or_trips_the_racer_who_has_none() -> None:
    game = track(("plain", 3), ("plain", 3), ("hotel", 5), dice=[2, 2])
    game.get_racer(0).victory_points = 2
    game.run_turn()
    game.run_turn()
    assert [racer.victory_points for racer in game.state.racers] == [1, 0, 1]
    assert not game.get_racer(0).tripped and game.get_racer(1).tripped


def test_full_moon_changes_before_the_move_so_that_move_already_knocks_racers_out() -> None:
    game = track(("bite_mark", 3), ("plain", 4), ("plain", 5), ("plain", 20), dice=[2])
    game.run_turn()
    assert game.get_racer(1).eliminated and not game.get_racer(2).eliminated  # stopping on a space is safe


def test_the_steed_goes_to_whoever_stops_on_its_riders_space() -> None:
    game = track(("hog_knight", 0), ("plain", 3), ("plain", 20), dice=[1, 2, 1, 1, 1])
    steed = lambda idx: any(m.name == "HogKnightHog" for m in game.get_racer(idx).modifiers)  # noqa: E731
    game.run_turn()  # 1 + 2 = 3, onto the other racer's space: Jockey keeps its steed
    assert spaces(game)[0] == 3 and steed(0)
    game.run_turn()  # that racer leaves
    game.run_turn()
    game.run_turn()  # Jockey: 1 + 2
    game.run_turn()  # the racer on 5 rolls 1 and stops on Jockey's space
    assert spaces(game)[:2] == [6, 6] and steed(1) and not steed(0)


def test_daredevil_makes_one_move_with_the_total_and_loses_it_all_on_a_lower_roll() -> None:
    good = track(("show_off", 0, Chooses(yes=True)), ("plain", 0), dice=[2, 4, 6])
    good.run_turn()
    assert spaces(good)[0] == 12  # after a 6 there is nothing higher, so it stops
    bust = track(("show_off", 0, Chooses(yes=True)), ("plain", 0), dice=[4, 4])
    bust.run_turn()
    assert spaces(bust)[0] == 0


def test_high_roller_does_not_move_when_all_six_dice_differ() -> None:
    game = track(("mr_dice_guy", 0), ("plain", 0), dice=[1, 2, 3, 4, 5, 6])
    game.run_turn()
    assert spaces(game)[0] == 0
    pair = track(("mr_dice_guy", 0, Chooses(pick=5)), ("plain", 0), dice=[1, 5, 3, 4, 5, 6])
    pair.run_turn()
    assert spaces(pair)[0] == 5


def test_cricket_takes_another_turn_when_it_ends_one_space_behind_someone() -> None:
    game = track(("hopfrog", 2), ("plain", 5), ("plain", 5), dice=[2, 4])
    game.run_turn()
    assert game.state.current_racer_idx == 0
    game.run_turn()
    assert game.state.current_racer_idx == 1


def test_pit_crew_helps_the_next_racer_and_scores_when_it_wins() -> None:
    game = track(("stepdad", 0), ("plain", 26), ("plain", 0), dice=[1, 3])
    game.run_turn()
    game.run_turn()
    assert game.get_racer(1).finish_position == 1  # 3 + 2 crosses the line
    assert game.get_racer(0).victory_points == 3


def test_dragster_adds_its_players_points_and_is_out_when_too_far_ahead() -> None:
    game = track(("speed_demon", 2), ("plain", 1), ("plain", 0), dice=[2, 1, 1])
    game.get_racer(0).victory_points = 3
    game.run_turn()
    assert spaces(game)[0] == 7
    game.run_turn()
    game.run_turn()
    game.run_turn()  # it starts this turn 5 ahead of everyone
    assert game.get_racer(0).eliminated


def test_yo_yo_snaps_back_to_start_on_a_six_and_pays_a_chip() -> None:
    game = track(("sisyphus", 9), ("plain", 0), dice=[6])
    assert game.get_racer(0).victory_points == 4
    game.run_turn()
    assert spaces(game)[0] == 0 and game.get_racer(0).victory_points == 3


def test_underdog_takes_a_chip_only_when_alone_in_last() -> None:
    alone = track(("lovable_loser", 0), ("plain", 3), dice=[1])
    alone.run_turn()
    assert alone.get_racer(0).victory_points == 1
    tied = track(("lovable_loser", 0), ("plain", 0), dice=[1])
    tied.run_turn()
    assert tied.get_racer(0).victory_points == 0


def test_gremlin_moves_when_a_tripped_racer_ends_its_turn_where_it_began() -> None:
    game = track(("plain", 4), ("heckler", 9), dice=[3])
    game.get_racer(0).tripped = True
    game.run_turn()
    assert spaces(game) == [4, 11]


# --- surprise cards ------------------------------------------------------------------------------

def card(name: str, *racers: tuple[Any, ...], dice: list[int]) -> GameScenario:
    return track(*racers, dice=dice, board="TwistyTwirl", wildcard=name)


def test_only_the_first_racer_past_the_mark_turns_a_card_over() -> None:
    game = card("Bonkbug", ("plain", 12), ("plain", 12), dice=[2, 2])
    game.run_turn()
    game.run_turn()
    assert game.state.board.twists == ["Bonkbug"]


def test_pep_talk_moves_everyone_tied_for_last() -> None:
    game = card("Roast Chicken", ("plain", 12), ("plain", 3), ("plain", 3), dice=[2])
    game.run_turn()
    assert spaces(game) == [14, 10, 10]


def test_trapdoor_takes_the_racer_that_turned_it_over() -> None:
    game = card("Time Imp", ("plain", 12), ("plain", 3), ("plain", 3), dice=[2])
    game.run_turn()
    assert game.get_racer(0).eliminated and game.state.race_active


def test_rubber_wall_bounces_a_racer_off_the_last_two_spaces() -> None:
    game = card("Bonkbug", ("plain", 12), ("plain", 26), dice=[2, 3])
    game.run_turn()
    game.run_turn()
    assert spaces(game)[1] == 24


def test_fresh_start_warps_everyone_to_space_one_and_adds_three_to_main_moves() -> None:
    game = card("Conveyor Belt", ("plain", 12), ("plain", 20), dice=[2, 2])
    game.run_turn()
    assert spaces(game) == [1, 1]
    game.run_turn()
    assert spaces(game)[1] == 6


def test_speed_trap_knocks_out_a_racer_whose_main_move_is_six_or_more() -> None:
    game = card("Scrying Pool", ("plain", 12), ("hare", 3), ("plain", 20), dice=[2, 4])
    game.run_turn()
    game.run_turn()  # 4 + 2 is a move of 6
    assert game.get_racer(1).eliminated


def test_stuck_dice_fix_each_racers_number_but_disco_ball_still_makes_it_a_one() -> None:
    game = card("Randomness Ceased", ("plain", 12), ("stunner", 2), ("plain", 8), dice=[2, 5, 5, 5])
    game.run_turn()  # everyone is stuck on 5
    game.run_turn()  # Disco Ball moves 5, to 7
    game.run_turn()  # the racer on 8 now stands next to it: a 1 after all
    assert spaces(game) == [14, 7, 9]


def test_flip_side_finishes_racers_left_on_start_in_turn_order() -> None:
    game = card("Mirror World", ("plain", 0), ("plain", 12), ("plain", 0), ("plain", 0), dice=[4, 2])
    game.run_turn()  # first racer leaves Start
    game.run_turn()  # second turns the card over; the track flips when its turn ends
    assert not game.state.race_active
    assert game.get_racer(2).finish_position == 1 and game.get_racer(3).finish_position == 2


def test_encore_races_the_top_two_again_and_the_winner_takes_both_awards() -> None:
    game = card("Season Finale", ("plain", 12), ("plain", 27), ("plain", 3), dice=[6, 6, 1, 6, 1, 6])
    for _ in range(6):
        game.run_turn()  # card, first home, third racer; then two more rounds until the second is home
    state = game.state
    assert state.race_number == 2 and state.race_active and spaces(game)[:2] == [15, 15]
    assert state.racers[2].sidelined and state.racers[0].victory_points == state.racers[1].victory_points == 0
    for _ in range(12):
        if not state.race_active:
            break
        game.run_turn()
    assert sorted(racer.victory_points for racer in state.racers) == [0, 0, 6]


def test_the_loose_beast_knocks_out_racers_it_runs_past_and_spares_the_space_it_stops_on() -> None:
    game = card("Alchemy Lab", ("plain", 12), ("plain", 2), ("plain", 4), ("plain", 20), dice=[2, 4])
    game.run_turn()  # the Beast sets off from Start and rolls 4: past space 2, onto space 4
    assert game.get_racer(1).eliminated and not game.get_racer(2).eliminated


# --- loops ---------------------------------------------------------------------------------------

def test_a_loop_that_pays_a_point_per_lap_runs_once_and_stops() -> None:
    """Three racers that step whenever a power is used chase each other round the arrows of Tangle Trail,
    over a star space. It used to run until the engine gave up, paying 60 to 85 points in one turn."""
    from rules_harness import run_race  # noqa: PLC0415

    report = run_race(("penguin", "copycat", "understudy", "scoocher", "overtaker"), "WildWilds", 2915,
                      points=(6, 3, 0, 1, 1))
    assert report.loops is None
    assert max(report.gained) <= 12


def test_a_showdown_that_always_lands_back_on_the_same_space_ends() -> None:
    game = track(("duelist", 22), ("plain", 22), ("plain", 0), dice=[6, 1, 6, 1, 6, 1, 6, 1, 3], board="WildWilds")
    game.state.current_racer_idx = 2
    game.run_turn()  # nothing to do with them; then Knuckles' own turn starts with showdowns
    game.run_turn()
    assert game.engine.bug_reason is None


# --- N's rulings of 2026-12-30 -------------------------------------------------------------------

def test_a_pair_arriving_together_counts_twice_for_matchmaker_as_its_fine_print_says() -> None:
    # Pep Talk moves both back markers 7 onto the same space: each one's arrival makes a pair.
    game = card("Roast Chicken", ("plain", 12), ("plain", 3), ("plain", 3), ("romantic", 20), dice=[2])
    game.run_turn()
    assert spaces(game) == [14, 10, 10, 24]


def test_racers_crossing_the_line_together_place_in_turn_order_from_the_racer_on_turn() -> None:
    from magsim.core.events import MoveData, Phase  # noqa: PLC0415
    from magsim.engine.movement import push_simultaneous_move  # noqa: PLC0415

    game = track(("plain", 27), ("plain", 0), ("plain", 27), dice=[1])
    game.state.current_racer_idx = 1
    push_simultaneous_move(game.engine, [MoveData(moving_racer_idx=0, distance=6), MoveData(moving_racer_idx=2, distance=6)], Phase.REACTION, source="System", emit_ability_triggered="never",
                           responsible_racer_idx=1)
    game.run_turn()
    assert game.get_racer(2).finish_position == 1 and game.get_racer(0).finish_position == 2
