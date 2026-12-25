/**
 * SSIM: what the Shooting simulator decides without drawing: which Weapon and Shot type the controls name, the setup of
 * its Tactical combat, the tints of the Distance ring, the words of its selects and its readout, and the geometry of
 * the camera of the Sights view. Every rule of shooting is the engine's, asked through the Session API by the screen;
 * nothing here reads a browser.
 */
import {
  SHOT_TYPES,
  TILE_VOXELS,
  tileDistance,
  type CombatMap,
  type CombatSimulatorContent,
  type Direction,
  type ShootingEdge,
  type ShotType,
  type TacticalCombatSetup,
  type TilePosition,
  type VoxelPoint,
  type WeaponHandling,
} from '../../engine/index.ts';
import type { ScenePoint, TileTint } from '../combat-v2/combat-view.ts';
import { VOXEL } from '../combat-v2/map-model.ts';
import type { SightsCamera } from '../combat-v2/map-scene.ts';
import type { ShootingControls, ShootingValues } from './options.ts';

/** SSIM, Shooter and target, Weapon: the select opens at the rifle. */
export const OPENING_WEAPON = 'rifle';
/** SSIM, Shooter and target, Shot type: the select opens at the Snap shot, or the first the Weapon offers. */
export const OPENING_SHOT_TYPE: ShotType = 'snapShot';

/** The Weapon handling the Weapon select names: the one it was set to, else that of the rifle, else the first. */
export function handlingOf(
  controls: ShootingControls,
  handlings: readonly WeaponHandling[],
): WeaponHandling | null {
  return (
    handlings.find((item) => item.weapon === controls.weapon) ??
    handlings.find((item) => item.weapon === OPENING_WEAPON) ??
    handlings[0] ??
    null
  );
}

/** The Shot type the Shot type select names: the one it was set to where the Weapon offers it, else the opening one. */
export function shotTypeOf(controls: ShootingControls, handling: WeaponHandling): ShotType {
  const offered = (shotType: ShotType | null): boolean =>
    shotType !== null && handling.shotTypes.includes(shotType);
  if (offered(controls.shotType)) {
    return controls.shotType as ShotType;
  }
  return offered(OPENING_SHOT_TYPE) ? OPENING_SHOT_TYPE : (handling.shotTypes[0] ?? SHOT_TYPES[0]);
}

/** SSIM, Ground, Edge: the words of the select for each Edge. */
export const EDGE_NAMES: Readonly<Record<ShootingEdge, string>> = {
  none: 'None',
  halfWall1: 'Half-wall 1 Tile',
  halfWall3: 'Half-wall 3 Tiles',
  wall1: 'Wall 1 Tile',
  wallWithWindow: 'Wall with window',
};

/** SSIM, Shooter and target, Postures: the words of the Lean select for each direction. */
export const LEAN_OPTION_NAMES: Readonly<Record<Direction, string>> = {
  north: 'North',
  east: 'East',
  south: 'South',
  west: 'West',
};

/** The names of the Combatants. */
export const SHOOTER_NAME = 'Shooter';
export const TARGET_NAME = 'Target';
/** SSIM, Glossary, Second Agent. */
export const SECOND_AGENT_NAME = 'Second Agent';

/** SSIM, Shooter and target: the seed of the Tactical combat the screen measures in, in which no time passes. */
export const PLACEMENT_SEED = '1';

/** SSIM, Shooter and target: the `health` of a trained soldier; its every other Attribute is the default. */
const SOLDIER_HEALTH = 30;

/**
 * SSIM, Shooter and target: the setup of the Tactical combat on the ground `map`: the shooter on the Agents' side, with
 * the Second Agent after it where `secondAgent` is true, and the target alone on the Enemies' side, each with full
 * health, no armor, and no Explosive, the target and the Second Agent invincible, and the Shooting values in place of
 * those of the Game build. The `shooting_accuracy` of the shooter is that of its control; every other Attribute of both
 * is that of a trained soldier. It is in Plain view, so that the shooter shoots at whatever it sees.
 */
