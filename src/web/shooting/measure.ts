/**
 * SSIM: how the Shooting simulator asks the engine what it shows. Each function calls operations of
 * `session.combatSimulator` with the Shooting values and the controls, and holds no rule of its own: the ground is
 * built by `shootingGround`, the Tactical combat started and placed by `startTacticalCombat` and the Place input, the
 * Leans a select offers are those the Place input allows, and the Firing cone and the Hit chance are those of
 * `getAimSpreads` and `getShotPicture`.
 */
import {
  DIRECTIONS,
  HIT_COUNTS_SHOTS_MAX,
  LEVEL_DEFAULT,
  SHOOTING_GROUND_SIZE,
  SHOT_PICTURE_SPREADS_MAX,
  VOLLEYS_SPAN_MAX,
  aimTime,
  FACINGS,
  facingNearest,
  facingStep,
  isFromHip,
  tileDistance,
  type CombatMap,
  type CombatSimulatorContent,
  type Direction,
  type Engine,
  type Facing,
  type AimShooter,
  type HitCounts,
  type ShotPicture,
  type ShotType,
  type TacticalCombatState,
  type TacticalInput,
  type TilePosition,
  type VoxelPoint,
  type WeaponHandling,
} from '../../engine/index.ts';
import type { FiredVolley } from './fire.ts';
import {
  SHOOTER_START_DISTANCE,
  shootingValuesOf,
  type ShootingControls,
  type ShootingEdits,
  type ShootingValues,
} from './options.ts';
import { PLACEMENT_SEED, sameTile, shootingSetup } from './shot.ts';

export type CombatSimulatorTools = Engine['session']['combatSimulator'];

/** The controls by which the Combatants are placed. */
export type PlacementControls = Pick<
  ShootingControls,
  | 'shootingLevel'
  | 'shooterTile'
  | 'shooterKneeling'
  | 'shooterLean'
  | 'targetTile'
  | 'targetFacing'
  | 'targetKneeling'
  | 'targetLean'
  | 'targetCrossing'
  | 'secondAgent'
  | 'secondKneeling'
  | 'secondTile'
>;

/** The controls by which the Firing cone of the shooter is measured. */
export type AimControls = Pick<
  ShootingControls,
  'shootingLevel' | 'shooterKneeling' | 'lastStep' | 'targetCrossing'
>;

/**
 * The Firing cone of a shot, in degrees, and that of the same shot by somebody whose Level factor is 1, at whose Aim point
 * everybody aims.
 */
export interface AimedSpread {
  readonly spread: number;
  readonly trained: number;
}

/**
 * SSIM, Shooter and target: the Tactical combat in Placement with the Combatants placed as the controls say, the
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
      readonly targetTile: TilePosition;
      /** The Facing the target was placed with. */
      readonly targetFacing: Facing;
      readonly shooterLeans: readonly Direction[];
      readonly targetLeans: readonly Direction[];
      readonly shooterLean: Direction | null;
      readonly targetLean: Direction | null;
      /**
       * The Second Agent, the Tile it stands on, and whether it stays next to the shooter rather than where it was
       * dragged; null while there is none.
       */
      readonly second: { readonly id: string; readonly tile: TilePosition; readonly follows: boolean } | null;
      /** The Place inputs that placed the Combatants, in their order, for Fire mode to make again. */
      readonly places: readonly TacticalInput[];
    }
  | { readonly ok: false; readonly message: string };

/** SSIM, Shooter and target: the Facing of a Combatant on `tile` that faces the target on `target`. */
export const facingTarget = (tile: TilePosition, target: TilePosition): Facing =>
  facingNearest(target.x - tile.x, target.y - tile.y);

/**
 * SSIM, Shooter and target, Target crossing: the Facing of a target on `target` that crosses the line from a shooter on
 * `shooter`, to the right of the shooter, i.e. the Facing nearest to the direction square to that line.
 */
