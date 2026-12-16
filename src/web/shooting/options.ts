/**
 * SSIM, Values: the Global configuration setting Shooting simulator options, which holds the edits of the Shooting
 * values and what each control of the Shooting simulator was last set to, but the Seed field, so that the screen opens
 * as it was left. The setting holds them as the text of a JSON object, `{ controls, edits }`, and empty text for the
 * Game build default. A control the object does not hold, or holds a value for that the control does not offer, opens
 * as it is said to; an edit of a Weapon or a property that the Game build no longer has is dropped.
 */
import {
  DIRECTIONS,
  FACINGS,
  SHOOTING_EDGES,
  SHOOTING_GROUND_SIZE,
  SHOOTING_TARGET_TILE,
  SHOT_TYPES,
  STEP_TYPES,
  type Direction,
  type Facing,
  type ShootingEdge,
  type ShotType,
  type StepType,
  type TacticalRules,
  type TilePosition,
  type VoxelPoint,
  type WeaponHandling,
} from '../../engine/index.ts';
import { MAP_LOOKS, type MapLook } from '../combat-v2/map-model.ts';

/** The Global configuration setting that holds the options. */
export const SHOOTING_OPTIONS_SETTING = 'shootingSimulatorOptions';

/** SSIM, Layout: the tabs of the Shooting panel. */
export const SHOOTING_TABS = ['shot', 'charts', 'values'] as const;
export type ShootingTab = (typeof SHOOTING_TABS)[number];

/** SSIM, Shooter and target: the least and the greatest Shooting accuracy of the shooter. */
export const ACCURACY_LEAST = 40;
export const ACCURACY_MOST = 800;

/** SSIM, Spread and Hit chance: the least and the greatest Spread set by hand, in degrees, and its step. */
export const HAND_SPREAD_LEAST = 0.1;
export const HAND_SPREAD_MOST = 50;
export const HAND_SPREAD_STEP = 0.1;

/** SSIM, Volley playback: the Speeds of the Speed select, as shares of the pace of a Tactical combat at 1×. */
export const PLAYBACK_SPEEDS = [0.1, 0.25, 0.5, 1] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
/** SSIM, Volley playback: the Speed select opens at 0.25×. */
export const OPENING_PLAYBACK_SPEED: PlaybackSpeed = 0.25;

/** What each control of the screen was last set to. */
export interface ShootingControls {
  /** Layout: the Look button and the Grid checkbox of the row. */
  readonly look: MapLook;
  readonly gridShown: boolean;
  /** Layout: the tab of the Shooting panel shown. */
  readonly tab: ShootingTab;
  /** Layout, Panel: whether the Shooting panel takes the whole of the screen under the row, in place of half of it. */
  readonly panelWhole: boolean;
  /** Layout, Enlarge sights: whether the Sights view and the Map view have swapped places. */
  readonly sightsEnlarged: boolean;
  /** Layout, Voxels: whether the outlines of the Voxels of the Pieces and of the bodies are drawn. */
  readonly voxelsShown: boolean;
  /** Volley playback: the Speed select. */
  readonly playbackSpeed: PlaybackSpeed;
  /** Ground: the Sandbags checkbox, the Edge select, and the Wall to lean from checkbox. */
  readonly sandbags: boolean;
  readonly edge: ShootingEdge;
  readonly wallToLeanFrom: boolean;
  /** Shooter and target: the Tile of the shooter, which a click on the Map view sets. */
  readonly shooterTile: TilePosition;
  /** Shooter and target, Target: the Tile of the target, which dragging it on the Map view sets. */
  readonly targetTile: TilePosition;
  /** Shooter and target, Target: the Facing of the target, or null for "Toward the shooter". */
  readonly targetFacing: Facing | null;
  /** Shooter and target, Weapon: the identifier of the Weapon; empty text for the one the screen opens at. */
  readonly weapon: string;
  /** Shooter and target, Shot type: null for the one the screen opens at for the Weapon. */
  readonly shotType: ShotType | null;
  /** Shooter and target, Shooting accuracy: the `shooting_accuracy` of the shooter. */
  readonly shootingAccuracy: number;
  /** Shooter and target, Last Step: null for "None". */
  readonly lastStep: StepType | null;
  /** Shooter and target, Target crossing: null for "Stays". */
  readonly targetCrossing: StepType | null;
  /** Shooter and target, Postures. */
  readonly shooterKneeling: boolean;
  readonly shooterLean: Direction | null;
  readonly targetKneeling: boolean;
  readonly targetLean: Direction | null;
  /**
   * Shooter and target, Second Agent: its checkbox, its Kneeling, and the Tile it was dragged to, or null while it stays
   * next to the shooter.
   */
  readonly secondAgent: boolean;
  readonly secondKneeling: boolean;
  readonly secondTile: TilePosition | null;
  /** Shooter and target, Distance ring: the checkbox, and the distance "Ring here" keeps, or null to follow the shooter. */
  readonly ringShown: boolean;
  readonly ringDistance: number | null;
  /** Spread and Hit chance: the "Set Spread by hand" checkbox, and the Spread of its slider and field, in degrees. */
  readonly spreadByHand: boolean;
  readonly handSpread: number;
  /** Spread and Hit chance, Sights view: the Aim point a click set, in Voxels, or null for that of the rules. */
  readonly aimPoint: VoxelPoint | null;
  /** Charts: the Aim slider, in Ticks, or null for the Aim of the Shot type, at which it opens. */
  readonly chartAim: number | null;
  /** Charts: the Distance slider, in Tiles, or null while it follows the shooter. */
  readonly chartDistance: number | null;
  /** Charts: the Weapons that the legends hide, by their identifiers. */
  readonly chartsHidden: readonly string[];
  /** Fire mode: the "Aim again" checkbox. */
  readonly aimAgain: boolean;
}

