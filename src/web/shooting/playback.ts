/**
 * SSIM, Firing cone and Hit chance, Volley playback: one Volley of the Shot type from a lowered weapon, as `getVolleys` gives
 * it, played on the views of the Shooting simulator without any time of its Tactical combat passing. `getVolleys` gives
 * the Firing cone of each Tick, each Fire, and when the parts of the Volley begin; this module reads them at a time of the
 * playback, and draws the shooter's figure at that time as the Combat simulator V2 draws a figure that raises, aims,
 * fires, and recovers (CSIM2, Combatants on the Map view). It holds no rule.
 */
import {
  SHOT_PICTURE_SPREADS_MAX,
  TIME_UNIT,
  VOLLEYS_SPAN_MAX,
  carryOfShot,
  type ShotEnds,
  type ShotType,
  type TacticalCombatState,
  type VoxelPoint,
  type WeaponCarry,
  type WeaponHandling,
} from '../../engine/index.ts';
import type { ShotKind } from '../combat-replay.ts';
import { turnBetween, type FigurePose, type ScenePoint } from '../combat-v2/combat-view.ts';
import { muzzlePoint } from '../combat-v2/figure-rig.ts';
import type { ShotEffect } from '../combat-v2/shot-effects.ts';
import { aimShooterOf, type AimControls, type AimedSpread, type CombatSimulatorTools } from './measure.ts';
import type { ShootingValues } from './options.ts';

/** SSIM, Volley playback, Time bar: the parts of the time of a Volley, in their order. */
export const VOLLEY_PARTS = ['raise', 'aim', 'fires', 'recover'] as const;
export type VolleyPart = (typeof VOLLEY_PARTS)[number];
const VOLLEY_PART_NAMES: Readonly<Record<VolleyPart, string>> = {
  raise: 'Raise',
  aim: 'Aim',
  fires: 'Fires',
  recover: 'Recover',
};

/**
 * SSIM, Volley playback, Time bar: the name of a part of a Volley. A Cautious step is made with the weapon raised, so
 * before a Hip shot that follows one the weapon comes down to the hip: its first part is a Lower.
 */
export const volleyPartName = (play: VolleyPlay, part: VolleyPart): string =>
  part === 'raise' && play.from === 'raised' ? 'Lower' : VOLLEY_PART_NAMES[part];

/** One Volley as the playback plays it; every time is in Ticks from the start of its Raise. */
export interface VolleyPlay {
  /** The height of the weapon before the Raise, and that from which the Volley is fired. */
  readonly from: WeaponCarry;
  readonly to: WeaponCarry;
  /** When each part begins. */
  readonly starts: Readonly<Record<VolleyPart, number>>;
  /** When the Recover has taken effect: the last time of the playback. */
  readonly end: number;
  /** The Firing cone of a shot at each time from 0 to `end`. */
  readonly spreads: readonly AimedSpread[];
  /** Each Fire of the Volley: its time and the Firing cone of its shot. */
  readonly fires: readonly (AimedSpread & { readonly time: number })[];
}

/** How long `getVolleys` is asked about first, in Ticks; a Volley that lasts longer is asked about again. */
const FIRST_SPAN = 2000;

/**
 * SSIM, Volley playback: the first Volley of the Shot type from a lowered weapon, as `getVolleys` gives it for the
 * shooter of the controls at `distance` Tiles from the target; or the engine's message where it refuses.
 */