export function crossingFacing(shooter: TilePosition, target: TilePosition): Facing {
  const dx = target.x - shooter.x;
  const dy = target.y - shooter.y;
  // Columns grow to the east and rows to the south, so the right of a shooter that looks along (dx, dy) is (-dy, dx).
  return facingNearest(-dy, dx);
}

/**
 * SSIM, Shooter and target, Target: the Facing of the target on `target` with the shooter on `shooter`: across the line
 * from the shooter while the target crosses it, else the Facing of the select, or the one toward the shooter.
 */
export function targetFacingOf(
  controls: Pick<PlacementControls, 'targetFacing' | 'targetCrossing'>,
  shooter: TilePosition,
  target: TilePosition,
): Facing {
  if (controls.targetCrossing !== null) {
    return crossingFacing(shooter, target);
  }
  return controls.targetFacing ?? facingTarget(target, shooter);
}

/**
 * SSIM, Shooter and target: the Tile the shooter stands on where the Place input refuses the one it had, e.g. once the
 * target was moved next to it: 20 Tiles south of the target, or 20 north where the ground ends sooner.
 */
export function shooterFallbackTile(target: TilePosition): TilePosition {
  const south = target.y + SHOOTER_START_DISTANCE;
  return { x: target.x, y: south < SHOOTING_GROUND_SIZE ? south : target.y - SHOOTER_START_DISTANCE };
}

/** The Place input of one Combatant. */
const placeInput = (
  combatant: string,
  tile: TilePosition,
  facing: Facing,
  kneeling: boolean,
  lean: Direction | null,
): TacticalInput => ({ kind: 'place', combatant, tile, facing, kneeling, lean });

/** The Place input of one Combatant, as the engine answers it. */
function placed(
  tools: Pick<CombatSimulatorTools, 'applyTacticalInput'>,
  state: TacticalCombatState,
  combatant: string,
  tile: TilePosition,
  facing: Facing,
  kneeling: boolean,
  lean: Direction | null,
) {
  return tools.applyTacticalInput(state, placeInput(combatant, tile, facing, kneeling, lean));
}

/**
 * SSIM, Shooter and target, Second Agent: the Tiles next to the shooter on `shooter`, the one toward the target on
 * `target` first, and the others by how far they turn from it.
 */
export function tilesNextTo(shooter: TilePosition, target: TilePosition): readonly TilePosition[] {
  const toward = FACINGS.indexOf(facingTarget(shooter, target));
  return [0, 1, -1, 2, -2, 3, -3, 4].map((turn) => {
    const step = facingStep(FACINGS[(toward + turn + FACINGS.length) % FACINGS.length] as Facing);
    return { x: shooter.x + step.x, y: shooter.y + step.y };
  });
}

/** The corners of the ground, on one of which the Second Agent stands until the shooter has its Tile. */
const CORNERS: readonly TilePosition[] = [
  { x: SHOOTING_GROUND_SIZE - 1, y: SHOOTING_GROUND_SIZE - 1 },
  { x: 0, y: SHOOTING_GROUND_SIZE - 1 },
  { x: SHOOTING_GROUND_SIZE - 1, y: 0 },
  { x: 0, y: 0 },
];

/**
 * SSIM, Shooter and target: starts the Tactical combat on `map`, which the ground built round the target's Tile of the
 * controls, with the Shooting values `values`, and places the target on its Tile and the shooter on the Tile of the
 * controls, or on its fallback Tile where the Place input refuses that one, each with its Kneeling and Lean, and the
 * Second Agent, where there is one, on the Tile it was dragged to, or next to the shooter where it was dragged to none
 * or the Place input refuses that one. No time passes: the Tactical combat stays in Placement.
 */