export function shootingSetup(
  content: CombatSimulatorContent,
  map: CombatMap,
  values: ShootingValues,
  weapon: string,
  shootingAccuracy: number,
  secondAgent: boolean,
  seed: string,
): TacticalCombatSetup {
  const combatant = { weapon, armor: content.armors[0]?.id ?? '', effectiveArmor: 0 };
  const bystander = { ...combatant, attributes: { health: SOLDIER_HEALTH }, invincible: true };
  return {
    map,
    agents: [
      { ...combatant, name: SHOOTER_NAME, attributes: { health: SOLDIER_HEALTH, shootingAccuracy } },
      ...(secondAgent ? [{ ...bystander, name: SECOND_AGENT_NAME }] : []),
    ],
    enemies: [{ ...bystander, name: TARGET_NAME }],
    seed,
    weaponHandlings: values.handlings,
    parameters: values.parameters,
    plainView: true,
  };
}

/**
 * SSIM, Shooter and target, Distance ring: the Tiles of a ground `size` Tiles on a side that lie `distance` from the
 * target, by the distance between Tiles that Tactical combat measures, tinted.
 */
export function ringTints(size: number, distance: number, target: TilePosition): TileTint[] {
  const tints: TileTint[] = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (tileDistance({ x, y }, target) === distance) {
        tints.push({ tile: { x, y }, colour: 'positive', strength: 0.5 });
      }
    }
  }
  return tints;
}

/** Whether two Tiles are one. */
export const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** SSIM, Spread and Hit chance, Readout: a Probability in thousandths as a percentage with one decimal, e.g. "41.7%". */
export const percentText = (thousandths: number): string => `${(thousandths / 10).toFixed(1)}%`;

/** SSIM, Spread and Hit chance, Readout: the Spread in degrees, e.g. "1.27°". */
export const spreadDegreesText = (spread: number): string => `${spread.toFixed(2)}°`;

/** SSIM, Spread and Hit chance, Readout: the distance in Tiles, e.g. "20 Tiles". */
export const distanceText = (tiles: number): string => (tiles === 1 ? '1 Tile' : `${tiles} Tiles`);

// ---------------------------------------------------------------------------------------------------------------
// The Sights view

const minus = (a: ScenePoint, b: ScenePoint): ScenePoint => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: ScenePoint, b: ScenePoint): number => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a: ScenePoint): number => Math.sqrt(dot(a, a));
const scaled = (a: ScenePoint, by: number): ScenePoint => ({ x: a.x * by, y: a.y * by, z: a.z * by });
const plus = (a: ScenePoint, b: ScenePoint): ScenePoint => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const cross = (a: ScenePoint, b: ScenePoint): ScenePoint => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const unit = (a: ScenePoint): ScenePoint => scaled(a, 1 / Math.max(1e-9, length(a)));
const UP: ScenePoint = { x: 0, y: 1, z: 0 };
const RADIANS = Math.PI / 180;

/** The point of the Combat map in Voxels where a point of the scene is, in metres; see `scenePointOfVoxels`. */
export function voxelPointOfScene(point: ScenePoint): VoxelPoint {
  return { x: point.x * TILE_VOXELS, y: point.z * TILE_VOXELS, z: Math.max(0, point.y / VOXEL) };
}

/** How much wider than what it must show the Sights view is, and the narrowest half-angle it has, in degrees. */
const SIGHTS_MARGIN = 1.25;
const SIGHTS_LEAST_HALF_ANGLE = 0.2;
const SIGHTS_MOST_HALF_ANGLE = 80;

/**
 * SSIM, Spread and Hit chance, Sights view: the camera at the shooter's Weapon voxel `eye`, looking at the Aim point
 * `aim`, zoomed so that both the target, whose body reaches the points `target`, and the Spread, in degrees, fit in a
 * view of the shape `aspect`, its width over its height.
 */
