/**
 * CSIM2, PoV view: what the PoV view decides without drawing: whom it can show and why not, where its camera stands and
 * looks, how that camera comes round, and what of a Tactical combat it draws. Every rule of shooting is the engine's:
 * the Aim point and the Firing cone come from `getTacticalBodies`.
 */
import {
  SIDE_NAMES,
  weaponPoint,
  UPRIGHT,
  type TacticalBody,
  type TacticalCombatState,
  type TacticalCombatant,
} from '../../engine/index.ts';
import { ableToFight, conditionLine } from './combat-model.ts';
import {
  scenePointOfVoxels,
  turnBetween,
  type CombatView,
  type FigurePose,
  type ScenePoint,
} from './combat-view.ts';
import { isOpponentShown, type KnowledgeChoice } from './known-view.ts';
import type { SightsCamera } from './map-scene.ts';

/** CSIM2, PoV view: how many degrees it shows from its top edge to its bottom edge: during an Aim, and otherwise. */
export const POV_AIMING = 20;
export const POV_LOOKING = 60;

/** CSIM2, PoV view: the mouse wheel zooms it in up to this many times; each notch of it zooms by this factor. */
const POV_ZOOM_MOST = 8;
const POV_ZOOM_STEP = 1.25;

/** How long the look of the camera takes to come half of the way to where it goes, in milliseconds. */
const POV_HALF_WAY = 45;
/** The camera is there once each of its angles is this near, in radians, and what it shows this near, in degrees. */
const POV_THERE = 0.0005;
const POV_THERE_DEGREES = 0.02;

const RADIANS = Math.PI / 180;
const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;

/** The height of the Weapon voxel of a Combatant that stands with its weapon raised, over the floor, in metres. */
const WEAPON_HEIGHT = scenePointOfVoxels(weaponPoint({ x: 0, y: 0 }, UPRIGHT, 'north', false)).y;

/**
 * CSIM2, PoV view: how its camera looks at one moment: the way it looks, as an angle around the upright axis, as
 * `facingTurn` gives it, and one up from level, both in radians; and how many degrees it shows from its top edge to its
 * bottom edge. With it goes the Firing cone over the Aim point, in degrees, or null outside an Aim.
 */
export interface PovLook {
  readonly turn: number;
  readonly rise: number;
  readonly high: number;
  readonly spread: number | null;
}

/**
 * CSIM2, PoV view: the point its camera stands at: the Weapon voxel of the Combatant with their weapon raised, wherever
 * their figure is drawn over a Step, going down over a Kneel, and bent out over a Lean out. There are their eyes too:
 * they look over their weapon while that is raised, and make a Hip shot from below their eyes.
 */
export function povEye(pose: FigurePose): ScenePoint {
  return {
    x: pose.x + 0.5 + (pose.lean?.x ?? 0),
    y: WEAPON_HEIGHT - pose.kneel,
    z: pose.y + 0.5 + (pose.lean?.z ?? 0),
  };
}

/**
 * CSIM2, PoV view: how its camera looks: from the start of an Aim to the end of the Recover at the Aim point that
 * `body` holds, and otherwise the way the figure of the Combatant is turned, level and wide.
 */
export function povLook(pose: FigurePose, body: TacticalBody | null): PovLook {
  const aimPoint = body?.aimPoint ?? null;
  if (aimPoint === null || body === null) {
    return { turn: pose.facing, rise: 0, high: POV_LOOKING, spread: null };
  }
  const eye = povEye(pose);
  const aim = scenePointOfVoxels(aimPoint);
  const x = aim.x - eye.x;
  const z = aim.z - eye.z;
  return {
    turn: x === 0 && z === 0 ? pose.facing : Math.atan2(x, z),
    rise: Math.atan2(aim.y - eye.y, Math.hypot(x, z)),
    high: POV_AIMING,
    spread: body.spread,
  };
}

/** CSIM2, PoV view: what it shows of a Tactical combat at one moment. */
export interface PovShown {
  /** The Combatant, so that the camera of another one starts where that one looks. */
  readonly combatant: string;
  readonly combat: CombatView;
  readonly eye: ScenePoint;
  readonly look: PovLook;
  /** Aim circles: during an Aim the Firing cones of its start and of its first Fire, in degrees; null outside one. */
  readonly aim: TacticalBody['aim'];
}

/**
 * CSIM2, PoV view, and SSIM, Sights view: what is seen of a Tactical combat from `eye`, the Weapon voxel of a
 * Combatant: everything but the figure of the Combatant. Its own shots are seen to leave its Weapon voxel, as the rules
 * have them leave it, for a Hip shot the lower one, and not the muzzle of a figure that is not drawn.
 */