export function placedCombat(
  tools: CombatSimulatorTools,
  content: CombatSimulatorContent,
  map: CombatMap,
  values: ShootingValues,
  handling: WeaponHandling,
  controls: PlacementControls,
  seed: string = PLACEMENT_SEED,
): PlacedCombat {
  const started = tools.startTacticalCombat(
    shootingSetup(content, map, values, handling.weapon, controls.shootingLevel, controls.secondAgent, seed),
  );
  if (!started.ok) {
    return { ok: false, message: started.error.message };
  }
  let state = started.value;
  const [shooter, secondAgent] = state.combatants.filter((item) => item.side === 'agents');
  const target = state.combatants.find((item) => item.side === 'enemies');
  if (shooter === undefined || target === undefined) {
    return { ok: false, message: 'The Tactical combat has no shooter or no target.' };
  }
  const places: TacticalInput[] = [];
  if (secondAgent !== undefined) {
    // No two Combatants stand on one Tile, so the Second Agent first makes way for the shooter.
    for (const corner of CORNERS) {
      const aside = placeInput(secondAgent.id, corner, secondAgent.facing, false, null);
      const parked = sameTile(corner, controls.shooterTile) ? null : tools.applyTacticalInput(state, aside);
      if (parked?.ok === true) {
        state = parked.value;
        places.push(aside);
        break;
      }
    }
  }
  const leansOf = (id: string, tile: TilePosition, facing: Facing, kneeling: boolean): Direction[] =>
    DIRECTIONS.filter((lean) => placed(tools, state, id, tile, facing, kneeling, lean).ok);

  // The shooter keeps its Tile where it may still stand on it; the Starting areas of the two sides never share a Tile,
  // so where it may stand does not depend on where the target stands.
  const targetTile = controls.targetTile;
  const standing = (tile: TilePosition): boolean =>
    placed(tools, state, shooter.id, tile, facingTarget(tile, targetTile), false, null).ok;
  const fallback = shooterFallbackTile(targetTile);
  const shooterTile = standing(controls.shooterTile) ? controls.shooterTile : fallback;

  const targetFacing = targetFacingOf(controls, shooterTile, targetTile);
  const targetLeans = leansOf(target.id, targetTile, targetFacing, controls.targetKneeling);
  const targetLean =
    controls.targetLean !== null && targetLeans.includes(controls.targetLean) ? controls.targetLean : null;
  const targetPlaced = placed(
    tools,
    state,
    target.id,
    targetTile,
    targetFacing,
    controls.targetKneeling,
    targetLean,
  );
  if (!targetPlaced.ok) {
    return { ok: false, message: targetPlaced.error.message };
  }
  state = targetPlaced.value;

  const facing = facingTarget(shooterTile, targetTile);
  const upright = placed(tools, state, shooter.id, shooterTile, facing, false, null);
  if (!upright.ok) {
    return { ok: false, message: upright.error.message };
  }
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
  state = shooterPlaced.value;
  places.push(
    placeInput(target.id, targetTile, targetFacing, controls.targetKneeling, targetLean),
    placeInput(shooter.id, shooterTile, facing, controls.shooterKneeling, shooterLean),
  );
  let second: { id: string; tile: TilePosition; follows: boolean } | null = null;
  if (secondAgent !== undefined) {
    const dragged = controls.secondTile;
    const tiles = [...(dragged === null ? [] : [dragged]), ...tilesNextTo(shooterTile, targetTile)];
    for (const tile of tiles) {
      const input = placeInput(
        secondAgent.id,
        tile,
        facingTarget(tile, targetTile),
        controls.secondKneeling,
        null,
      );
      const stands = tools.applyTacticalInput(state, input);
      if (stands.ok) {
        state = stands.value;
        places.push(input);
        second = { id: secondAgent.id, tile, follows: tile !== dragged };
        break;
      }
    }
  }
  return {
    ok: true,
    state,
    shooter: shooter.id,
    target: target.id,
    shooterTile,
    targetTile,
    targetFacing,
    shooterLeans,
    targetLeans,
    shooterLean,
    targetLean,
    second,
    places,
  };
}

/**
 * SSIM, Charts: the Tactical combat with the shooter placed on `tile` in place of its own, facing the target, Kneeling
 * as it is and with its Lean where the Place input allows that Lean there; null where the shooter may not stand there.
 */
