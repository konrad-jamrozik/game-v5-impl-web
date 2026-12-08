/**
 * SSIM: how the Shooting simulator asks the engine what it shows. Each function calls operations of
 * `session.combatSimulator` with the Shooting values and the controls, and holds no rule of its own: the ground is
 * built by `shootingGround`, the Tactical combat started and placed by `startTacticalCombat` and the Place input, the
 * Leans a select offers are those the Place input allows, and the Spread and the Hit chance are those of
 * `getAimSpreads` and `getShotPicture`.
 */
import {
  DIRECTIONS,
  SHOOTING_TARGET_TILE,
  aimTime,
  facingNearest,
  tileDistance,
  type CombatMap,
  type CombatSimulatorContent,
  type Direction,
  type Engine,
  type Facing,
  type ShotPicture,
  type ShotType,
  type TacticalCombatState,
  type TilePosition,
  type VoxelPoint,
  type WeaponHandling,
} from '../../engine/index.ts';
import type { ShootingControls, ShootingValues } from './options.ts';
import { PLACEMENT_SEED, sameTile, shootingSetup } from './shot.ts';

export type CombatSimulatorTools = Engine['session']['combatSimulator'];

/** The controls by which the two Combatants are placed. */
export type PlacementControls = Pick<
  ShootingControls,
  'skill' | 'shooterTile' | 'shooterKneeling' | 'shooterLean' | 'targetKneeling' | 'targetLean'
>;

/** The controls by which the Spread of the shooter is measured. */
export type AimControls = Pick<ShootingControls, 'skill' | 'shooterKneeling' | 'lastStep' | 'targetCrossing'>;

/** SSIM, Ground: the target faces south-east. */
export const TARGET_FACING: Facing = 'southEast';

/**
 * SSIM, Shooter and target: the Tactical combat in Placement with both Combatants placed as the controls say, the
 * Leans the Place input allows each on its Tile, and the Lean each was placed with, which is "None" where the Lean
 * the controls name is not allowed there; or the engine's message where it refuses.
 */
export type PlacedCombat =
  | {
      readonly ok: true;
      readonly state: TacticalCombatState;
      readonly shooter: string;
      readonly target: string;
      readonly shooterTile: TilePosition;
      readonly shooterLeans: readonly Direction[];
      readonly targetLeans: readonly Direction[];
      readonly shooterLean: Direction | null;
      readonly targetLean: Direction | null;
    }
  | { readonly ok: false; readonly message: string };

/** SSIM, Shooter and target: the Facing of a Combatant on `tile` that faces the target. */
export const facingTarget = (tile: TilePosition): Facing =>
  facingNearest(SHOOTING_TARGET_TILE.x - tile.x, SHOOTING_TARGET_TILE.y - tile.y);

/** The Place input of one Combatant, as the engine answers it. */
function placed(
  tools: CombatSimulatorTools,
  state: TacticalCombatState,
  combatant: string,
  tile: TilePosition,
  facing: Facing,
  kneeling: boolean,
  lean: Direction | null,
) {
  return tools.applyTacticalInput(state, { kind: 'place', combatant, tile, facing, kneeling, lean });
}

/**
 * SSIM, Shooter and target: starts the Tactical combat on `map` with the Shooting values `values`, and places the
 * target on its Tile and the shooter on the Tile of the controls, or on the Tile it starts on where the Place input
 * refuses that one, each with its Kneeling and Lean. No time passes: the Tactical combat stays in Placement.
 */
