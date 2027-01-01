/**
 * CSIM, Demolition simulator, Rail weapons: the rail gun and the rail minigun, which fire for as long as they are told to
 * and whose shots pierce every Piece on their way. They are no Weapons of the Game build, and the rules know nothing of
 * them but the Voxel columns of which a shot left nothing. This module makes the shots as the time of the Tactical combat
 * goes on, shoots their holes into the Pieces by `voxel-holes.ts`, and tells what the Map view draws and what is heard of
 * them. Nothing here reads a browser.
 */
import {
  TIME_UNIT,
  type CombatTools,
  type PieceRubble,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { hash } from '../../simulators/hash.ts';
import type { RailSound } from '../rail-sounds.ts';
import type { ShotKind } from '../shots.ts';
import { chunksOfFall, chunksOfShot, specksOf, type ThrownChunks } from './blast-effects.ts';
import type { FigurePose, FloorPoint, ScenePoint } from './combat-view.ts';
import { muzzlePoint } from './figure-rig.ts';
import { roofsOn } from './map-look.ts';
import { STUB_HEIGHT, cutDownOf, type MapShown } from './map-model.ts';
import {
  RAIL_GUN_LOOK,
  RAIL_MINIGUN_LOOK,
  fallEffect,
  isSeen,
  shotEffect,
  type RailEffect,
  type RailLook,
} from './rail-effects.ts';
import {
  NO_HOLES,
  brokenWith,
  firstOn,
  holesAfter,
  settled,
  shotThrough,
  type Holes,
  type ShotLine,
  type Wreck,
} from './voxel-holes.ts';

/** A rail weapon. Its values are those of "Combat Map Blast Lab", an Artifact of 2026-12-06, a second of which is 10 Time Units. */
export interface RailWeapon {
  readonly id: string;
  readonly name: string;
  /** How far from its line about a shot leaves no Voxel, in metres, so that its hole is as wide as one of the lab. */
  readonly radius: number;
  /** The time from one shot to the next, and from the press to the first one, in Ticks. */
  readonly every: number;
  readonly spinUp: number;
  /** By how much a shot strays at most to either side, and upward or downward, in radians. */
  readonly aside: number;
  readonly upward: number;
  /** The Weapon as which the figure holds it, and how long a shot kicks it back, in Time Units. */
  readonly held: ShotKind;
  readonly kicks: number;
  readonly look: RailLook;
  readonly sound: Extract<RailSound, 'rail' | 'minigun'>;
  /** About how fast what a shot tears out flies, in metres a Time Unit, and into how many chunks of each Piece at most. */
  readonly speed: number;
  readonly chunks: number;
}

export const RAIL_WEAPONS: readonly RailWeapon[] = [
  {
    id: 'rail_gun',
    name: 'Rail gun',
    radius: 0.3,
    every: 7 * TIME_UNIT,
    spinUp: 0,
    aside: 0,
    upward: 0,
    held: 'focused_laser_rifle',
    kicks: 3,
    look: RAIL_GUN_LOOK,
    sound: 'rail',
    speed: 0.9,
    chunks: 14,
  },
  {
    id: 'rail_minigun',
    name: 'Rail minigun',
    radius: 0.14,
    every: TIME_UNIT / 2.8,
    spinUp: 3.5 * TIME_UNIT,
    aside: 0.02,
    upward: 0.035,
    held: 'machine_gun',
    kicks: 1,
    look: RAIL_MINIGUN_LOOK,
    sound: 'minigun',
    speed: 0.5,
    chunks: 3,
  },
];

/** How many shots are made at most as one frame goes on; the rest of a fast Speed are left out, so that none is late. */
const SHOTS_AT_ONCE = 8;
/** What nothing holds up any more falls this long after the shot, in Time Units. */
const FALLS_AFTER = 1.4;
/** The Map view keeps at most this many chunks of what the shots broke; of more, those of the earliest are gone. */
const CHUNKS_KEPT = 2500;
/** What falls at once of one Piece breaks into at most this many chunks. */
const FALL_CHUNKS = 90;
/** A hit is heard of at most this many of the Pieces that a shot pierced. */
const HITS_HEARD = 2;
/** A shot goes this far past the rim of the Combat map, in metres. */
const PAST_RIM = 2;
/** The pointer is looked along from this height down, in metres, which is higher than every Piece and every roof. */
const LOOKED_FROM = 12;
/** A shot at what is nearer than this to the Combatant, in metres, over the floor, is none. */
const NEAREST = 0.5;
/** A shot at the floor goes level, at about this height, in metres, until the figure tells it better. */
const LEVEL = 1.35;

/** Where the pointer is: the point of the floor under it, and how the camera leans; see `MapPointerEvent`. */
export interface Pointed {
  readonly point: FloorPoint;
  readonly lean: FloorPoint;
}

/** What of the Combat map shows, which is all that the pointer can be on. */
export interface Showing {
  readonly cutWalls: boolean;
  /** Whether the roofs show, and where they are open. */
  readonly roofs: boolean;
  readonly isRoofOpen: (x: number, z: number) => boolean;
}

/** Something that is heard: what, where, and how much of it. */
interface Heard {
  readonly sound: RailSound;
  readonly at: ScenePoint;
  readonly size: number;
}

/** What the rail weapons have done so far. */
interface RailFire {
  /** How many shots were made, and when the last one was, in Time Units. */
  readonly made: number;
  readonly last: number;
  /** The time from which on the next shot is made, in Ticks. */
  readonly ready: number;
  readonly holes: Holes;
  readonly effects: readonly RailEffect[];
  readonly thrown: readonly ThrownChunks[];
  /** The Combat map as the state looked at last has it. */
  readonly ground: MapShown | null;
}

export const NO_RAIL_FIRE: RailFire = {
  made: 0,
  last: -Infinity,
  ready: 0,
  holes: NO_HOLES,
  effects: [],
  thrown: [],
  ground: null,
};

/** The trigger is pulled at a time: a weapon that spins up fires a moment later, and none sooner than it is ready again. */
export const pulled = (fire: RailFire, weapon: RailWeapon, time: number): RailFire => ({
  ...fire,
  ready: Math.max(fire.ready, time + weapon.spinUp),
});

/** A line from one point to another and on, as far as `length` goes. */
function lineTo(from: ScenePoint, to: ScenePoint, length: number | null = null): ShotLine {
  const way = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const far = Math.hypot(way.x, way.y, way.z);
  return { from, toward: { x: way.x / far, y: way.y / far, z: way.z / far }, length: length ?? far };
}

/**
 * What the pointer is on: the point of the first Piece or roof under it that shows, or else the floor, at which a shot goes
 * level, so that it pierces whatever stands beyond.
 */
function pointedAt(
  ground: MapShown,
  holes: Holes,
  { point, lean }: Pointed,
  showing: Showing,
): { readonly at: ScenePoint; readonly level: boolean } {
  const eye = { x: point.x - lean.x * LOOKED_FROM, y: LOOKED_FROM, z: point.z - lean.z * LOOKED_FROM };
  const sight = lineTo(eye, { x: point.x, y: 0, z: point.z });
  const isCut = cutDownOf(ground, { cutWalls: showing.cutWalls, view: lean });
  const piece = firstOn(ground, holes, sight, (where) =>
    'edge' in where && isCut(where.edge) ? STUB_HEIGHT : Infinity,
  );
  const [roof] = showing.roofs ? roofsOn(ground, sight, showing.isRoofOpen) : [];
  const highest = [piece, roof]
    .filter((each): each is ScenePoint => each !== null && each !== undefined)
    .sort((a, b) => b.y - a.y)[0];
  return highest === undefined
    ? { at: { x: point.x, y: LEVEL, z: point.z }, level: true }
    : { at: highest, level: false };
}

/** The figure of a Combatant with a rail weapon at the shoulder, turned toward a point. */
const aimedAt = ({ hip: _, ...figure }: FigurePose, weapon: RailWeapon, at: ScenePoint): FigurePose => ({
  ...figure,
  shot: weapon.held,
  raised: 1,
  facing: Math.atan2(at.x - figure.x - 0.5, at.z - figure.y - 0.5),
  aim: { target: at, spread: (weapon.aside * 180) / Math.PI },
});

/** A shot without a stray: where its muzzle is, and its line, which starts at the Combatant, so that it also pierces what the muzzle is in. */
interface Aim {
  readonly at: ScenePoint;
  readonly muzzle: ScenePoint;
  readonly toward: ScenePoint;
  readonly back: number;
}

/** How a rail weapon is pointed at what the pointer is on; null where that is too near to the Combatant. */
export function railAim(
  ground: MapShown,
  fire: RailFire,
  figure: FigurePose,
  weapon: RailWeapon,
  pointed: Pointed,
  showing: Showing,
): Aim | null {
  const { at, level } = pointedAt(ground, fire.holes, pointed, showing);
  const middle = { x: figure.x + 0.5, z: figure.y + 0.5 };
  const far = Math.hypot(at.x - middle.x, at.z - middle.z);
  if (far < NEAREST) {
    return null;
  }
  const muzzle = muzzlePoint(aimedAt(figure, weapon, at));
  const back = Math.hypot(muzzle.x - middle.x, muzzle.z - middle.z);
  const aimed = level ? { ...at, y: muzzle.y } : at;
  // Toward something as near as the muzzle itself, the line of the Combatant tells the way.
  const from = far > back + 0.3 ? muzzle : { x: middle.x, y: muzzle.y, z: middle.z };
  return { at: aimed, muzzle, toward: lineTo(from, aimed).toward, back };
}

/** The line of a shot with its stray, to the rim of the Combat map or to the floor, and whether the floor ends it. */
function shotLine(
  { map }: MapShown,
  { muzzle, toward, back }: Aim,
  aside: number,
  upward: number,
): { readonly line: ShotLine; readonly ground: boolean } {
  const turn = Math.atan2(toward.z, toward.x) + aside;
  const lift = Math.asin(Math.max(-1, Math.min(1, toward.y))) + upward;
  const way = {
    x: Math.cos(turn) * Math.cos(lift),
    y: Math.sin(lift),
    z: Math.sin(turn) * Math.cos(lift),
  };
  const from = { x: muzzle.x - way.x * back, y: muzzle.y - way.y * back, z: muzzle.z - way.z * back };
  const until = (at: number, along: number, most: number): number =>
    along > 1e-6 ? (most + PAST_RIM - at) / along : along < -1e-6 ? (-PAST_RIM - at) / along : Infinity;
  const rim = Math.min(until(from.x, way.x, map.width), until(from.z, way.z, map.height));
  const floor = way.y < -1e-6 ? -from.y / way.y : Infinity;
  const length = Math.min(rim, floor);
  const end = { x: from.x + way.x * length, z: from.z + way.z * length };
  return {
    line: { from, toward: way, length },
    ground: floor <= rim && end.x > 0 && end.z > 0 && end.x < map.width && end.z < map.height,
  };
}

/** The latest chunks, as many as are kept. */
function keptChunks(thrown: readonly ThrownChunks[]): readonly ThrownChunks[] {
  let count = 0;
  let from = thrown.length;
  while (from > 0 && count < CHUNKS_KEPT) {
    from -= 1;
    count += thrown[from]?.chunks.length ?? 0;
  }
  return from === 0 ? thrown : thrown.slice(from);
}

/** The Combat map as a state has it: the very same one as long as no Door opens and no Voxel column breaks. */
function groundOf(shown: MapShown, state: TacticalCombatState, kept: MapShown | null): MapShown {
  const { openDoors, broken } = state;
  return kept !== null &&
    kept.layout === shown.layout &&
    kept.openDoors === openDoors &&
    kept.broken === broken
    ? kept
    : { ...shown, openDoors, broken };
}

/** What a rail weapon that is fired needs, where the shots go by it. */
interface Firing {
  readonly weapon: RailWeapon;
  readonly pointed: Pointed;
  readonly figure: FigurePose;
  readonly showing: Showing;
}

/**
 * Takes the rail weapons on to the time of a Tactical combat that has come to `state`: makes the shots for which it is time,
 * where one is fired, and lets fall what those before left without anything that holds it up. `shown` is the Combat map as
 * nothing has broken it yet. `roofs` are the points at which the shots went into a roof.
 */
export function railTaken(
  tools: CombatTools,
  state: TacticalCombatState,
  shown: MapShown,
  firing: Firing | null,
  fire: RailFire,
): {
  readonly state: TacticalCombatState;
  readonly fire: RailFire;
  readonly heard: readonly Heard[];
  readonly roofs: readonly ScenePoint[];
} {
  const now = state.time / TIME_UNIT;
  const ground = groundOf(shown, state, fire.ground);
  let holes = ground === fire.ground ? fire.holes : holesAfter(fire.holes, state.broken, now + FALLS_AFTER);
  const times: number[] = [];
  let { ready } = fire;
  while (firing !== null && ready <= state.time && times.length < SHOTS_AT_ONCE) {
    times.push(ready / TIME_UNIT);
    ready += firing.weapon.every;
  }
  const effects = fire.effects.filter((effect) => isSeen(effect, now));
  const thrown: ThrownChunks[] = [];
  const heard: Heard[] = [];
  const roofs: ScenePoint[] = [];
  const rubble = (material: string): PieceRubble | null => shown.pieces.material(material)?.breaksAs ?? null;
  const aim =
    firing === null || times.length === 0
      ? null
      : railAim(ground, { ...fire, holes }, firing.figure, firing.weapon, firing.pointed, firing.showing);
  if (firing !== null && aim !== null) {
    const { weapon, showing } = firing;
    times.forEach((at, place) => {
      const index = fire.made + place;
      const stray = (salt: number): number => 2 * hash(index, salt) - 1;
      const { line, ground: isFloor } = shotLine(
        shown,
        aim,
        weapon.aside * stray(1),
        weapon.upward * stray(2),
      );
      const shot = shotThrough(ground, holes, line, weapon.radius, at + FALLS_AFTER);
      ({ holes } = shot);
      const chunks = shot.wrecks.flatMap(({ at: met, lumps, glass }, piece) => [
        ...chunksOfShot(
          lumps,
          { seed: index * 31 + piece, toward: line.toward, speed: weapon.speed, most: weapon.chunks },
          shown.map,
        ),
        ...specksOf(
          glass,
          {
            seed: index * 31 + piece,
            point: { x: met.x - line.toward.x, z: met.z - line.toward.z },
            blastRadius: 4,
          },
          shown.map,
        ),
      ]);
      if (chunks.length > 0) {
        thrown.push({ at, chunks });
      }
      effects.push(
        shotEffect(weapon.look, {
          seed: index,
          at,
          muzzle: aim.muzzle,
          line,
          wrecks: shot.wrecks,
          ground: isFloor,
        }),
      );
      heard.push(
        { sound: weapon.sound, at: aim.muzzle, size: 1 },
        ...shot.wrecks.slice(0, HITS_HEARD).map((wreck): Heard => ({ sound: 'hit', at: wreck.at, size: 1 })),
        ...glassHeard(shot.wrecks),
      );
      roofs.push(...(showing.roofs ? roofsOn(shown, line, showing.isRoofOpen) : []));
    });
  }
  const after = settled(ground, holes, now);
  ({ holes } = after);
  if (after.wrecks.length > 0) {
    const seed = fire.made + Math.round(state.time);
    thrown.push({
      at: now,
      chunks: after.wrecks.flatMap(({ at, lumps, glass }, piece) => [
        ...chunksOfFall(
          lumps.filter(({ material }) => rubble(material) !== 'glass'),
          { seed: seed * 31 + piece, most: FALL_CHUNKS },
          shown.map,
        ),
        ...specksOf(glass, { seed: seed * 31 + piece, point: at, blastRadius: 1 }, shown.map),
      ]),
    });
    effects.push(fallEffect(seed, now, after.wrecks));
    const fell = after.wrecks.reduce((sum, { lumps }) => sum + lumps.length, 0);
    const [largest] = [...after.wrecks].sort((a, b) => b.voxels - a.voxels);
    if (fell >= 3 && largest !== undefined) {
      heard.push({ sound: 'crumble', at: largest.at, size: fell });
    }
    heard.push(...glassHeard(after.wrecks));
  }
  const broken = brokenWith(state.broken, holes);
  // By no Tick, so that the rules check the state once and then hold it for one of their own.
  const checked = broken === state.broken ? null : tools.advanceTacticalCombat({ ...state, broken }, 0);
  return {
    state: checked?.ok === true ? checked.value : state,
    fire: {
      made: fire.made + times.length,
      last: times.at(-1) ?? fire.last,
      ready: firing === null ? ready : Math.max(ready, state.time),
      holes,
      effects,
      thrown: thrown.length === 0 ? fire.thrown : keptChunks([...fire.thrown, ...thrown]),
      ground,
    },
    heard,
    roofs,
  };
}

/** Glass that shattered is heard once, however many panes did. */
function glassHeard(wrecks: readonly Wreck[]): Heard[] {
  const pane = wrecks.find(({ glass }) => glass.length > 0);
  return pane === undefined ? [] : [{ sound: 'glass', at: pane.at, size: 1 }];
}

/**
 * From where a Sound comes as whoever looks at the Map view hears it, from -1, the left, to 1, the right: the Combatant is in
 * the middle, and the camera looks along `lean`.
 */
export function panOf(at: ScenePoint, figure: Pick<FigurePose, 'x' | 'y'>, lean: FloorPoint): number {
  const far = Math.hypot(lean.x, lean.z);
  const look = far < 1e-6 ? { x: 0, z: -1 } : { x: lean.x / far, z: lean.z / far };
  return ((at.x - figure.x - 0.5) * -look.z + (at.z - figure.y - 0.5) * look.x) / 15;
}

/** The figure with a rail weapon as it is drawn: each shot kicks the weapon back for a moment. */
export function railPose(
  figure: FigurePose,
  weapon: RailWeapon,
  aim: Aim | null,
  fire: RailFire,
  time: number,
): FigurePose {
  return {
    ...(aim === null ? { ...figure, shot: weapon.held } : aimedAt(figure, weapon, aim.at)),
    kick: Math.max(0, 1 - (time - fire.last) / weapon.kicks),
  };
}