export function shooterPlacedAt(
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  tile: TilePosition,
  kneeling: boolean,
): TacticalCombatState | null {
  if (!combat.ok) {
    return null;
  }
  const facing = facingTarget(tile, combat.targetTile);
  const leaning =
    combat.shooterLean === null
      ? null
      : placed(tools, combat.state, combat.shooter, tile, facing, kneeling, combat.shooterLean);
  if (leaning?.ok === true) {
    return leaning.value;
  }
  const upright = placed(tools, combat.state, combat.shooter, tile, facing, kneeling, null);
  return upright.ok ? upright.value : null;
}

/** Whether the Place input puts an Agent of the screen on `tile`, i.e. whether it may stand there. */
function mayStand(
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  agent: string,
  tile: TilePosition,
): boolean {
  return (
    combat.ok &&
    placed(tools, combat.state, agent, tile, facingTarget(tile, combat.targetTile), false, null).ok
  );
}

/** Whether the shooter may stand on `tile`. A Second Agent that stays next to the shooter makes way for it. */
export const shooterMayStand = (
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  tile: TilePosition,
): boolean =>
  combat.ok &&
  ((combat.second?.follows === true && sameTile(tile, combat.second.tile)) ||
    mayStand(tools, combat, combat.shooter, tile));

/** Whether the Second Agent may stand on `tile`. */
export const secondMayStand = (
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  tile: TilePosition,
): boolean => combat.ok && combat.second !== null && mayStand(tools, combat, combat.second.id, tile);

/** The shooter of `getAimSpreads` and `getVolleys` that the controls describe, with its target `distance` Tiles away. */
export const aimShooterOf = (controls: AimControls, distance: number): AimShooter => ({
  shootingAccuracy: controls.shootingLevel,
  kneeling: controls.shooterKneeling,
  lastStepType: controls.lastStep,
  targetSteps:
    controls.targetCrossing === null
      ? null
      : { stepType: controls.targetCrossing, distance: Math.max(1, distance) },
});

/**
 * SSIM, Firing cone and Hit chance: the Firing cone of the first Fire of a Volley of the Shot type, as `getAimSpreads` gives it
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
): ({ readonly ok: true } & AimedSpread) | { readonly ok: false; readonly message: string } {
  const ticks = aimTime(values.parameters, handling, shotType);
  const result = tools.getAimSpreads(
    handling,
    values.parameters,
    aimShooterOf(controls, distance),
    ticks,
    isFromHip(shotType),
  );
  if (!result.ok) {
    return { ok: false, message: result.error.message };
  }
  const spread = result.value.spreads[ticks];
  const trained = result.value.trained[ticks];
  return spread === undefined || trained === undefined
    ? { ok: false, message: 'The engine gave no Firing cone for the Aim of the Shot type.' }
    : { ok: true, spread, trained };
}

/** The widest Firing cone `getShotPicture` is asked about, in degrees. */
const SPREAD_MOST = 90;
const withinMost = (spread: number): number => Math.min(SPREAD_MOST, Math.max(0, spread));

/**
 * SSIM, Firing cone and Hit chance, Readout: where a shot of the Firing cone would end, as `getShotPicture` gives it, from the hip
 * for a Hip shot.
 */
export function shotPictureOf(
  tools: CombatSimulatorTools,
  combat: PlacedCombat,
  { spread, trained }: AimedSpread,
  aimPoint: VoxelPoint | null,
  fromHip: boolean,
): { readonly ok: true; readonly picture: ShotPicture } | { readonly ok: false; readonly message: string } {
  if (!combat.ok) {
    return { ok: false, message: combat.message };
  }
  const result = tools.getShotPicture(
    combat.state,
    combat.shooter,
    combat.target,
    [withinMost(spread)],
    aimPoint,
    fromHip,
    [withinMost(trained)],
  );
  return result.ok ? { ok: true, picture: result.value } : { ok: false, message: result.error.message };
}