export function placedCombat(
  tools: CombatSimulatorTools,
  content: CombatSimulatorContent,
  map: CombatMap,
  values: ShootingValues,
  handling: WeaponHandling,
  controls: PlacementControls,
  opening: TilePosition,
  seed: string = PLACEMENT_SEED,
): PlacedCombat {
  const started = tools.startTacticalCombat(
    shootingSetup(content, map, values, handling.weapon, controls.skill, seed),
  );
  if (!started.ok) {
    return { ok: false, message: started.error.message };
  }
  let state = started.value;
  const shooter = state.combatants.find((item) => item.side === 'agents');
  const target = state.combatants.find((item) => item.side === 'enemies');
  if (shooter === undefined || target === undefined) {
    return { ok: false, message: 'The Tactical combat has no shooter or no target.' };
  }
  const leansOf = (id: string, tile: TilePosition, facing: Facing, kneeling: boolean): Direction[] =>
    DIRECTIONS.filter((lean) => placed(tools, state, id, tile, facing, kneeling, lean).ok);

  const targetTile = SHOOTING_TARGET_TILE;
  const targetLeans = leansOf(target.id, targetTile, TARGET_FACING, controls.targetKneeling);
  const targetLean =
    controls.targetLean !== null && targetLeans.includes(controls.targetLean) ? controls.targetLean : null;
  const targetPlaced = placed(
    tools,
    state,
    target.id,
    targetTile,
    TARGET_FACING,
    controls.targetKneeling,
    targetLean,
  );
  if (!targetPlaced.ok) {
    return { ok: false, message: targetPlaced.error.message };
  }
  state = targetPlaced.value;

  let shooterTile = controls.shooterTile;
  let upright = placed(tools, state, shooter.id, shooterTile, facingTarget(shooterTile), false, null);
  if (!upright.ok && !sameTile(shooterTile, opening)) {
    shooterTile = opening;
    upright = placed(tools, state, shooter.id, shooterTile, facingTarget(shooterTile), false, null);
  }
  if (!upright.ok) {
    return { ok: false, message: upright.error.message };
  }
  const facing = facingTarget(shooterTile);
  const shooterLeans = leansOf(shooter.id, shooterTile, facing, controls.shooterKneeling);
  const shooterLean =
    controls.shooterLean !== null && shooterLeans.includes(controls.shooterLean)
      ? controls.shooterLean
      : null;
  const shooterPlaced = placed(
    tools,
    state,
    shooter.id,
    shooterTile,
    facing,
    controls.shooterKneeling,
    shooterLean,
  );
  if (!shooterPlaced.ok) {
    return { ok: false, message: shooterPlaced.error.message };
  }
  return {
    ok: true,
    state: shooterPlaced.value,
    shooter: shooter.id,
    target: target.id,
    shooterTile,
    shooterLeans,
    targetLeans,
    shooterLean,
    targetLean,
  };
}

/** Whether the Place input puts the shooter on `tile`, i.e. whether the shooter may stand there. */
export function shooterMayStand(
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  tile: TilePosition,
): boolean {
  return combat.ok && placed(tools, combat.state, combat.shooter, tile, facingTarget(tile), false, null).ok;
}

/**
 * SSIM, Spread and Hit chance: the Spread of the first Fire of a Volley of the Shot type, as `getAimSpreads` gives it
 * after the Aim of that Shot type, for the shooter of the controls at `distance` Tiles from the target; or the engine's
 * message where it refuses.
 */
export function aimedSpread(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  handling: WeaponHandling,
  shotType: ShotType,
  controls: AimControls,
  distance: number,
): { readonly ok: true; readonly spread: number } | { readonly ok: false; readonly message: string } {
  const ticks = aimTime(values.parameters, handling, shotType);
  const result = tools.getAimSpreads(
    handling,
    values.parameters,
    {
      skill: controls.skill,
      kneeling: controls.shooterKneeling,
      lastStepType: controls.lastStep,
      targetSteps:
        controls.targetCrossing === null
          ? null
          : { stepType: controls.targetCrossing, distance: Math.max(1, distance) },
    },
    ticks,
  );
  if (!result.ok) {
    return { ok: false, message: result.error.message };
  }
  const spread = result.value.spreads[ticks];
  return spread === undefined
    ? { ok: false, message: 'The engine gave no Spread for the Aim of the Shot type.' }
    : { ok: true, spread };
}

/** The widest Spread `getShotPicture` is asked about, in degrees. */
const SPREAD_MOST = 90;

/** SSIM, Spread and Hit chance, Readout: where a shot of the Spread would end, as `getShotPicture` gives it. */
export function shotPictureOf(
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  spread: number,
  aimPoint: VoxelPoint | null,
): { readonly ok: true; readonly picture: ShotPicture } | { readonly ok: false; readonly message: string } {
  if (!combat.ok) {
    return { ok: false, message: combat.message };
  }
  const result = tools.getShotPicture(
    combat.state,
    combat.shooter,
    combat.target,
    [Math.min(SPREAD_MOST, Math.max(0, spread))],
    aimPoint,
  );
  return result.ok ? { ok: true, picture: result.value } : { ok: false, message: result.error.message };
}

/** SSIM, Shooter and target: the distance from the shooter on `tile` to the target, in Tiles. */
export const distanceToTarget = (tile: TilePosition): number => tileDistance(tile, SHOOTING_TARGET_TILE);
