/** CSIM, Sight, Firing cone, and MSCR: the shot of the selected Combatant whose Firing cone is drawn. */
import { useMemo } from 'react';
import {
  SHOT_PICTURE_SPREAD_MOST,
  aimTargetOf,
  isFromHip,
  type Engine,
  type ShotType,
  type TacticalBody,
  type TacticalCombatState,
} from '../../../engine/index.ts';
import {
  shotTypeInForce,
  spreadConeTarget,
  type SpreadConeShot,
} from '../../tactical-combat/combat-model.ts';

export function useFiringCone(on: {
  readonly tools: Engine['session']['combatSimulator'];
  /**
   * The planned state, so that a running fight asks for the shot a few times a second; null while neither the Firing cone
   * nor the PoV view is on, or the selected Combatant is not Able to fight.
   */
  readonly state: TacticalCombatState | null;
  readonly actorId: string | null;
  /** The body of the selected Combatant in the state that is drawn. */
  readonly actorBody: TacticalBody | null;
  readonly hoveredId: string | null;
  readonly shotType: ShotType;
}): { readonly cone: SpreadConeShot | null; readonly isAiming: boolean } {
  const { tools, state: coneState, actorId, actorBody, hoveredId, shotType } = on;
  const coneActor =
    coneState === null || actorId === null
      ? null
      : (coneState.combatants.find((item) => item.id === actorId) ?? null);
  const coneAimsAt = coneActor === null ? null : aimTargetOf(coneActor);
  // From an Aim to its Recover the weapon stays at the hip for a Hip shot and raised for every other.
  const coneCarry = coneActor?.carry ?? null;
  // Aiming: the Combatant it aims at, the Aim point of that Aim, and the Firing cone that a Fire would give a shot in this
  // Tick, from `getTacticalBodies`, with the Hit chance of that Firing cone at that Aim point.
  const aimingCone = useMemo((): SpreadConeShot | null => {
    if (coneState === null || actorId === null || coneAimsAt === null) {
      return null;
    }
    const held = tools.getTacticalBodies(coneState);
    const body = held.ok ? held.value.find((item) => item.combatant === actorId) : undefined;
    if (body === undefined || body.aimPoint === null || body.spread === null) {
      return null;
    }
    const picture = tools.getShotPicture(
      coneState,
      actorId,
      coneAimsAt,
      [Math.min(body.spread, SHOT_PICTURE_SPREAD_MOST)],
      body.aimPoint,
      coneCarry === 'atHip',
    );
    const ends = picture.ok ? picture.value.ends[0] : undefined;
    return ends === undefined
      ? null
      : {
          combatant: actorId,
          fromHip: coneCarry === 'atHip',
          aimPoint: body.aimPoint,
          spread: body.spread,
          hitChance: ends.hitChance,
        };
  }, [tools, coneState, actorId, coneAimsAt, coneCarry]);
  // Not aiming: the shots it would have from its own Tile, from `getTacticalShots`.
  const coneShots = useMemo(() => {
    if (coneState === null || coneActor === null || coneAimsAt !== null) {
      return null;
    }
    const result = tools.getTacticalShots(coneState, coneActor.id, coneActor.tile);
    return result.ok ? result.value : null;
  }, [tools, coneState, coneActor, coneAimsAt]);
  const coneHovered =
    coneState === null || hoveredId === null
      ? null
      : (coneState.combatants.find((item) => item.id === hoveredId) ?? null);
  const coneTarget =
    coneState === null || coneActor === null || coneShots === null
      ? null
      : spreadConeTarget(coneState, coneActor, coneHovered, coneShots);
  const coneShotType = shotTypeInForce(coneActor, shotType);
  // Where it has no Line of fire to that Combatant, it has no shot at it, and no cone is drawn.
  const coneFire =
    coneShots?.find((shot) => shot.target === coneTarget && shot.shotType === coneShotType)?.fires[0] ?? null;
  const notAimingCone = useMemo((): SpreadConeShot | null => {
    if (coneState === null || actorId === null || coneTarget === null || coneFire === null) {
      return null;
    }
    // The Aim point of a shot of that Shot type with the Firing cone of that Fire.
    const fromHip = isFromHip(coneShotType);
    const picture = tools.getShotPicture(
      coneState,
      actorId,
      coneTarget,
      [Math.min(coneFire.spread, SHOT_PICTURE_SPREAD_MOST)],
      null,
      fromHip,
    );
    const ends = picture.ok ? picture.value.ends[0] : undefined;
    return ends === undefined
      ? null
      : {
          combatant: actorId,
          fromHip,
          aimPoint: ends.aimPoint,
          spread: coneFire.spread,
          hitChance: coneFire.hitChance,
        };
  }, [tools, coneState, actorId, coneTarget, coneFire, coneShotType]);
  // Aiming: the Aim point and the Firing cone follow every state drawn, so that the cone narrows as the Aim does, and the Hit
  // chance the planned state.
  const cone =
    coneAimsAt === null
      ? notAimingCone
      : aimingCone === null || actorBody === null || actorBody.aimPoint === null || actorBody.spread === null
        ? null
        : { ...aimingCone, aimPoint: actorBody.aimPoint, spread: actorBody.spread };
  return { cone, isAiming: coneAimsAt !== null };
}