/** SSIM, Shooter and target: the distance from the shooter on `tile` to the target, in Tiles. */
export const distanceToTarget = (tile: TilePosition, target: TilePosition): number =>
  tileDistance(tile, target);

/**
 * The Hit chance of each of `shots` by its Firing cone, in thousandths, as `getShotPicture` gives it for the shooter and
 * the target of `state`, from the hip for Hip shots, asked in as few calls as it permits; null where the shooter sees
 * nothing of the target from there or the engine refuses.
 */
export function hitChancesOf(
  tools: CombatSimulatorTools,
  state: TacticalCombatState,
  shooter: string,
  target: string,
  shots: readonly AimedSpread[],
  aimPoint: VoxelPoint | null,
  fromHip: boolean,
): readonly number[] | null {
  const chances: number[] = [];
  for (let from = 0; from < shots.length; from += SHOT_PICTURE_SPREADS_MAX) {
    const part = shots.slice(from, from + SHOT_PICTURE_SPREADS_MAX);
    const result = tools.getShotPicture(
      state,
      shooter,
      target,
      part.map(({ spread }) => withinMost(spread)),
      aimPoint,
      fromHip,
      part.map(({ trained }) => withinMost(trained)),
    );
    if (!result.ok || result.value.ends.length !== part.length) {
      return null;
    }
    chances.push(...result.value.ends.map((ends) => ends.hitChance));
  }
  return chances;
}

/** The shooter by which the Shooting values are checked; what the engine checks of them does not depend on it. */
const CHECKING_SHOOTER: AimShooter = {
  shootingAccuracy: LEVEL_DEFAULT,
  kneeling: false,
  lastStepType: null,
  targetSteps: null,
};

/**
 * SSIM, Values, Edits: why the GDRs would not permit the Shooting values `values`, as the engine says when it reads them
 * as `startTacticalCombat` reads them; null where they are permitted.
 */
export function valuesProblem(tools: CombatSimulatorTools, values: ShootingValues): string | null {
  for (const handling of values.handlings) {
    const result = tools.getAimSpreads(handling, values.parameters, CHECKING_SHOOTER, 0);
    if (!result.ok) {
      return result.error.message;
    }
  }
  return null;
}

/**
 * SSIM, Values: the edits of `edits` whose values their GDR permits, so that the setting holds no other: the edits of
 * each Weapon handling are kept where the engine permits that Weapon handling with them, and the edits of the
 * TacticalCombatParameters where it permits them all.
 */
export function permittedEdits(
  tools: CombatSimulatorTools,
  base: ShootingValues,
  edits: ShootingEdits,
): ShootingEdits {
  const handlings = Object.fromEntries(
    Object.entries(edits.handlings).filter(([weapon, edit]) => {
      const values = shootingValuesOf(base, { handlings: { [weapon]: edit }, parameters: {} });
      const handling = values.handlings.find((item) => item.weapon === weapon);
      return (
        handling !== undefined &&
        valuesProblem(tools, { handlings: [handling], parameters: base.parameters }) === null
      );
    }),
  );
  const first = base.handlings[0];
  const parameters =
    first !== undefined &&
    valuesProblem(tools, {
      handlings: [first],
      parameters: shootingValuesOf(base, { handlings: {}, parameters: edits.parameters }).parameters,
    }) !== null
      ? {}
      : edits.parameters;
  return { handlings, parameters };
}

/** SSIM, Hit counts: the Hit counts of a Volley of the Shot type, from a lowered weapon and aiming again at once. */
export interface VolleyHitCounts {
  /** How many shots the Volley makes: its Fires times the `pellets` of the Weapon handling. */
  readonly shots: number;
  /** The first Volley from a lowered weapon. */
  readonly first: HitCounts;
  /** A Volley that aims again at once after another; null where `getVolleys` gives no second Volley. */
  readonly again: HitCounts | null;
}

/** How long `getVolleys` is asked about for the first two Volleys, in Ticks. */
const TWO_VOLLEYS_SPAN = 4000;

