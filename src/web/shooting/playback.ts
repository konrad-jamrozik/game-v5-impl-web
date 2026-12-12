/**
 * SSIM, Spread and Hit chance, Volley playback: one Volley of the Shot type from a lowered weapon, as `getVolleys` gives
 * it, played on the views of the Shooting simulator without any time of its Tactical combat passing. `getVolleys` gives
 * the Spread of each Tick, each Fire, and when the parts of the Volley begin; this module reads them at a time of the
 * playback, and draws the shooter's figure at that time as the Combat simulator V2 draws a figure that raises, aims,
 * fires, and recovers (CSIM2, Combatants on the Map view). It holds no rule.
 */
import {
  SHOT_PICTURE_SPREADS_MAX,
  TIME_UNIT,
  VOLLEYS_SPAN_MAX,
  type ShotEnds,
  type ShotType,
  type TacticalCombatState,
  type VoxelPoint,
  type WeaponHandling,
} from '../../engine/index.ts';
import type { ShotKind } from '../combat-replay.ts';
import { turnBetween, type FigurePose, type ScenePoint } from '../combat-v2/combat-view.ts';
import { muzzlePoint } from '../combat-v2/figure-rig.ts';
import type { ShotEffect } from '../combat-v2/shot-effects.ts';
import { aimShooterOf, type AimControls, type CombatSimulatorTools } from './measure.ts';
import type { ShootingValues } from './options.ts';

/** SSIM, Volley playback, Time bar: the parts of the time of a Volley, in their order. */
export const VOLLEY_PARTS = ['raise', 'aim', 'fires', 'recover'] as const;
export type VolleyPart = (typeof VOLLEY_PARTS)[number];
export const VOLLEY_PART_NAMES: Readonly<Record<VolleyPart, string>> = {
  raise: 'Raise',
  aim: 'Aim',
  fires: 'Fires',
  recover: 'Recover',
};

/** One Volley as the playback plays it; every time is in Ticks from the start of its Raise. */
export interface VolleyPlay {
  /** When each part begins. */
  readonly starts: Readonly<Record<VolleyPart, number>>;
  /** When the Recover has taken effect: the last time of the playback. */
  readonly end: number;
  /** The Spread of the weapon times the Unsteadiness of the shooter at each time from 0 to `end`, in degrees. */
  readonly spreads: readonly number[];
  /** Each Fire of the Volley: its time and the Spread of its shot, in degrees. */
  readonly fires: readonly { readonly time: number; readonly spread: number }[];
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
    const { spreads, fires, volleys } = result.value;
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
        starts: { raise: 0, aim: first.aim, fires: first.fires, recover: first.recover },
        end: first.end,
        spreads: spreads.slice(0, first.end + 1),
        fires: fires
          .filter((fire) => fire.volley === 0)
          .map((fire) => ({ time: fire.time, spread: fire.spread })),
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
 * SSIM, Volley playback, Views: the Spread shown at a time: in the Tick of a Fire the Spread of its shot, and in every
 * other Tick the Spread of the weapon times the Unsteadiness.
 */
export function spreadAt(play: VolleyPlay, time: number): number {
  const tick = tickOf(play, time);
  const fire = play.fires.find((item) => item.time === tick);
  return fire?.spread ?? play.spreads[tick] ?? 0;
}

/** SSIM, Volley playback, Time bar: the time of the first Fire, which the views show while nothing is played. */
export const firstFireTime = (play: VolleyPlay): number => play.fires[0]?.time ?? play.starts.fires;

/**
 * SSIM, Volley playback, Views: where a shot of each Spread that the playback shows would end, as `getShotPicture`
 * gives it, by the Spread; null where the shooter sees nothing of the target or the engine refuses. Each Spread is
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
  const spreads = [...new Set([...play.spreads, ...play.fires.map((fire) => fire.spread)])];
  const ends = new Map<number, ShotEnds>();
  for (let from = 0; from < spreads.length; from += SHOT_PICTURE_SPREADS_MAX) {
    const part = spreads.slice(from, from + SHOT_PICTURE_SPREADS_MAX);
    const result = tools.getShotPicture(
      state,
      shooter,
      target,
      part.map((spread) => Math.min(SPREAD_MOST, spread)),
      aimPoint,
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

/** The widest Spread `getShotPicture` is asked about, in degrees. */
const SPREAD_MOST = 90;

/** SSIM, Volley playback, Time bar: a time in Ticks as Time Units with one decimal, e.g. "2.4". */
export const timeUnitsText = (ticks: number): string => (ticks / TIME_UNIT).toFixed(1);

/** The angle around the upright axis from the place of a figure toward a point, as the figure of a shooter turns. */
const turnToward = (pose: FigurePose, point: ScenePoint): number =>
  Math.atan2(point.x - (pose.x + 0.5), point.z - (pose.y + 0.5));

/**
 * SSIM, Volley playback, Views: the shooter's figure at a time of the playback, as the Combat simulator V2 draws a
 * figure at that time of its Raise, its Aim, its Fires, and its Recover: it raises its weapon over the Raise, turns to
 * the Aim point over the Aim, holds it there through the Fires, and over the Recover its weapon comes forward from the
 * kick and it turns back. The Aim lines show the Spread of the time throughout, with their fill and their half lines.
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
  return {
    ...pose,
    facing,
    raised: part === 'raise' ? share : 1,
    kick: part === 'recover' ? 1 - share : 0,
    aim: aim === null ? null : { target: aim, spread, fill: true, half: true },
  };
}

/** How far ahead of the muzzle the shot of a Fire of the playback is drawn, in metres: only its flash is seen. */
const FLASH_REACH = 0.3;

/**
 * SSIM, Volley playback, Views: the Fires made by a time of the playback, as the Combat simulator V2 draws a shot,
 * with its flash and its smoke at the muzzle. No shot of the playback flies to where it would end, which no rule says.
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
      const muzzle = muzzlePoint(playedPose(pose, play, fire.time, aim, fire.spread));
      const way = { x: aim.x - muzzle.x, y: aim.y - muzzle.y, z: aim.z - muzzle.z };
      const length = Math.hypot(way.x, way.y, way.z) || 1;
      return {
        firedAt: fire.time / TIME_UNIT,
        muzzle,
        target: {
          x: muzzle.x + (way.x / length) * FLASH_REACH,
          y: muzzle.y + (way.y / length) * FLASH_REACH,
          z: muzzle.z + (way.z / length) * FLASH_REACH,
        },
        shot,
        hit: false,
        stopped: false,
        first: true,
        damage,
        index,
        shooterId: null,
        targetId: null,
        harm: null,
      };
    });
}
