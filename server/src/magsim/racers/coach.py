from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, override

from magsim.core.abilities import Ability
from magsim.core.events import (
    AbilityTriggeredEvent,
    GameEvent,
    MoveDistanceQuery,
    Phase,
    PostMoveEvent,
    PostWarpEvent,
)
from magsim.core.mixins import (
    LifecycleManagedMixin,
    PositionAuraMixin,
    RollModificationMixin,
)
from magsim.core.modifiers import RacerModifier
from magsim.engine.abilities import (
    add_racer_modifier,
    remove_racer_modifier,
)

if TYPE_CHECKING:
    from magsim.core.agent import Agent
    from magsim.core.state import ActiveRacerState
    from magsim.core.types import AbilityName, ModifierName
    from magsim.engine.game_engine import GameEngine


@dataclass
class CoachBoost(RacerModifier, RollModificationMixin):
    name: AbilityName | ModifierName = "CoachBoost"

    @override
    def modify_roll(
        self,
        query: MoveDistanceQuery,
        owner_idx: int | None,
        engine: GameEngine,
        rolling_racer_idx: int,
    ) -> list[AbilityTriggeredEvent]:
        if owner_idx is None:
            msg = f"owner_idx should never be None for {self.name}"
            raise ValueError(msg)

        query.modifiers.append(1)
        query.modifier_sources.append((self.name, 1))

        return [
            AbilityTriggeredEvent(
                owner_idx,
                self.name,
                phase=Phase.ROLL_WINDOW,
                target_racer_idx=rolling_racer_idx,
            ),
        ]


@dataclass
class CoachAura(Ability, LifecycleManagedMixin, PositionAuraMixin):
    name: AbilityName = "CoachAura"
    triggers: tuple[type[GameEvent], ...] = (PostMoveEvent, PostWarpEvent)

    def _update_aura(self, engine: GameEngine, owner: ActiveRacerState) -> bool:
        """Give this Coach's boost to exactly the racers on its space. Returns True if anything changed.

        Only this Coach's own boost is touched: a second racer with the same power (a copy)
        keeps handing out its own.
        """
        mine = CoachBoost(owner_idx=owner.idx)
        changed = False
        for racer in engine.state.racers:
            has = mine in racer.modifiers
            should = racer.active and racer.position == owner.position
            if has and not should:
                remove_racer_modifier(engine, racer.idx, mine)
                changed = True
            elif should and not has:
                add_racer_modifier(engine, racer.idx, mine)
                changed = True
        return changed

    @override
    def resync(self, engine: GameEngine, owner_idx: int) -> bool:
        if (owner := engine.get_active_racer(owner_idx)) is None:
            return False
        return self._update_aura(engine, owner)

    @override
    def on_gain(self, engine: GameEngine, owner_idx: int) -> None:
        if (owner := engine.get_active_racer(owner_idx)) is None:
            return
        CoachAura._update_aura(self, engine, owner)

    @override
    def on_loss(self, engine: GameEngine, owner_idx: int) -> None:
        # Remove this Coach's boost from everyone; another Coach's boost stays.
        mine = CoachBoost(owner_idx=owner_idx)
        for racer in engine.state.racers:
            remove_racer_modifier(engine, racer.idx, mine)

    @override
    def execute(
        self,
        event: GameEvent,
        owner: ActiveRacerState,
        engine: GameEngine,
        agent: Agent,
    ):
        if not isinstance(event, (PostMoveEvent, PostWarpEvent)):
            return "skip_trigger"
        # A copy that was dropped while this event was being handed round no longer acts.
        if not any(ability is self for ability in owner.active_abilities):
            return "skip_trigger"

        # check if owner (Coach) moved
        # or another racer landed on his space
        # or another racer moved away from his space
        if (
            event.target_racer_idx == owner.idx
            or owner.position == event.start_tile
            or owner.position == event.end_tile
        ):
            self._update_aura(engine, owner)
        return "skip_trigger"