export function sightsCameraOf(
  eye: ScenePoint,
  aim: ScenePoint,
  spread: number,
  target: readonly ScenePoint[],
  aspect: number,
): SightsCamera {
  const forward = unit(minus(aim, eye));
  const angles = target.map((point) => {
    const toward = unit(minus(point, eye));
    return Math.acos(Math.min(1, Math.max(-1, dot(toward, forward)))) / RADIANS;
  });
  const need = Math.min(
    SIGHTS_MOST_HALF_ANGLE,
    Math.max(SIGHTS_LEAST_HALF_ANGLE, spread, ...angles) * SIGHTS_MARGIN,
  );
  // The view's narrower side holds what it must show.
  const half = Math.atan(Math.tan(need * RADIANS) / Math.min(1, Math.max(0.1, aspect))) / RADIANS;
  return { eye, target: aim, fov: Math.min(2 * SIGHTS_MOST_HALF_ANGLE, 2 * half) };
}

/**
 * SSIM, Sights view: how far from the middle of the view, in pixels, a line `angle` degrees from the line of sight is
 * seen in a view `height` pixels high, e.g. the circle of the Spread.
 */
export function sightsRadius(camera: SightsCamera, height: number, angle: number): number {
  return ((height / 2) * Math.tan(angle * RADIANS)) / Math.tan((camera.fov / 2) * RADIANS);
}

/**
 * SSIM, Sights view: the point under the pointer, `right` pixels right of the middle of a view `height` pixels high and
 * `down` pixels below it, where it lies as far along the line of sight as the Aim point, in Voxels.
 */
export function sightsPointAt(camera: SightsCamera, height: number, right: number, down: number): VoxelPoint {
  const forward = unit(minus(camera.target, camera.eye));
  const side = unit(cross(forward, UP));
  const up = cross(side, forward);
  const tangent = Math.tan((camera.fov / 2) * RADIANS) / (height / 2);
  const direction = plus(forward, plus(scaled(side, right * tangent), scaled(up, -down * tangent)));
  const along = dot(minus(camera.target, camera.eye), forward);
  return voxelPointOfScene(plus(camera.eye, scaled(direction, along)));
}

/**
 * SSIM, Spread and Hit chance, Sights view: how many times the view is zoomed in, from 1, the fit, to 16, and the point
 * of the fitted view, in pixels right of and below its middle, that the middle of the view shows.
 */