/** SSIM, Charts: the Aim slider runs from 0 to 240 Ticks, and the Distance slider from 1 to 50 Tiles. */
export const CHART_AIM_MOST = 240;
export const CHART_DISTANCE_LEAST = 1;
export const CHART_DISTANCE_MOST = 50;

/**
 * SSIM, Values, Edits: the Game designer's edits of the Shooting values, each a value in the units a Tactical combat
 * holds it in, as `getWeaponHandlings` and `getTacticalCombatParameters` give them: of each Weapon handling by the
 * identifier of its Weapon and by property, e.g. `{ rifle: { aimHalfTime: 25 } }`; and of the TacticalCombatParameters
 * by the path of a property, e.g. `burstInterval` or `shotTypes.snapShot.aim`.
 */
export interface ShootingEdits {
  readonly handlings: Readonly<Record<string, Readonly<Record<string, number | null>>>>;
  readonly parameters: Readonly<Record<string, number>>;
}

export interface ShootingOptions {
  readonly controls: ShootingControls;
  readonly edits: ShootingEdits;
}

/** SSIM, Shooter and target: the shooter starts 20 Tiles south of the target. */
export const SHOOTER_START_DISTANCE = 20;

export const NO_EDITS: ShootingEdits = { handlings: {}, parameters: {} };

