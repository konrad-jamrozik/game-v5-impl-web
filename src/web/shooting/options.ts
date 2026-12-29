/**
 * SSIM: the Global configuration setting Shooting simulator options, which holds what each control of the Shooting
 * simulator was last set to, but the Seed field, so that the screen opens as it was left. The setting holds them as the
 * text of a JSON object, `{ controls }`, and empty text for the Game build default. A control the object does not hold, or
 * holds a value for that the control does not offer, opens as it is said to.
 */
import {
  DIRECTIONS,
  FACINGS,
  LEVEL_DEFAULT,
  LEVEL_MAX,
  SHOOTING_EDGES,
  SHOOTING_GROUND_SIZE,
  SHOOTING_TARGET_TILE,
  SHOT_TYPES,
  STEP_TYPES,
  type Direction,
  type Facing,
  type RulesVariant,
  type ShootingEdge,
  type ShotType,
  type StepType,
  type TacticalRules,
  type TilePosition,
  type VoxelPoint,
  type WeaponHandling,
} from '../../engine/index.ts';
import { MAP_LOOKS, type MapLook } from '../tactical-combat/map-model.ts';

/** The Global configuration setting that holds the options. */
export const SHOOTING_OPTIONS_SETTING = 'shootingSimulatorOptions';

/** SSIM, Layout: the tabs of the Shooting panel. */
export const SHOOTING_TABS = ['shot', 'charts', 'values'] as const;
export type ShootingTab = (typeof SHOOTING_TABS)[number];

/** SSIM, Shooter and target: the greatest level of the shooter in Shooting accuracy, in hundredths. */
export const ACCURACY_MOST = LEVEL_MAX;

/** SSIM, Firing cone and Hit chance: the least and the greatest Firing cone set by hand, in degrees, and its step. */
export const HAND_SPREAD_LEAST = 0.1;
export const HAND_SPREAD_MOST = 50;
export const HAND_SPREAD_STEP = 0.1;

/** SSIM, Volley playback: the Speeds of the Speed select, as shares of the pace of a Tactical combat at 1×. */
export const PLAYBACK_SPEEDS = [0.1, 0.25, 0.5, 1] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
/** SSIM, Volley playback: the Speed select opens at 0.25×. */
const OPENING_PLAYBACK_SPEED: PlaybackSpeed = 0.25;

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
  /** Shooter and target, Shooting accuracy: the level of the shooter, in hundredths. */
  readonly shootingLevel: number;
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
  /** Firing cone and Hit chance: the "Set Firing cone by hand" checkbox, and the Firing cone of its slider and field, in degrees. */
  readonly spreadByHand: boolean;
  readonly handSpread: number;
  /** Firing cone and Hit chance, Sights view: the Aim point a click set, in Voxels, or null for that of the rules. */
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

/** SSIM, Shooter and target: the shooter starts 20 Tiles south of the target. */
export const SHOOTER_START_DISTANCE = 20;

/** The Game build default: each control as it is said to open. */
export function openingShootingControls(): ShootingControls {
  const target = SHOOTING_TARGET_TILE;
  return {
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
    shootingLevel: LEVEL_DEFAULT,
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

/** The controls that the value of the setting holds; see the head of this module. */
export function shootingControlsOf(value: unknown): ShootingControls {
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
  const opening = openingShootingControls();
  const given = isRecord(held['controls']) ? held['controls'] : {};
  const level = given['shootingLevel'];
  const handSpread = given['handSpread'];
  const ringDistance = given['ringDistance'];
  const chartAim = given['chartAim'];
  const chartDistance = given['chartDistance'];
  const chartsHidden = given['chartsHidden'];
  return {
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
    shootingLevel: isWhole(level) && level >= 0 && level <= ACCURACY_MOST ? level : opening.shootingLevel,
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
      isWhole(chartDistance) && chartDistance >= CHART_DISTANCE_LEAST && chartDistance <= CHART_DISTANCE_MOST
        ? chartDistance
        : null,
    chartsHidden: Array.isArray(chartsHidden)
      ? chartsHidden.filter((weapon): weapon is string => typeof weapon === 'string')
      : opening.chartsHidden,
    aimAgain: onOff(given['aimAgain'], opening.aimAgain),
  };
}

/** The value of the setting that holds some controls. */
export const shootingOptionsText = (controls: ShootingControls): string => JSON.stringify({ controls });

/** SSIM, Glossary, Shooting values: those by which the screen measures. */
export interface ShootingValues {
  /** MENU: the Variant that is tried, of which they are; null for the game as it is. */
  readonly variant: RulesVariant | null;
  /** The Weapon handlings of the Weapons with which somebody shoots: of a Knife there is nothing to show here. */
  readonly handlings: readonly WeaponHandling[];
  readonly parameters: TacticalRules;
}
