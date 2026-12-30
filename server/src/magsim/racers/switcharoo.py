"""Switcharoo: trades which player controls which racer.

Not part of the original magsim: written for Roll & Troll. The engine itself does not
know about players, so the game around it says who controls whom (``engine.teams``) and
is told about each trade (``engine.on_control_swap``). Both are optional.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Self, override

from magsim.core.abilities import Ability
from magsim.core.agent import (
    SelectionDecisionContext,
    SelectionDecisionMixin,
    SelectionInteractive,
)
from magsim.core.events import (
    AbilityTriggeredEvent,
    AbilityTriggeredEventOrSkipped,
    GameEvent,
    TurnEndEvent,
)
from magsim.core.state import ActiveRacerState

if TYPE_CHECKING:
    from magsim.core.agent import Agent
    from magsim.core.types import AbilityName
    from magsim.engine.game_engine import GameEngine


@dataclass
class SwitcharooSwap(Ability, SelectionDecisionMixin[ActiveRacerState]):
    name: AbilityName = "SwitcharooSwap"
    triggers: tuple[type[GameEvent], ...] = (TurnEndEvent,)

    @override
    def execute(
        self,
        event: GameEvent,
        owner: ActiveRacerState,
        engine: GameEngine,
        agent: Agent,
    ) -> AbilityTriggeredEventOrSkipped:
        if not isinstance(event, TurnEndEvent) or engine.state.current_racer_idx != owner.idx:
            return "skip_trigger"

        teams: dict[int, int] = getattr(engine, "teams", None) or {}
        candidates = [
            r
            for r in engine.get_active_racers(except_racer_idx=owner.idx)
            if abs(r.position - owner.position) <= 1
            # Trading with a racer the same player already controls changes nothing.
            and (owner.idx not in teams or teams.get(r.idx) != teams[owner.idx])
        ]
        if not candidates:
            return "skip_trigger"

        target = agent.make_selection_decision(
            engine,
            ctx=SelectionDecisionContext[
                SelectionInteractive[ActiveRacerState],
                ActiveRacerState,
            ](
                source=self,
                event=event,
                game_state=engine.state,
                source_racer_idx=owner.idx,
                options=candidates,
            ),
        )
        if target is None:
            return "skip_trigger"

        engine.log_info(f"{owner.repr} trades places at the table with {target.repr} using {self.name}!")
        # Points belong to the player, not the racer, so they stay with their player.
        owner.victory_points, target.victory_points = target.victory_points, owner.victory_points
        owner.starting_vp, target.starting_vp = target.starting_vp, owner.starting_vp
        notify = getattr(engine, "on_control_swap", None)
        if notify is not None and engine.log_context.engine_level == 0:
            notify(owner.idx, target.idx)

        return AbilityTriggeredEvent(
            responsible_racer_idx=owner.idx,
            source=self.name,
            phase=event.phase,
            target_racer_idx=target.idx,
        )

    @override
    def get_auto_selection_decision(
        self,
        engine: GameEngine,
        ctx: SelectionDecisionContext[Self, ActiveRacerState],
    ) -> ActiveRacerState | None:
        if (me := engine.get_active_racer(ctx.source_racer_idx)) is None:
            return None
        # Take a racer that is ahead; keep this one otherwise.
        ahead = [r for r in ctx.options if r.position > me.position]
        return max(ahead, key=lambda r: r.position) if ahead else None