export interface SightsZoom {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** SSIM, Sights view: the fit, at which the view shows the target and the Spread. */
export const SIGHTS_FIT: SightsZoom = { scale: 1, x: 0, y: 0 };

/** SSIM, Sights view: the wheel zooms in up to 16 times; each notch of it zooms by this factor. */
export const SIGHTS_ZOOM_MOST = 16;
const SIGHTS_ZOOM_STEP = 1.25;

/** The zoom kept within its limits, so that the view never shows what lies beyond the fitted view. */
function keptZoom(zoom: SightsZoom, width: number, height: number): SightsZoom {
  const scale = Math.min(SIGHTS_ZOOM_MOST, Math.max(1, zoom.scale));
  if (scale <= 1) {
    return SIGHTS_FIT;
  }
  const reachX = (width / 2) * (1 - 1 / scale);
  const reachY = (height / 2) * (1 - 1 / scale);
  return {
    scale,
    x: Math.min(reachX, Math.max(-reachX, zoom.x)),
    y: Math.min(reachY, Math.max(-reachY, zoom.y)),
  };
}

/**
 * SSIM, Sights view: the point of the fitted view under the point of the view `right` pixels right of its middle and
 * `down` pixels below it.
 */
export const sightsFitPoint = (zoom: SightsZoom, right: number, down: number): { x: number; y: number } => ({
  x: zoom.x + right / zoom.scale,
  y: zoom.y + down / zoom.scale,
});

/**
 * SSIM, Sights view: the zoom after one notch of the wheel, in or out, with the pointer `right` pixels right of the
 * middle of a view `width` by `height` pixels and `down` pixels below it, so that the point under the pointer stays
 * under it.
 */
export function sightsZoomedAt(
  zoom: SightsZoom,
  inward: boolean,
  right: number,
  down: number,
  width: number,
  height: number,
): SightsZoom {
  const under = sightsFitPoint(zoom, right, down);
  const scale = zoom.scale * (inward ? SIGHTS_ZOOM_STEP : 1 / SIGHTS_ZOOM_STEP);
  return keptZoom({ scale, x: under.x - right / scale, y: under.y - down / scale }, width, height);
}

/** SSIM, Sights view: the zoom after a drag of the pointer by `dx` and `dy` pixels, which moves the view with it. */
export function sightsPanned(
  zoom: SightsZoom,
  dx: number,
  dy: number,
  width: number,
  height: number,
): SightsZoom {
  return keptZoom({ ...zoom, x: zoom.x - dx / zoom.scale, y: zoom.y - dy / zoom.scale }, width, height);
}

/**
 * SSIM, Shooter and target: the tooltips of the labels of the shooter's conditions, each of which says how the
 * condition changes the Spread, by the rules of TCOMBAT, Spread and Unsteadiness.
 */
export const CONDITION_TOOLTIPS = {
  shotType:
    'The Shot type sets how long the Aim lasts, its aim times the aim_half_time of the Weapon handling, and how many Fires follow it. The longer the Aim, the narrower the Spread of the first Fire; each Fire widens the Spread by the kick of the Weapon handling. A Hip shot is made with the weapon at the hip, so it leaves lower than every other shot and cover stops it sooner.',
  shootingAccuracy:
    'The shooting_accuracy of the shooter, which counts by its Attribute factor, (shooting_accuracy / reference_attribute) ^ attribute_exponent: the Spread at the start of the Aim and the narrowest Spread are those of the Weapon handling divided by the Attribute factor, and the Aim narrows the Spread at a pace that the Attribute factor multiplies. With an attribute_exponent of 0.5 a shooter of four times the reference_attribute strays half as far.',
  lastStep:
    "The Step type of the shooter's last Step, which took effect as their Raise began. Its Unsteadiness, the unsteadiness of that Step type, multiplies the Spread of each shot, and its part above 1 halves in each unsteadiness_half_time. After a Cautious step the weapon is already raised, so no Raise comes before the Aim, and before a Hip shot the weapon is lowered to the hip.",
  targetCrossing:
    "Steps of the target square to the line from the shooter. The faster the target crosses the shooter's view, the slower the Aim narrows the Spread: a target who crosses at the tracking of the Weapon handling halves the pace. The target never leaves their Tile.",
  targetFacing:
    "The target's Facing. A shooter whose Tile does not lie in front of the target is an Unseen attacker, and the Spread of each shot they fire is multiplied by unseen_attacker_spread.",
  shooterKneeling:
    'A Kneeling shooter aims kneeling_aim_factor times as fast, so the Aim narrows the Spread sooner, and each Fire widens the Spread by the kick of the Weapon handling times kneeling_kick_factor.',
  targetKneeling:
    'A Kneeling target has a lower body. It does not change the Spread, only what a shot reaches.',
  secondAgent:
    'Puts a second Agent on the ground, whose body stands in the way of the shot. They stay next to the shooter, toward the target, until they are dragged to another Tile of the Map view. It does not change the Spread.',
  secondKneeling:
    'While the Second Agent is Kneeling their body is lower, so that a shooter who is not Kneeling shoots over it.',
  lean: 'A Lean bends the Combatant out past one Edge of their Tile, so that they see and shoot past a Piece beside them. It does not change the Spread, only where a shot leaves the weapon or what it reaches.',
} as const;