export function seenFrom(view: CombatView, combatant: string, eye: ScenePoint): CombatView {
  return {
    ...view,
    figures: view.figures.filter((figure) => figure.id !== combatant),
    shots: view.shots.map((shot) =>
      shot.shooterId === combatant ? { ...shot, muzzle: shot.hip ?? eye } : shot,
    ),
    eye,
  };
}

/**
 * CSIM2, PoV view: what it shows of the Tactical combat `known`, i.e. of what `combatViewAt` draws of it by what the
 * side of the Combatant knows. Null where the figure of the Combatant is not among those of `known`.
 */
export function povOf(known: CombatView, combatant: string, body: TacticalBody | null): PovShown | null {
  const pose = known.figures.find((figure) => figure.id === combatant);
  if (pose === undefined) {
    return null;
  }
  const eye = povEye(pose);
  return {
    combatant,
    combat: seenFrom(known, combatant, eye),
    eye,
    look: povLook(pose, body),
    aim: body?.aim ?? null,
  };
}

/**
 * How the camera looks `milliseconds` after it looked as `from`, on its way to `to`: it comes round, opens, and closes
 * quickly at first and then ever more slowly, so that it never jumps, and is at `to` once it is all but there. The
 * Firing cone goes with it, so that its circles narrow smoothly at every Speed.
 */
export function povEased(from: PovLook, to: PovLook, milliseconds: number): PovLook {
  const share = 1 - Math.pow(0.5, Math.max(0, milliseconds) / POV_HALF_WAY);
  const turn = turnBetween(from.turn, to.turn, share);
  const rise = lerp(from.rise, to.rise, share);
  const high = lerp(from.high, to.high, share);
  const spread = from.spread === null || to.spread === null ? to.spread : lerp(from.spread, to.spread, share);
  const left = turnBetween(turn, to.turn, 1) - turn;
  const there =
    Math.abs(left) < POV_THERE &&
    Math.abs(to.rise - rise) < POV_THERE &&
    Math.abs(to.high - high) < POV_THERE_DEGREES &&
    Math.abs((to.spread ?? 0) - (spread ?? 0)) < POV_THERE_DEGREES;
  return there ? to : { turn, rise, high, spread };
}

/** The camera of the PoV view at `eye` that looks as `look` says, zoomed in `zoom` times. */
export function povCamera(eye: ScenePoint, look: PovLook, zoom: number): SightsCamera {
  const level = Math.cos(look.rise);
  return {
    eye,
    target: {
      x: eye.x + Math.sin(look.turn) * level,
      y: eye.y + Math.sin(look.rise),
      z: eye.z + Math.cos(look.turn) * level,
    },
    fov: (2 * Math.atan(Math.tan((look.high / 2) * RADIANS) / zoom)) / RADIANS,
  };
}

/**
 * Where the Aim point is seen, in pixels right of and below the middle of a view `height` pixels high, while the camera
 * that looks as `look` comes round to `to`, which looks at the Aim point.
 */
export function povAimAt(
  camera: SightsCamera,
  look: PovLook,
  to: PovLook,
  height: number,
): { readonly x: number; readonly y: number } {
  const scale = height / 2 / Math.tan((camera.fov / 2) * RADIANS);
  // An Aim point that is not ahead of the camera is seen nowhere, i.e. far beyond the side it lies to.
  const ahead = (angle: number): number => Math.min(80 * RADIANS, Math.max(-80 * RADIANS, angle));
  return {
    x: -Math.tan(ahead(turnBetween(look.turn, to.turn, 1) - look.turn)) * scale,
    y: -Math.tan(ahead(to.rise - look.rise)) * scale,
  };
}

/** CSIM2, PoV view: how many times it is zoomed in after one notch of the mouse wheel, in or out. */
export function povZoomed(zoom: number, inward: boolean): number {
  return Math.min(POV_ZOOM_MOST, Math.max(1, zoom * (inward ? POV_ZOOM_STEP : 1 / POV_ZOOM_STEP)));
}

/**
 * CSIM2, PoV view: what stands in place of its picture where it shows none: while no Combatant is selected, for one
 * that is not Able to fight, and for an opponent of the side whose knowledge alone the Map view shows. Null where it
 * shows the fight as the Combatant sees it.
 */
export function povMessage(
  state: TacticalCombatState,
  combatant: TacticalCombatant | null,
  knowledge: KnowledgeChoice,
): string | null {
  if (combatant === null) {
    return 'No Combatant is selected';
  }
  if (knowledge !== 'everything' && isOpponentShown(state, combatant, knowledge)) {
    return `Only what the ${SIDE_NAMES[knowledge]} knows is shown`;
  }
  return ableToFight(combatant) ? null : conditionLine(combatant);
}
