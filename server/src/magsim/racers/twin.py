from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Self, override

from magsim.core.abilities import Ability, copied_racer_repr
from magsim.core.agent import (
    Agent,
    SelectionDecisionContext,
    SelectionDecisionMixin,
    SelectionInteractive,
)
from magsim.core.events import TurnStartEvent
from magsim.core.mixins import SetupPhaseMixin
from magsim.core.registry import RACER_ABILITIES
from magsim.core.types import RacerName, RacerStat
from magsim.racers import get_all_racer_stats

if TYPE_CHECKING:
    from magsim.core.events import (
        AbilityTriggeredEventOrSkipped,
        GameEvent,
    )
    from magsim.core.state import ActiveRacerState
    from magsim.core.types import AbilityName
    from magsim.engine.game_engine import GameEngine


@dataclass
class TwinCopyAbility(Ability, SetupPhaseMixin, SelectionDecisionMixin[RacerStat]):
    name: AbilityName = "TwinCopy"
    triggers: tuple[type[GameEvent], ...] = (TurnStartEvent,)

    copied_racer: RacerName | None = None

    def _copied_racer_repr(self, owner: ActiveRacerState) -> str:
        return copied_racer_repr(self, owner)

    @override
    def execute(
        self,
        event: GameEvent,
        owner: ActiveRacerState,
        engine: GameEngine,
        agent: Agent,
    ) -> AbilityTriggeredEventOrSkipped:
        if (
            isinstance(event, TurnStartEvent)
            and owner.idx == event.target_racer_idx
            and self.copied_racer is not None
        ):
            engine.log_info(
                f"{owner.repr} acts as {self._copied_racer_repr(owner)}.",
            )
        return "skip_trigger"

    def _copy_real_winner(
        self,
        engine: GameEngine,
        owner: ActiveRacerState,
        agent: Agent,
        earlier: list[RacerName],
    ) -> None:
        """Offer the winners of this match's earlier races. Not in the original magsim."""
        stats = get_all_racer_stats(engine.log_error)
        # A winner with no power during a race has nothing to copy.
        options = [
            stats.get(name) or RacerStat(name)
            for name in dict.fromkeys(earlier)
            if name != owner.name and RACER_ABILITIES.get(name)
        ]
        if not options:
            engine.log_info(f"{owner.repr} has no earlier winner to copy.")
            return
        picked = agent.make_selection_decision(
            engine,
            ctx=SelectionDecisionContext[SelectionInteractive[RacerStat], RacerStat](
                source=self,
                event=None,
                game_state=engine.state,
                source_racer_idx=owner.idx,
                options=options,
            ),
        )
        if picked is None:
            # "I can": the copy is optional.
            engine.log_info(f"{owner.repr} copies nobody.")
            return
        engine.log_info(f"{owner.repr} picked {picked.racer_name}!")
        self.copied_racer = picked.racer_name
        new_core = engine.instantiate_racer_abilities(picked.racer_name)
        new_core.append(self)
        engine.replace_core_abilities(owner.idx, new_core)

    @override
    def on_setup(
        self,
        engine: GameEngine,
        owner: ActiveRacerState,
        agent: Agent,
    ) -> None:
        # A host that plays whole matches names the racers that really won the earlier races.
        earlier = engine.state.earlier_winners
        if earlier is not None:
            self._copy_real_winner(engine, owner, agent, list(earlier))
            return

        draws = engine.draw_racers(k=15)

        # simulate past races
        winners: list[RacerStat] = []
        for i, racers in enumerate([draws[0:5], draws[5:10], draws[10:15]]):
            weights = [r.winrate for r in racers]
            winner: RacerStat = engine.rng.choices(
                population=racers,
                k=1,
                weights=weights if sum(weights) else None,
            )[0]
            participants = ", ".join(
                [
                    f"{r.racer_name} ({r.winrate * 100:.1f}% WR)"
                    for r in racers
                    if r.racer_name != winner.racer_name
                ],
            )
            engine.log_info(
                f"Race {i}: {winner.racer_name} ({winner.avg_vp:.2f} ØVP, {winner.winrate * 100:.1f}% WR) won the race against {participants}",
            )
            winners.append(winner)

        picked_racer = agent.make_selection_decision(
            engine,
            ctx=SelectionDecisionContext[
                SelectionInteractive[RacerStat],
                RacerStat,
            ](
                source=self,
                event=None,
                game_state=engine.state,
                source_racer_idx=owner.idx,
                options=winners,
            ),
        )
        if picked_racer is None:
            raise AssertionError(
                "Twin should always have a target to pick.",
            )

        engine.log_info(f"{owner.repr} picked {picked_racer.racer_name}!")
        self.copied_racer = picked_racer.racer_name
        engine.state.remove_racers([picked_racer.racer_name])

        # Instantiate fresh abilities
        new_core = engine.instantiate_racer_abilities(picked_racer.racer_name)
        # Keep Twin ability
        new_core.append(self)

        engine.replace_core_abilities(owner.idx, new_core)

    @override
    def get_baseline_selection_decision(
        self,
        engine: GameEngine,
        ctx: SelectionDecisionContext[Self, RacerStat],
    ) -> RacerStat | None:
        return max(ctx.options, key=lambda r: r.avg_vp)

    @override
    def get_auto_selection_decision(
        self,
        engine: GameEngine,
        ctx: SelectionDecisionContext[Self, RacerStat],
    ) -> RacerStat | None:
        return self.get_baseline_selection_decision(engine, ctx)