export function volleyPlayOf(
  tools: CombatSimulatorTools,
  values: ShootingValues,
  handling: WeaponHandling,
  shotType: ShotType,
  controls: AimControls,
  distance: number,
): { readonly ok: true; readonly play: VolleyPlay } | { readonly ok: false; readonly message: string } {
  const shooter = aimShooterOf(controls, distance);
  let span = FIRST_SPAN;
  for (;;) {
    const result = tools.getVolleys(handling, values.parameters, shooter, shotType, span, true);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    const { spreads, trained, fires, volleys } = result.value;
    const first = volleys[0];
    if (first === undefined || first.end > span) {
      if (span >= VOLLEYS_SPAN_MAX) {
        return { ok: false, message: 'The Volley lasts longer than getVolleys is asked about.' };
      }
      span = Math.min(VOLLEYS_SPAN_MAX, first?.end ?? VOLLEYS_SPAN_MAX);
      continue;
    }
    return {
      ok: true,
      play: {
        from: controls.lastStep === 'cautious' ? 'raised' : 'lowered',
        to: carryOfShot(shotType),
        starts: { raise: 0, aim: first.aim, fires: first.fires, recover: first.recover },
        end: first.end,
        spreads: spreads
          .slice(0, first.end + 1)
          .map((spread, time) => ({ spread, trained: trained[time] ?? spread })),
        fires: fires
          .filter((fire) => fire.volley === 0)
          .map((fire) => ({ time: fire.time, spread: fire.spread, trained: fire.trained })),
      },
    };
  }
}

/** The length of a part of the Volley, in Ticks. */
export function partLength(play: VolleyPlay, part: VolleyPart): number {
  const at = VOLLEY_PARTS.indexOf(part);
  const next = VOLLEY_PARTS[at + 1];
  return (next === undefined ? play.end : play.starts[next]) - play.starts[part];
}

/** The part of the Volley at a time; a time between two parts is in the later one. */
export function partAt(play: VolleyPlay, time: number): VolleyPart {
  let found: VolleyPart = 'raise';
  for (const part of VOLLEY_PARTS) {
    if (time >= play.starts[part] && partLength(play, part) > 0) {
      found = part;
    }
  }
  return found;
}

/** How far a part has come at a time, from 0 as it begins to 1 as it ends. */
function shareOf(play: VolleyPlay, part: VolleyPart, time: number): number {
  const length = partLength(play, part);
  return length <= 0 ? 1 : Math.min(1, Math.max(0, (time - play.starts[part]) / length));
}

/** The Tick of a time of the playback, within the Volley. */
const tickOf = (play: VolleyPlay, time: number): number => Math.min(play.end, Math.max(0, Math.floor(time)));

/**
 * SSIM, Volley playback, Views: the Firing cone shown at a time: in the Tick of a Fire the Firing cone of its shot, and in every
 * other Tick the Spread of the weapon times the Unsteadiness.
 */
export function spreadAt(play: VolleyPlay, time: number): number {
  const tick = tickOf(play, time);
  const fire = play.fires.find((item) => item.time === tick);
  return fire?.spread ?? play.spreads[tick]?.spread ?? 0;
}

/** SSIM, Sights view: the widest Firing cone that the playback shows, in degrees, to which the Sights view is fitted. */
export const widestSpread = (play: VolleyPlay): number =>
  Math.max(...[...play.spreads, ...play.fires].map(({ spread }) => spread));

/** SSIM, Volley playback, Time bar: the time of the first Fire, which the views show while nothing is played. */
export const firstFireTime = (play: VolleyPlay): number => play.fires[0]?.time ?? play.starts.fires;

/**
 * SSIM, Volley playback, Views: where a shot of each Firing cone that the playback shows would end, as `getShotPicture`
 * gives it, by the Firing cone; null where the shooter sees nothing of the target or the engine refuses. Each Firing cone is
 * asked once, in as few calls as `getShotPicture` permits.
 */
export function playEndsOf(
  tools: CombatSimulatorTools,
  state: TacticalCombatState,
  shooter: string,
  target: string,
  play: VolleyPlay,
  aimPoint: VoxelPoint | null,
): ReadonlyMap<number, ShotEnds> | null {
  // The Firing cone of each shot goes with that of somebody whose Level factor is 1, so the one tells the other.
  const trainedOf = new Map([...play.spreads, ...play.fires].map(({ spread, trained }) => [spread, trained]));
  const spreads = [...trainedOf.keys()];
  const ends = new Map<number, ShotEnds>();
  for (let from = 0; from < spreads.length; from += SHOT_PICTURE_SPREADS_MAX) {
    const part = spreads.slice(from, from + SHOT_PICTURE_SPREADS_MAX);
    const result = tools.getShotPicture(
      state,
      shooter,
      target,
      part.map((spread) => Math.min(SPREAD_MOST, spread)),
      aimPoint,
      play.to === 'atHip',
      part.map((spread) => Math.min(SPREAD_MOST, trainedOf.get(spread) ?? spread)),
    );
    if (!result.ok || !result.value.seesTarget || result.value.ends.length !== part.length) {
      return null;
    }
    part.forEach((spread, at) => {
      const end = result.value.ends[at];
      if (end !== undefined) {
        ends.set(spread, end);
      }
    });
  }
  return ends;
}

