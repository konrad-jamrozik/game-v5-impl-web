/**
 * CSIM, Demolition simulator, Rail weapons: the rail gun and the rail minigun, which fire for as long as they are told to
 * and whose shots pierce every Piece on their way. They are no Weapons of the Game build: what a shot of theirs breaks the
 * rules tell by `getPiercingShots`, and this module makes the shots as the time of the Tactical combat goes on, breaks the
 * Combat map with them, and tells what the Map view draws and what is heard of them. Nothing here reads a browser.
 */
import {
  TILE_VOXELS,
  TIME_UNIT,
  type CombatTools,
  type PieceRubble,
  type PiercingShot,
  type PiercingShotAsked,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { hash } from '../../simulators/hash.ts';
import type { ShotKind } from '../shots.ts';
import { shotSoundName } from '../sounds.ts';
import { chunksOfCut, specksOf, type ThrownChunks } from './blast-effects.ts';
import { scenePointOfVoxels, type FigurePose, type FloorPoint, type ScenePoint } from './combat-view.ts';
import { muzzlePoint } from './figure-rig.ts';
import { columnBoxes, type MapShown } from './map-model.ts';
import { SHOT_EFFECT_TIME, type ShotEffect } from './shot-effects.ts';

/** A rail weapon. Its values are those of "Combat Map Blast Lab", an Artifact of 2026-12-06, a second of which is 10 Time Units. */
export interface RailWeapon {
  readonly id: string;
  readonly name: string;
  /** How far from its line a shot breaks a Voxel column, in hundredths of a Tile. */
  readonly radius: number;
  /** The time from one shot to the next, and from the press to the first one, in Ticks. */
  readonly every: number;
  readonly spinUp: number;
  /** By how much a shot strays at most to either side, and upward or downward, in radians. */
  readonly aside: number;
  readonly upward: number;
  /** The Weapon as which the figure holds it, and the one as whose its shots are drawn and heard. */
  readonly held: ShotKind;
  readonly shot: ShotKind;
  /** How thick its beam is, as the effective weapon damage of that Weapon says it, and how fast the beam fades. */
  readonly damage: number;
  readonly pace: number;
  /** How hard a shot throws what it breaks, and into how many chunks at most. */
  readonly power: number;
  readonly chunks: number;
}

export const RAIL_WEAPONS: readonly RailWeapon[] = [
  {
    id: 'rail_gun',
    name: 'Rail gun',
    radius: 20,
    every: 7 * TIME_UNIT,
    spinUp: 0,
    aside: 0,
    upward: 0,
    held: 'focused_laser_rifle',
    shot: 'focused_laser_rifle',
    damage: 40,
    pace: 1,
    power: 2.4,
    chunks: 150,
  },
  {
    id: 'rail_minigun',
    name: 'Rail minigun',
    radius: 5,
    every: TIME_UNIT / 2.8,
    spinUp: 3.5 * TIME_UNIT,
    aside: 0.02,
    upward: 0.035,
    held: 'machine_gun',
    shot: 'laser_pistol',
    damage: 0,
    pace: 3,
    power: 1.8,
    chunks: 14,
  },
];

/** How many shots are made at most as one frame goes on; the rest of a fast Speed are left out, so that none is late. */
const SHOTS_AT_ONCE = 8;
/** The Map view keeps at most this many chunks of what the shots broke; of more, those of the earliest are gone. */
const CHUNKS_KEPT = 1500;
/** A beam is drawn in parts, each of which ends with a glow at a Piece that it pierced: at most this many. */
const PIERCED_SHOWN = 6;
/** The glow of a Piece that stands right before the muzzle would hide the figure, so it is left out, in metres. */
const PIERCED_FROM = 1.2;
/** Of one Sound the next starts at the earliest this long after the one before, in Time Units. */
const SOUND_EVERY = 1;

/** Where the pointer is: the point of the floor under it, and how the camera leans; see `MapPointerEvent`. */
export interface Pointed {
  readonly point: FloorPoint;
  readonly lean: FloorPoint;
}

/** One shot as the Map view draws it. */
interface RailShot {
  readonly index: number;
  readonly weapon: RailWeapon;
  /** In Time Units. */
  readonly firedAt: number;
  /** Where it came to each Piece that it pierced, one after another, and where it ended. */
  readonly pierced: readonly ScenePoint[];
  readonly to: ScenePoint;
}

/** What the rail weapons have done so far. */
interface RailFire {
  /** How many shots were made. */
  readonly made: number;
  /** The time from which on the next shot is made, in Ticks. */
  readonly ready: number;
  readonly shots: readonly RailShot[];
  readonly thrown: readonly ThrownChunks[];
  /** When each Sound last started, by its Sound name, in Time Units. */
  readonly heard: Readonly<Record<string, number>>;
}

export const NO_RAIL_FIRE: RailFire = { made: 0, ready: 0, shots: [], thrown: [], heard: {} };

/** The trigger is pulled at a time: a weapon that spins up fires a moment later, and none sooner than it is ready again. */
export const pulled = (fire: RailFire, weapon: RailWeapon, time: number): RailFire => ({
  ...fire,
  ready: Math.max(fire.ready, time + weapon.spinUp),
});

const askedOf = (
  { point, lean }: Pointed,
  by: Pick<PiercingShotAsked, 'radius' | 'aside' | 'upward'>,
): PiercingShotAsked => ({
  at: { x: point.x * TILE_VOXELS, y: point.z * TILE_VOXELS },
  lean: { x: lean.x, y: lean.z },
  ...by,
});

/** What the shot broke, as chunks and specks of glass, and what of it is heard. */
function wreckageOf(
  shown: MapShown,
  shot: PiercingShot,
  weapon: RailWeapon,
  seed: number,
): { chunks: ThrownChunks['chunks']; sounds: string[] } {
  const rubble = (material: string): PieceRubble | null => shown.pieces.material(material)?.breaksAs ?? null;
  const boxes = shot.pieces.flatMap((piece) => columnBoxes(shown, piece));
  const from = scenePointOfVoxels(shot.from);
  const to = scenePointOfVoxels(shot.to);
  const way = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const length = Math.max(0.01, Math.hypot(way.x, way.y, way.z));
  const toward = { x: way.x / length, y: way.y / length, z: way.z / length };
  const broke = new Set(boxes.map((box) => rubble(box.material)));
  return {
    chunks: [
      ...chunksOfCut(
        boxes.filter((box) => rubble(box.material) !== 'glass'),
        { seed, from, toward, power: weapon.power, most: weapon.chunks },
        shown.map,
      ),
      ...specksOf(
        boxes.filter((box) => rubble(box.material) === 'glass'),
        { seed, point: from, blastRadius: 2 * length },
        shown.map,
      ),
    ],
    sounds: [
      ...(['glass', 'wood', 'metal'] as const)
        .filter((each) => broke.has(each))
        .map((each) => `break-${each}`),
      ...(shot.pieces.some(({ fell }) => fell) ? ['rubble'] : []),
    ],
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

/**
 * Makes the shots for which it is time in a Tactical combat that has come to `state`, one after another, and breaks the
 * Combat map with them. `shown` holds the Pieces as the Combat map has them. `sounds` are those that start now.
 */
export function railFired(
  tools: CombatTools,
  state: TacticalCombatState,
  by: {
    readonly combatant: string;
    readonly weapon: RailWeapon;
    readonly pointed: Pointed;
    readonly shown: MapShown;
  },
  fire: RailFire,
): { readonly state: TacticalCombatState; readonly fire: RailFire; readonly sounds: readonly string[] } {
  const { weapon, pointed, shown } = by;
  const times: number[] = [];
  let { ready } = fire;
  while (ready <= state.time && times.length < SHOTS_AT_ONCE) {
    times.push(ready / TIME_UNIT);
    ready += weapon.every;
  }
  const answer = tools.getPiercingShots(
    state,
    by.combatant,
    times.map((_, place) => {
      const stray = (salt: number): number => 2 * hash(fire.made + place, salt) - 1;
      return askedOf(pointed, {
        radius: weapon.radius,
        aside: weapon.aside * stray(1),
        upward: weapon.upward * stray(2),
      });
    }),
  );
  if (times.length === 0 || !answer.ok) {
    return { state, fire, sounds: [] };
  }
  const { shots, broken } = answer.value;
  const now = state.time / TIME_UNIT;
  const made: RailShot[] = [];
  const thrown: ThrownChunks[] = [];
  const names = new Set<string>();
  shots.forEach((shot, place) => {
    const index = fire.made + place;
    const firedAt = times[place] ?? now;
    made.push({
      index,
      weapon,
      firedAt,
      pierced: shot.pieces.map(({ met }) => scenePointOfVoxels(met)),
      to: scenePointOfVoxels(shot.to),
    });
    names.add(shotSoundName(weapon.shot));
    if (shot.pieces.length > 0) {
      const { chunks, sounds } = wreckageOf(shown, shot, weapon, index);
      thrown.push({ at: firedAt, chunks });
      for (const sound of sounds) {
        names.add(sound);
      }
    }
  });
  const sounds = [...names].filter((name) => now - (fire.heard[name] ?? -Infinity) >= SOUND_EVERY);
  // By no Tick, so that the rules check the state once and then hold it for one of their own.
  const after = thrown.length === 0 ? null : tools.advanceTacticalCombat({ ...state, broken }, 0);
  return {
    state: after?.ok === true ? after.value : state,
    fire: {
      made: fire.made + times.length,
      ready: Math.max(ready, state.time),
      shots: [...fire.shots.filter((shot) => isSeen(shot, now)), ...made],
      thrown: keptChunks([...fire.thrown, ...thrown]),
      heard: { ...fire.heard, ...Object.fromEntries(sounds.map((name) => [name, now])) },
    },
    sounds,
  };
}

/** Whether something of a shot is still seen at a time, in Time Units. */
const isSeen = ({ firedAt, weapon }: RailShot, time: number): boolean =>
  (time - firedAt) * weapon.pace < SHOT_EFFECT_TIME;

/** Where a shot without a stray would end that is pointed there, by which the aim line is drawn; null where it has no line. */
export function railAim(
  tools: CombatTools,
  state: TacticalCombatState,
  combatant: string,
  pointed: Pointed,
): ScenePoint | null {
  const answer = tools.getPiercingShots(state, combatant, [
    askedOf(pointed, { radius: 0, aside: 0, upward: 0 }),
  ]);
  const shot = answer.ok ? answer.value.shots[0] : undefined;
  return shot === undefined || (shot.from.x === shot.to.x && shot.from.y === shot.to.y)
    ? null
    : scenePointOfVoxels(shot.to);
}

const DEGREES = 180 / Math.PI;

/** The figure of a Combatant with a rail weapon at the shoulder, turned toward a point, with its aim line. */
const aimedAt = ({ hip: _, ...figure }: FigurePose, weapon: RailWeapon, at: ScenePoint): FigurePose => ({
  ...figure,
  shot: weapon.held,
  raised: 1,
  facing: Math.atan2(at.x - figure.x - 0.5, at.z - figure.y - 0.5),
  aim: { target: at, spread: weapon.aside * DEGREES },
});

/** The same as it is drawn: each shot kicks the weapon back for a moment. */
export function railPose(
  figure: FigurePose,
  weapon: RailWeapon,
  aim: ScenePoint | null,
  fire: RailFire,
  time: number,
): FigurePose {
  const last = fire.shots.at(-1);
  const since = last === undefined ? Infinity : (time - last.firedAt) * last.weapon.pace;
  return {
    ...(aim === null ? { ...figure, shot: weapon.held } : aimedAt(figure, weapon, aim)),
    kick: Math.max(0, 1 - since / 3),
  };
}

/**
 * The shots as the Map view draws those of a Weapon: each is a beam in parts, from the muzzle to the first Piece that it
 * pierced, and on from Piece to Piece to where it ended, so that it glows and raises dust at each of them.
 */
export function railShotEffects(fire: RailFire, figure: FigurePose, time: number): ShotEffect[] {
  return fire.shots
    .filter((shot) => isSeen(shot, time))
    .flatMap(({ index, weapon, firedAt, pierced, to }) => {
      const muzzle = muzzlePoint(aimedAt(figure, weapon, to));
      const ends = [
        ...pierced
          .filter((at) => Math.hypot(at.x - muzzle.x, at.z - muzzle.z) > PIERCED_FROM)
          .slice(0, PIERCED_SHOWN),
        to,
      ];
      return ends.map((target, place): ShotEffect => ({
        firedAt,
        muzzle: ends[place - 1] ?? muzzle,
        target,
        shot: weapon.shot,
        hit: place < ends.length - 1,
        stopped: place < ends.length - 1,
        first: place === 0,
        damage: weapon.damage,
        index: index * (PIERCED_SHOWN + 1) + place,
        shooterId: figure.id,
        targetId: null,
        harm: null,
        pace: weapon.pace,
      }));
    });
}