/**
 * SSIM, Hit counts: where a Volley of the Shot type makes more than one shot, the Hit counts of `getHitCounts` over the
 * Hit chances of its shots, as `getShotPicture` gives them for the Firing cones of the Fires of `getVolleys`, for the first
 * Volley from a lowered weapon and for the second of Volleys that aim again at once; null where a Volley makes one shot
 * or the shooter sees nothing of the target.
 */
export function volleyHitCounts(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  handling: WeaponHandling,
  shotType: ShotType,
  controls: AimControls,
  combat: PlacedCombat,
  aimPoint: VoxelPoint | null,
): VolleyHitCounts | null {
  const pellets = handling.pellets ?? 1;
  const shots = values.parameters.shotTypes[shotType].fires * pellets;
  if (!combat.ok || shots <= 1 || shots > HIT_COUNTS_SHOTS_MAX) {
    return null;
  }
  const shooter = aimShooterOf(controls, distanceToTarget(combat.shooterTile, combat.targetTile));
  const countsOf = (lowered: boolean, volley: number): HitCounts | null => {
    const result = tools.getVolleys(
      handling,
      values.parameters,
      shooter,
      shotType,
      Math.min(VOLLEYS_SPAN_MAX, TWO_VOLLEYS_SPAN),
      lowered,
    );
    if (!result.ok) {
      return null;
    }
    const fires = result.value.fires.filter((fire) => fire.volley === volley);
    if (fires.length === 0) {
      return null;
    }
    const chances = hitChancesOf(
      tools,
      combat.state,
      combat.shooter,
      combat.target,
      fires,
      aimPoint,
      isFromHip(shotType),
    );
    if (chances === null) {
      return null;
    }
    const counts = tools.getHitCounts(chances.flatMap((chance) => Array<number>(pellets).fill(chance)));
    return counts.ok ? counts.value : null;
  };
  const first = countsOf(true, 0);
  return first === null ? null : { shots, first, again: countsOf(false, 1) };
}

/**
 * SSIM, Fire mode, Observed: of the Volleys fired, the share that had each Hit count and at least each, from 0 to the
 * most shots of a Volley, against the share expected from the Hit chances that the Tactical log holds for those very
 * Fires: the mean over the Volleys of the Probabilities of `getHitCounts`, in thousandths.
 */
export interface Observed {
  readonly volleys: number;
  readonly shots: number;
  readonly exactly: readonly number[];
  readonly atLeast: readonly number[];
  readonly expectedExactly: readonly number[];
  readonly expectedAtLeast: readonly number[];
}

export function observedOf(tools: CombatSimulatorTools, volleys: readonly FiredVolley[]): Observed | null {
  if (volleys.length === 0) {
    return null;
  }
  const shots = Math.max(0, ...volleys.map((volley) => volley.shots.length));
  const zeros = () => Array<number>(shots + 1).fill(0);
  const exactly = zeros();
  const expectedExactly = zeros();
  const expectedAtLeast = zeros();
  for (const volley of volleys) {
    const hits = volley.shots.filter((shot) => shot.hit === 'target').length;
    exactly[hits] = (exactly[hits] ?? 0) + 1;
    const counts = tools.getHitCounts(volley.hitChances.slice(0, HIT_COUNTS_SHOTS_MAX));
    if (counts.ok) {
      counts.value.exactly.forEach((value, count) => {
        expectedExactly[count] = (expectedExactly[count] ?? 0) + value;
      });
      counts.value.atLeast.forEach((value, count) => {
        expectedAtLeast[count] = (expectedAtLeast[count] ?? 0) + value;
      });
    }
  }
  const share = (count: number) => count / volleys.length;
  const exactShares = exactly.map(share);
  return {
    volleys: volleys.length,
    shots,
    exactly: exactShares,
    atLeast: exactShares.map((_, count) => exactShares.slice(count).reduce((sum, value) => sum + value, 0)),
    expectedExactly: expectedExactly.map((value) => share(value) / 1000),
    expectedAtLeast: expectedAtLeast.map((value) => share(value) / 1000),
  };
}