/** The widest Firing cone `getShotPicture` is asked about, in degrees. */
const SPREAD_MOST = 90;

/** SSIM, Volley playback, Time bar: a time in Ticks as Time Units with one decimal, e.g. "2.4". */
export const timeUnitsText = (ticks: number): string => (ticks / TIME_UNIT).toFixed(1);

/** The angle around the upright axis from the place of a figure toward a point, as the figure of a shooter turns. */
const turnToward = (pose: FigurePose, point: ScenePoint): number =>
  Math.atan2(point.x - (pose.x + 0.5), point.z - (pose.y + 0.5));

/** SSIM, Volley playback, Views: the height of the weapon at a time of the playback: over the Raise the one it comes from. */
export const carryAt = (play: VolleyPlay, time: number): WeaponCarry =>
  time >= play.starts.aim ? play.to : play.from;

/**
 * SSIM, Volley playback, Views: the shooter's figure at a time of the playback, as the Combat simulator V2 draws a
 * figure at that time of its Raise, its Aim, its Fires, and its Recover: it raises its weapon over the Raise, for a Hip
 * shot to the hip, turns to the Aim point over the Aim, holds it there through the Fires, and over the Recover its
 * weapon comes forward from the kick and it turns back. The Aim lines show the Firing cone of the time throughout, with their
 * fill and their half lines.
 */
export function playedPose(
  pose: FigurePose,
  play: VolleyPlay,
  time: number,
  aim: ScenePoint | null,
  spread: number,
): FigurePose {
  const part = partAt(play, time);
  const share = shareOf(play, part, time);
  const toward = aim === null ? pose.facing : turnToward(pose, aim);
  const facing =
    part === 'raise'
      ? pose.facing
      : part === 'aim'
        ? turnBetween(pose.facing, toward, share)
        : part === 'fires'
          ? toward
          : turnBetween(toward, pose.facing, share);
  // How much of the weapon is at a height: over the Raise it goes from the one to the other.
  const come = part === 'raise' ? share : 1;
  const heldAt = (height: WeaponCarry): number =>
    (play.from === height ? 1 - come : 0) + (play.to === height ? come : 0);
  return {
    ...pose,
    facing,
    raised: heldAt('raised'),
    hip: heldAt('atHip'),
    kick: part === 'recover' ? 1 - share : 0,
    aim: aim === null ? null : { target: aim, spread, fill: true, half: true },
  };
}

/**
 * SSIM, Volley playback, Views: the Fires made by a time of the playback, as the Combat simulator V2 draws a shot. No
 * rule says where a shot of the playback would end, so each flies to the Aim point, the middle of its Firing cone, and is
 * gone there, with no hit and no mark.
 */
export function playedShots(
  pose: FigurePose,
  play: VolleyPlay,
  time: number,
  aim: ScenePoint | null,
  shot: ShotKind,
  damage: number,
): ShotEffect[] {
  if (aim === null) {
    return [];
  }
  return play.fires
    .filter((fire) => fire.time <= time)
    .map((fire, index): ShotEffect => {
      return {
        firedAt: fire.time / TIME_UNIT,
        muzzle: muzzlePoint(playedPose(pose, play, fire.time, aim, fire.spread)),
        target: aim,
        shot,
        hit: false,
        stopped: false,
        first: true,
        damage,
        index,
        shooterId: pose.id,
        targetId: null,
        harm: null,
      };
    });
}