/** The Game build default: no edit, and each control as it is said to open. */
export function openingShootingOptions(): ShootingOptions {
  const target = SHOOTING_TARGET_TILE;
  return {
    controls: {
      look: 'textured',
      gridShown: true,
      tab: 'shot',
      panelWhole: false,
      sightsEnlarged: false,
      voxelsShown: false,
      playbackSpeed: OPENING_PLAYBACK_SPEED,
      sandbags: false,
      edge: 'none',
      wallToLeanFrom: false,
      shooterTile: { x: target.x, y: target.y + SHOOTER_START_DISTANCE },
      targetTile: target,
      targetFacing: null,
      weapon: '',
      shotType: null,
      shootingAccuracy: 100,
      lastStep: null,
      targetCrossing: null,
      shooterKneeling: false,
      shooterLean: null,
      targetKneeling: false,
      targetLean: null,
      secondAgent: false,
      secondKneeling: true,
      secondTile: null,
      ringShown: false,
      ringDistance: null,
      spreadByHand: false,
      handSpread: 1,
      aimPoint: null,
      chartAim: null,
      chartDistance: null,
      chartsHidden: [],
      aimAgain: false,
    },
    edits: NO_EDITS,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const onOff = (value: unknown, opening: boolean): boolean => (typeof value === 'boolean' ? value : opening);
const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const choiceOf = <T>(choices: readonly T[], value: unknown, opening: T): T =>
  choices.find((choice) => choice === value) ?? opening;
const orNone = <T>(choices: readonly T[], value: unknown): T | null =>
  choices.find((choice) => choice === value) ?? null;

/** A Tile of the ground that the value holds, or `opening` where it holds none. */
function tileOf<T>(value: unknown, opening: T): TilePosition | T {
  if (!isRecord(value)) {
    return opening;
  }
  const { x, y } = value;
  const on = (at: unknown): at is number => isWhole(at) && at >= 0 && at < SHOOTING_GROUND_SIZE;
  return on(x) && on(y) ? { x, y } : opening;
}

function pointOf(value: unknown): VoxelPoint | null {
  if (!isRecord(value)) {
    return null;
  }
  const { x, y, z } = value;
  return typeof x === 'number' && typeof y === 'number' && typeof z === 'number' ? { x, y, z } : null;
}

function editsOf(value: unknown): ShootingEdits {
  if (!isRecord(value)) {
    return NO_EDITS;
  }
  const handlings: Record<string, Record<string, number | null>> = {};
  if (isRecord(value['handlings'])) {
    for (const [weapon, edit] of Object.entries(value['handlings'])) {
      if (isRecord(edit)) {
        const kept = Object.entries(edit).filter(
          (entry): entry is [string, number | null] => typeof entry[1] === 'number' || entry[1] === null,
        );
        if (kept.length > 0) {
          handlings[weapon] = Object.fromEntries(kept);
        }
      }
    }
  }
  const parameters: Record<string, number> = {};
  if (isRecord(value['parameters'])) {
    for (const [path, edit] of Object.entries(value['parameters'])) {
      if (typeof edit === 'number') {
        parameters[path] = edit;
      }
    }
  }
  return { handlings, parameters };
}

/** The options that the value of the setting holds; see the head of this module. */
export function shootingOptionsOf(value: unknown): ShootingOptions {
  let held: Record<string, unknown> = {};
  if (typeof value === 'string' && value !== '') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (isRecord(parsed)) {
        held = parsed;
      }
    } catch {
      held = {};
    }
  }
  const opening = openingShootingOptions().controls;
  const given = isRecord(held['controls']) ? held['controls'] : {};
  // A Shooting accuracy stored before the field was named for the Attribute was stored as `skill`.
  const accuracy = given['shootingAccuracy'] ?? given['skill'];
  const handSpread = given['handSpread'];
  const ringDistance = given['ringDistance'];
  const chartAim = given['chartAim'];
  const chartDistance = given['chartDistance'];
  const chartsHidden = given['chartsHidden'];
  return {
    controls: {
      look: choiceOf(MAP_LOOKS, given['look'], opening.look),
      gridShown: onOff(given['gridShown'], opening.gridShown),
      tab: choiceOf(SHOOTING_TABS, given['tab'], opening.tab),
      panelWhole: onOff(given['panelWhole'], opening.panelWhole),
      sightsEnlarged: onOff(given['sightsEnlarged'], opening.sightsEnlarged),
      voxelsShown: onOff(given['voxelsShown'], opening.voxelsShown),
      playbackSpeed: choiceOf(PLAYBACK_SPEEDS, given['playbackSpeed'], opening.playbackSpeed),
      sandbags: onOff(given['sandbags'], opening.sandbags),
      edge: choiceOf(SHOOTING_EDGES, given['edge'], opening.edge),
      wallToLeanFrom: onOff(given['wallToLeanFrom'], opening.wallToLeanFrom),
      shooterTile: tileOf(given['shooterTile'], opening.shooterTile),
      targetTile: tileOf(given['targetTile'], opening.targetTile),
      targetFacing: orNone(FACINGS, given['targetFacing']),
      weapon: typeof given['weapon'] === 'string' ? given['weapon'] : opening.weapon,
      shotType: orNone(SHOT_TYPES, given['shotType']),
      shootingAccuracy:
        isWhole(accuracy) && accuracy >= ACCURACY_LEAST && accuracy <= ACCURACY_MOST
          ? accuracy
          : opening.shootingAccuracy,
      lastStep: orNone(STEP_TYPES, given['lastStep']),
      targetCrossing: orNone(STEP_TYPES, given['targetCrossing']),
      shooterKneeling: onOff(given['shooterKneeling'], opening.shooterKneeling),
      shooterLean: orNone(DIRECTIONS, given['shooterLean']),
      targetKneeling: onOff(given['targetKneeling'], opening.targetKneeling),
      targetLean: orNone(DIRECTIONS, given['targetLean']),
      secondAgent: onOff(given['secondAgent'], opening.secondAgent),
      secondKneeling: onOff(given['secondKneeling'], opening.secondKneeling),
      secondTile: tileOf(given['secondTile'], null),
      ringShown: onOff(given['ringShown'], opening.ringShown),
      ringDistance: isWhole(ringDistance) && ringDistance >= 0 ? ringDistance : null,
      spreadByHand: onOff(given['spreadByHand'], opening.spreadByHand),
      handSpread:
        typeof handSpread === 'number' && handSpread >= HAND_SPREAD_LEAST && handSpread <= HAND_SPREAD_MOST
          ? handSpread
          : opening.handSpread,
      aimPoint: pointOf(given['aimPoint']),
      chartAim: isWhole(chartAim) && chartAim >= 0 && chartAim <= CHART_AIM_MOST ? chartAim : null,
      chartDistance:
        isWhole(chartDistance) &&
        chartDistance >= CHART_DISTANCE_LEAST &&
        chartDistance <= CHART_DISTANCE_MOST
          ? chartDistance
          : null,
      chartsHidden: Array.isArray(chartsHidden)
        ? chartsHidden.filter((weapon): weapon is string => typeof weapon === 'string')
        : opening.chartsHidden,
      aimAgain: onOff(given['aimAgain'], opening.aimAgain),
    },
    edits: editsOf(held['edits']),
  };
}

/** The value of the setting that holds some options. */
export function shootingOptionsText(options: ShootingOptions): string {
  return JSON.stringify(options);
}

/** The Weapon handlings and the TacticalCombatParameters by which the screen measures. */
export interface ShootingValues {
  readonly handlings: readonly WeaponHandling[];
  readonly parameters: TacticalRules;
}

/** The value at a path of an object, e.g. `shotTypes.snapShot.aim`, or undefined where it has none. */
function valueAt(value: unknown, path: readonly string[]): unknown {
  let at = value;
  for (const key of path) {
    if (!isRecord(at)) {
      return undefined;
    }
    at = at[key];
  }
  return at;
}

/** The object with the value at a path replaced; a path it does not hold leaves it as it is. */
function withValueAt(value: Record<string, unknown>, path: readonly string[], replaced: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined || !(key in value)) {
    return value;
  }
  const inner = value[key];
  if (rest.length === 0) {
    return { ...value, [key]: replaced };
  }
  return isRecord(inner) ? { ...value, [key]: withValueAt(inner, rest, replaced) } : value;
}

/**
 * SSIM, Glossary, Shooting values: those of the Game build, `base`, with the edits in place of the values they change.
 * An edit of a Weapon that has no Weapon handling in the Game build, or of a property that a Weapon handling or the
 * TacticalCombatParameters does not have, is dropped, and so is one that names `weapon` or `shotTypes`, which are not
 * edited.
 */
export function shootingValuesOf(base: ShootingValues, edits: ShootingEdits): ShootingValues {
  const handlings = base.handlings.map((handling): WeaponHandling => {
    const edit = edits.handlings[handling.weapon];
    if (edit === undefined) {
      return handling;
    }
    const changed: Record<string, unknown> = { ...handling };
    for (const [property, value] of Object.entries(edit)) {
      if (property in handling && property !== 'weapon' && property !== 'shotTypes') {
        changed[property] = value;
      }
    }
    return changed as unknown as WeaponHandling;
  });
  let parameters: unknown = base.parameters;
  for (const [path, value] of Object.entries(edits.parameters)) {
    const keys = path.split('.');
    if (typeof valueAt(parameters, keys) === 'number') {
      parameters = withValueAt(parameters as Record<string, unknown>, keys, value);
    }
  }
  return { handlings, parameters: parameters as TacticalRules };
}

/**
 * SSIM, Values: the edits that still name a Weapon handling and a property of the Game build, so that the setting
 * drops those the Game build no longer has.
 */
export function keptEdits(base: ShootingValues, edits: ShootingEdits): ShootingEdits {
  const handlings: Record<string, Readonly<Record<string, number | null>>> = {};
  for (const [weapon, edit] of Object.entries(edits.handlings)) {
    const handling = base.handlings.find((item) => item.weapon === weapon);
    if (handling !== undefined) {
      const kept = Object.entries(edit).filter(
        ([property]) => property in handling && property !== 'weapon' && property !== 'shotTypes',
      );
      if (kept.length > 0) {
        handlings[weapon] = Object.fromEntries(kept);
      }
    }
  }
  const parameters = Object.fromEntries(
    Object.entries(edits.parameters).filter(
      ([path]) => typeof valueAt(base.parameters, path.split('.')) === 'number',
    ),
  );
  return { handlings, parameters };
}
