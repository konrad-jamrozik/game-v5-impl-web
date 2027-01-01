/**
 * CSIM, Blasts on the Map view: what an Explosive looks like on the Map view: as it is under way from its Release to
 * its Blast, the Blast by its `blast`, the chunks it throws and the rubble and the scorch they leave, and the flames
 * over a Burning Tile. Every part is a function of what the Tactical log holds of the Explosive and of the time of the
 * Tactical combat alone, in Time Units, so that a Blast always looks the same, a paused Tactical combat holds it
 * still, and the slider of the replay moves it forward and back. Nothing here reads a clock, a browser, or a rule.
 *
 * East is +x, south is +z, and up is +y, in metres, as in `combat-view.ts`.
 */
import type { BlastLook, Delivery, PieceRubble, TilePosition } from '../../engine/index.ts';
import { hash } from '../../simulators/hash.ts';
import type { FloorPoint, ScenePoint, Solid } from './combat-view.ts';
import { ELERIUM_GLOWS, eleriumShapes, isEleriumBody, type EleriumBody } from './elerium-shapes.ts';
import type { Box } from './map-model.ts';
import { FLASH_LEAST, SHOT_TIMES, type ShotHarm } from './shot-effects.ts';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;
/** A share that starts fast and ends gently. */
const easedOut = (share: number, power = 2): number => 1 - (1 - clamp01(share)) ** power;
const FULL_TURN = Math.PI * 2;

/** What falls gains this much speed downward in each Time Unit, in metres a Time Unit: as on the ground, at 10 Time Units a second. */
const GRAVITY = 0.0981;

// ---------------------------------------------------------------------------------------------------------------
// What is drawn

/**
 * How hot something glows, from 0, a dark red, over orange and yellow, to 1, a pale yellow; above 1 it is white. The
 * scene gives each heat its colour.
 */
type Heat = number;

/** A glowing ball: `glow` is how bright it is, from 0 to 1. */
interface BlastBall {
  readonly at: ScenePoint;
  readonly radius: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A glowing line between two points, e.g. a spark. */
interface BlastStreak {
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A tongue of flame: a cone that glows, from the middle of its base to its tip, `width` wide at its base. */
interface BlastTongue {
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A glow over the floor of a Tile, by the middle of the Tile. */
interface BlastGlow {
  readonly x: number;
  readonly z: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A puff of smoke, or of dust: `tone` is how light it is, from 0, black, to 1. */
interface BlastSmoke {
  readonly at: ScenePoint;
  readonly radius: number;
  readonly opacity: number;
  readonly tone: number;
  /** Whether it is dust, which has the colour of the ground. */
  readonly dust: boolean;
}

/** A ring that glows on the floor around a point: `glow` is how bright it is, from 0 to 1. */
interface BlastRing {
  readonly at: FloorPoint;
  readonly radius: number;
  readonly glow: number;
}

/** The bubble of a Blast: a ball of light that swells from the Blast point as it fades. */
interface BlastBubble {
  readonly at: ScenePoint;
  readonly radius: number;
  readonly glow: number;
}

/** A round mark of soot on the floor. */
interface BlastScorch {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/**
 * A light that a Blast or flames throw on what is around them: `strength` is the intensity of a point light, `reach`
 * in metres, and `decay` how fast it falls off within that reach. It has the colour given, or else that of its heat.
 */
export interface BlastLight {
  readonly at: ScenePoint;
  readonly strength: number;
  readonly reach: number;
  readonly decay: number;
  readonly heat: Heat;
  readonly colour: string | null;
}

/**
 * CSIM, Blasts on the Map view: the puffs of the Blasts, each a disc that faces the camera, written one after another
 * as the graphics card reads them: where its middle is; its colour, i.e. the light it gives plus the colour of the
 * smoke it is times how opaque that smoke is, and its opacity; how wide it is, in metres; and `fx`: how far it is
 * turned, a number of its own, how far through its life it is, from 0 to 1, and 1 where its rim billows or 0 where
 * it is a soft glow. Only the first `count` are drawn.
 */
export interface Puffs {
  count: number;
  readonly most: number;
  readonly position: Float32Array;
  readonly colour: Float32Array;
  readonly size: Float32Array;
  readonly fx: Float32Array;
}

/** CSIM, Blasts on the Map view: the sparks, each a streak from its head to its tail, with the colour of each end. */
export interface Sparks {
  count: number;
  readonly most: number;
  readonly position: Float32Array;
  readonly colour: Float32Array;
}

/** At most this many puffs and this many sparks are drawn at once; of more, those of each Blast are thinned out. */
const PUFFS_MOST = 5000;
const SPARKS_MOST = 900;

/** Room for the puffs, and for the sparks, of the Blasts drawn at one time. */
export const puffsOf = (most = PUFFS_MOST): Puffs => ({
  count: 0,
  most,
  position: new Float32Array(most * 3),
  colour: new Float32Array(most * 4),
  size: new Float32Array(most),
  fx: new Float32Array(most * 4),
});
export const sparksOf = (most = SPARKS_MOST): Sparks => ({
  count: 0,
  most,
  position: new Float32Array(most * 6),
  colour: new Float32Array(most * 6),
});

/** What a part of an Explosive, or of what a figure holds over a Release, is made of, by which it has its colour. */
export type ShapeColour =
  | 'frag'
  | 'can'
  | 'canister'
  | 'rocket'
  | 'nose'
  | 'pack'
  | 'tube'
  | 'shell'
  | 'brace'
  | 'elerium';

/** What an Explosive is shaped by: its `blast`, or for one that the Game build does not have a body of its own. */
export type ExplosiveBody = BlastLook | EleriumBody;

/**
 * One solid of an Explosive: a ball around `from`, or a box, a cylinder, a cone, or a crystal whose axis runs from `from`
 * to `to`, the cone with its point at `to`. `width` is how wide it is across that axis. A crystal glows.
 */
export interface BlastShape {
  readonly shape: 'ball' | 'box' | 'cylinder' | 'cone' | 'crystal';
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly colour: ShapeColour;
}

/**
 * A chunk as it is drawn: its solid, the PieceMaterial it is of, by its identifier and by its `color`, a number of
 * its own, by which it shows a place of the pattern of its PieceMaterial, and how dark it is, from 0 to 1.
 */
interface BlastSolid {
  readonly solid: Solid;
  readonly colour: string;
  readonly material: string;
  readonly place: number;
  readonly shade: number;
}

/** Everything drawn of some Explosives and of the flames at one time. */
interface BlastParts {
  readonly shapes: BlastShape[];
  /** The chunks that fly, and the rubble. */
  readonly chunks: BlastSolid[];
  /** What glows of the Explosives under way and of the flames. */
  readonly balls: BlastBall[];
  readonly streaks: BlastStreak[];
  /** Flames: the tongues of flame over the Burning Tiles, and the glow on the floor of each. */
  readonly tongues: BlastTongue[];
  readonly glows: BlastGlow[];
  /** The smoke of the trail of a rocket and of the flames. */
  readonly smoke: BlastSmoke[];
  /** The Blasts: their puffs of fire, smoke, and dust, their flashes and embers, and their sparks. */
  readonly puffs: Puffs;
  readonly sparks: Sparks;
  readonly rings: BlastRing[];
  readonly bubbles: BlastBubble[];
  readonly scorch: BlastScorch[];
  readonly lights: BlastLight[];
  /** Light and shake: how far the camera is moved, to its right and up, in metres. */
  shake: { x: number; y: number };
  /** The flash over the whole Map view: how opaque it is, from 0 to 1. */
  flash: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Chunks and rubble

/**
 * CSIM, Blasts on the Map view, Breaking: one chunk, a part of the Voxel columns that a Blast broke. It stands where
 * its Voxel columns stood, flies from the Blast point, falls, tumbles, hops once, and comes to lie as rubble.
 */
interface BlastChunk {
  /** The PieceMaterial it is of, by its `color` and by its identifier, a number of its own, and how dark the soot leaves it. */
  readonly colour: string;
  readonly material: string;
  readonly place: number;
  readonly shade: number;
  /** Its size: across, along its length, which is upright while it stands, and through. */
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  /** Where its middle is while it stands, and how it is turned around the upright axis. */
  readonly from: ScenePoint;
  readonly turn: number;
  /** How fast it flies over the floor, and upward as it starts, in metres a Time Unit. */
  readonly speed: FloorPoint;
  readonly rise: number;
  /** How many Time Units after the Blast it lands, how fast it then hops upward, and when it comes to lie. */
  readonly lands: number;
  readonly hop: number;
  readonly rests: number;
  /** How far it has tipped over once it lies, in radians: a quarter turn and whole turns. */
  readonly tumble: number;
  /** As it lies. */
  readonly lying: BlastSolid;
}

/** Breaking: a Blast throws at most this many chunks, and the Map view draws at most this many chunks and rubble. */
const CHUNKS_OF_A_BLAST = 220;
const RUBBLE_MOST = 1500;
/**
 * Breaking: a chunk is about this long, in metres, where the Blast breaks few enough Voxel columns, and about this
 * share of that across.
 */
const CHUNK_LENGTH = 0.5;
const CHUNK_WIDTH = 0.6;

/** How high the middle of a chunk is at least while it is tipped this far, so that it never sinks into the floor. */
function clearOf(chunk: Pick<BlastChunk, 'sizeY' | 'sizeZ'>, pitch: number): number {
  return (chunk.sizeY / 2) * Math.abs(Math.cos(pitch)) + (chunk.sizeZ / 2) * Math.abs(Math.sin(pitch));
}

/**
 * CSIM, Blasts on the Map view, Breaking: the chunks of the Voxel columns that a Blast broke, which `boxes` holds as
 * `columnBoxes` of `map-model.ts` draws them standing. Each box is cut along its length and along its height into
 * chunks, fewer and longer the more broke, and of more boxes than a Blast throws chunks only some are thrown. A chunk
 * near the Blast point flies far and tumbles, and one that only fell with its Piece drops where it stood. None comes
 * to lie outside the Combat map, which is `width` Tiles wide and `height` high. `seed` tells one Blast from another, so
 * that each throws its chunks its own way.
 */
export function chunksOf(
  boxes: readonly Box[],
  blast: {
    readonly seed: number;
    readonly point: FloorPoint;
    readonly breachRadius: number;
    readonly look: BlastLook;
  },
  bounds: { readonly width: number; readonly height: number },
): BlastChunk[] {
  return cutIntoChunks(
    boxes,
    { seed: blast.seed, most: CHUNKS_OF_A_BLAST, longest: 4, power: BURSTS[blast.look].throw },
    bounds,
    (from, chance) => {
      const dx = from.x - blast.point.x;
      const dz = from.z - blast.point.z;
      const far = Math.hypot(dx, dz);
      return {
        // 1 at the Blast point, and 0 from the breach radius on, where a Voxel column only fell with its Piece.
        near: clamp01(1 - far / Math.max(0.01, blast.breachRadius)),
        away: (far > 0.01 ? Math.atan2(dz, dx) : chance(1) * FULL_TURN) + (chance(2) - 0.5) * 1.1,
      };
    },
  );
}

/** Rail weapons: of what a shot throws this share comes back toward the shooter, half as fast; the rest flies on along its line. */
const SHOT_BACK = 0.25;

/**
 * CSIM, Demolition simulator, Rail weapons: the chunks of the lumps that a shot tore out of a Piece, at most `most` of
 * them. They are thrown out on the far side, toward `toward`, one metre long, at about `speed` metres a Time Unit.
 */
export const chunksOfShot = (
  lumps: readonly Box[],
  shot: { readonly seed: number; readonly toward: ScenePoint; readonly speed: number; readonly most: number },
  bounds: { readonly width: number; readonly height: number },
): BlastChunk[] =>
  cutIntoChunks(
    lumps,
    { ...shot, longest: CHUNK_LENGTH, power: 1, rises: [0.08, 0.26] },
    bounds,
    (_, chance) => {
      const isBack = chance(1) < SHOT_BACK;
      return {
        near: 1,
        away: Math.atan2(shot.toward.z, shot.toward.x) + (isBack ? Math.PI : 0) + (chance(2) - 0.5) * 0.9,
        speed: shot.speed * (0.35 + chance(12)) * (isBack ? 0.5 : 1),
      };
    },
  );

/** CSIM, Demolition simulator, Roofs: the chunks of what comes down by itself, at most `most` of them. */
export const chunksOfFall = (
  boxes: readonly Box[],
  fall: { readonly seed: number; readonly most: number },
  bounds: { readonly width: number; readonly height: number },
): BlastChunk[] =>
  cutIntoChunks(boxes, { ...fall, longest: 4, power: 1 }, bounds, (_, chance) => ({
    near: 0,
    away: chance(1) * FULL_TURN,
  }));

/**
 * Cuts boxes into chunks, at most `most` of them and none much longer than `longest` metres. `flies` tells of a chunk,
 * by where its middle stands, which way over the floor it flies, and how hard it is thrown, from 0, where it only falls,
 * to 1. How fast it then flies over the floor and upward follows from that, unless `speed` and `rises`, the least and
 * how much more by chance, tell it, in metres a Time Unit.
 */
function cutIntoChunks(
  boxes: readonly Box[],
  cut: {
    readonly seed: number;
    readonly most: number;
    readonly longest: number;
    readonly power: number;
    readonly rises?: readonly [least: number, more: number];
  },
  bounds: { readonly width: number; readonly height: number },
  flies: (
    from: ScenePoint,
    chance: (salt: number) => number,
  ) => { readonly near: number; readonly away: number; readonly speed?: number },
): BlastChunk[] {
  if (boxes.length === 0) {
    return [];
  }
  const { seed, most, longest, power, rises } = cut;
  // A box that is longer toward the south than toward the east is cut along that length, and its chunks are turned.
  const columns = boxes.map((box) => ({ box, turned: box.sizeZ > box.sizeX }));
  // As long as the chunks may be for the Blast to throw no more than it may; then only some boxes are thrown.
  let length = CHUNK_LENGTH;
  const cuts = (high: number): number => Math.max(1, Math.round(high / length));
  const across = (long: number): number => Math.max(1, Math.round(long / (length * CHUNK_WIDTH)));
  const count = (): number =>
    columns.reduce(
      (sum, { box, turned }) => sum + cuts(box.sizeY) * across(turned ? box.sizeZ : box.sizeX),
      0,
    );
  while (count() > most && length < longest) {
    length *= 1.25;
  }
  const every = Math.max(1, Math.ceil(count() / most));
  const chunks: BlastChunk[] = [];
  let place = 0;
  for (const { box, turned } of columns) {
    const long = turned ? box.sizeZ : box.sizeX;
    const wide = across(long);
    const parts = cuts(box.sizeY);
    const high = box.sizeY / parts;
    for (let piece = 0; piece < wide * parts; piece += 1) {
      place += 1;
      if ((place - 1) % every !== 0) {
        continue;
      }
      const part = piece % parts;
      const along = -long / 2 + (long / wide) * (Math.floor(piece / parts) + 0.5);
      const chance = (salt: number): number => hash(seed * 977 + chunks.length, salt);
      const from: ScenePoint = {
        x: box.x + (turned ? 0 : along),
        y: box.y - box.sizeY / 2 + high * (part + 0.5),
        z: box.z + (turned ? along : 0),
      };
      const { near, away, speed: thrown } = flies(from, chance);
      const chunk = {
        sizeX: (long / wide) * Math.min(every, 2),
        sizeY: high,
        sizeZ: turned ? box.sizeX : box.sizeZ,
      };
      // As it lies: tipped over onto its side, a little askew, and turned any way.
      const tips = chance(8) < 0.5 ? -1 : 1;
      const askew = (chance(10) - 0.5) * 0.3;
      const lyingPitch = tips * (Math.PI / 2 + askew);
      const turn = turned ? Math.PI / 2 : 0;
      const low = clearOf(chunk, lyingPitch);
      // It flies up and out, lands, and hops once, a third as fast as it came down.
      const rise =
        rises === undefined
          ? power * (0.08 + 0.3 * near * chance(4)) + 0.04 * chance(5)
          : rises[0] + rises[1] * chance(4);
      const lands = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * Math.max(0, from.y - low))) / GRAVITY;
      const hop = 0.3 * Math.abs(rise - GRAVITY * lands);
      const rests = lands + (2 * hop) / GRAVITY;
      // Over the floor it slides half as fast while it hops, and it comes to lie on the Combat map.
      const flown = lands + (rests - lands) / 2;
      const speed = thrown ?? power * (0.03 + 0.3 * near) * (0.5 + chance(3));
      const rest = {
        x: Math.min(bounds.width - 0.15, Math.max(0.15, from.x + Math.cos(away) * speed * flown)),
        z: Math.min(bounds.height - 0.15, Math.max(0.15, from.z + Math.sin(away) * speed * flown)),
      };
      const shade = clamp01(1 - 0.5 * near * (0.5 + 0.5 * chance(9)) - 0.1 * chance(11));
      const own = seed * 977 + chunks.length;
      chunks.push({
        colour: box.colour,
        material: box.material,
        place: own,
        shade,
        ...chunk,
        from,
        turn,
        speed: { x: (rest.x - from.x) / flown, z: (rest.z - from.z) / flown },
        rise,
        lands,
        hop,
        rests,
        tumble: lyingPitch + tips * FULL_TURN * Math.round(near * 2 * chance(7)),
        lying: {
          solid: {
            x: rest.x,
            y: low,
            z: rest.z,
            ...chunk,
            turn: turn + (chance(6) - 0.5) * FULL_TURN * (0.3 + near),
            pitch: lyingPitch,
          },
          colour: box.colour,
          material: box.material,
          place: own,
          shade,
        },
      });
    }
  }
  return chunks;
}

/** Glass: a Blast throws at most this many specks of glass. */
const SPECKS_OF_A_BLAST = 140;
/** Glass: a speck is about this large and this thin, in metres, and a pane gives one for each so many metres of its height. */
const SPECK = { size: 0.06, thin: 0.015, every: 0.16 } as const;

/**
 * CSIM, Blasts on the Map view, Glass: the specks into which the glass shatters that `boxes` holds, each box a part
 * of a Voxel column. A speck flies from the Blast point, the further the nearer it stood, falls, and lies flat on the
 * floor. None comes to lie outside the Combat map.
 */
export function specksOf(
  boxes: readonly Box[],
  blast: { readonly seed: number; readonly point: FloorPoint; readonly blastRadius: number },
  bounds: { readonly width: number; readonly height: number },
): BlastChunk[] {
  const counts = boxes.map((box) => Math.max(1, Math.round(box.sizeY / SPECK.every)));
  const every = Math.max(1, Math.ceil(counts.reduce((sum, count) => sum + count, 0) / SPECKS_OF_A_BLAST));
  const specks: BlastChunk[] = [];
  let place = 0;
  boxes.forEach((box, index) => {
    const parts = counts[index] ?? 1;
    for (let part = 0; part < parts; part += 1) {
      place += 1;
      if ((place - 1) % every !== 0) {
        continue;
      }
      const own = blast.seed * 613 + specks.length;
      const chance = (salt: number): number => hash(own, salt + 40);
      const from: ScenePoint = {
        x: box.x + (chance(1) - 0.5) * box.sizeX,
        y: box.y - box.sizeY / 2 + (box.sizeY / parts) * (part + chance(2)),
        z: box.z + (chance(3) - 0.5) * box.sizeZ,
      };
      const dx = from.x - blast.point.x;
      const dz = from.z - blast.point.z;
      const far = Math.hypot(dx, dz);
      const near = clamp01(1 - far / Math.max(0.01, blast.blastRadius));
      const away = (far > 0.01 ? Math.atan2(dz, dx) : chance(4) * FULL_TURN) + (chance(5) - 0.5) * 0.9;
      const size = SPECK.size * (0.5 + chance(6));
      const speck = { sizeX: size, sizeY: size * (0.6 + 0.8 * chance(7)), sizeZ: SPECK.thin };
      // As it lies: flat on the floor, turned any way.
      const lyingPitch = Math.PI / 2;
      const low = clearOf(speck, lyingPitch);
      const rise = (0.02 + 0.07 * chance(8)) * (0.4 + near);
      const lands = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * Math.max(0, from.y - low))) / GRAVITY;
      const speed = (0.03 + 0.16 * near) * (0.4 + chance(9));
      const rest = {
        x: Math.min(bounds.width - 0.05, Math.max(0.05, from.x + Math.cos(away) * speed * lands)),
        z: Math.min(bounds.height - 0.05, Math.max(0.05, from.z + Math.sin(away) * speed * lands)),
      };
      const look = { colour: box.colour, material: box.material, place: own, shade: 1 };
      specks.push({
        ...look,
        ...speck,
        from,
        turn: chance(10) * FULL_TURN,
        speed: { x: (rest.x - from.x) / lands, z: (rest.z - from.z) / lands },
        rise,
        lands,
        hop: 0,
        rests: lands,
        tumble: lyingPitch + FULL_TURN * Math.round(2 * chance(11)),
        lying: {
          solid: { x: rest.x, y: low, z: rest.z, ...speck, turn: chance(12) * FULL_TURN, pitch: lyingPitch },
          ...look,
        },
      });
    }
  });
  return specks;
}

/**
 * CSIM, Blasts on the Map view, Breaking: a chunk this many Time Units after its Blast: it flies from where it
 * stood, falls, tumbles, hops once where it lands, and lies as rubble from then on.
 */
function chunkSolid(chunk: BlastChunk, age: number): BlastSolid {
  if (age >= chunk.rests) {
    return chunk.lying;
  }
  const since = Math.max(0, age);
  const share = chunk.rests > 0 ? since / chunk.rests : 1;
  const pitch = chunk.tumble * share ** 0.9;
  const hopped = since - chunk.lands;
  const over = hopped <= 0 ? since : chunk.lands + hopped / 2;
  const high =
    hopped <= 0
      ? chunk.from.y + chunk.rise * since - (GRAVITY / 2) * since * since
      : chunk.lying.solid.y + chunk.hop * hopped - (GRAVITY / 2) * hopped * hopped;
  return {
    solid: {
      x: chunk.from.x + chunk.speed.x * over,
      y: Math.max(high, clearOf(chunk, pitch)),
      z: chunk.from.z + chunk.speed.z * over,
      sizeX: chunk.sizeX,
      sizeY: chunk.sizeY,
      sizeZ: chunk.sizeZ,
      turn: lerp(chunk.turn, chunk.lying.solid.turn, share),
      pitch,
    },
    colour: chunk.colour,
    material: chunk.material,
    place: chunk.place,
    shade: chunk.shade,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// One Explosive

/**
 * CSIM, Blasts on the Map view: one Explosive as the Map view draws it, from its Release on: under way until its
 * Blast, then the Blast, and from then on the rubble and the scorch it left. Each time is in Time Units of the
 * Tactical combat.
 */
export interface BlastEffect {
  /** The place of its Release in the Tactical log, from which what differs from one Explosive to another follows. */
  readonly index: number;
  /** The `blast`, the body, and the `delivery` of the Explosive. */
  readonly look: BlastLook;
  readonly body: ExplosiveBody;
  readonly delivery: Delivery;
  /** When its Release took effect, when its flight ended, and when it bursts. */
  readonly releasedAt: number;
  readonly landsAt: number;
  readonly burstsAt: number;
  /** Whether the Tactical log holds its Blast: one that has not burst is drawn under way, and of it nothing else. */
  readonly burst: boolean;
  /** Where it left the Combatant that sent it, and its Blast point. */
  readonly from: ScenePoint;
  readonly point: ScenePoint;
  /** Size: its `breach_radius` and its `blast_radius`, in metres. */
  readonly breachRadius: number;
  readonly blastRadius: number;
  /** Breaking, and Glass: the chunks of what its Blast broke, and the specks of the glass it shattered. */
  readonly chunks: readonly BlastChunk[];
  /**
   * SOUNDS, Tactical combat Sounds, Breaking: each `breaks_as` of the PieceMaterials of the Voxels its Blast broke,
   * with `glass` also where it only shattered glass.
   */
  readonly broke: readonly PieceRubble[];
  /** The marks of soot its Blast left on the floor. */
  readonly scorch: readonly BlastScorch[];
  /** SOUNDS, Tactical combat Sounds, Rubble: whether its Blast made at least one Piece fall. */
  readonly fell: boolean;
  /** SOUNDS, Tactical combat Sounds, Flames: for how long the Tiles burn that its Blast left burning; null for none. */
  readonly burns: number | null;
}

/**
 * How each `blast` bursts, as the Blast lab draws it, in metres and in seconds of the lab, for the breach radius
 * `breach`: a Blast of another breach radius is drawn that much larger or smaller, apart from its rings. One whose
 * `breach` is null breaks nothing, and is drawn for the blast radius `blast`.
 */
interface Burst {
  readonly breach: number | null;
  readonly blast?: number;
  /** The fireball: how many puffs, how large and how fast they start, how long they live, for what share of their life they glow before they smoke, and how flat they spread, from 0, a half ball, to 1, over the floor. */
  readonly fire: number;
  readonly fireSize: number;
  readonly fireSpeed: number;
  readonly fireLife: number;
  readonly heat: number;
  readonly flat: number;
  /** The column of flame that rises over it: how many puffs. */
  readonly column: number;
  /** The smoke: how many puffs, how large, and how far from the Blast point they rise. */
  readonly smoke: number;
  readonly smokeSize: number;
  readonly smokeSpread: number;
  /** How light the smoke is at least, from 0, black, to 1. */
  readonly smokeTone: number;
  /** The sparks: how many, how fast, how long they live at most beyond a quarter of a second, how flat they fly, and whether they are orange. */
  readonly sparks: number;
  readonly sparkSpeed: number;
  readonly sparkLife: number;
  readonly sparkFlat: number;
  readonly orange: boolean;
  /** The dust that rolls out over the floor: how many puffs, and how fast. */
  readonly dust: number;
  readonly dustSpeed: number;
  /** The white flash: how wide. */
  readonly flash: number;
  readonly embers: number;
  /** The ring of the lab, of which the bubble is 0.62 as wide; and how many rings run out over the floor. */
  readonly ring: number;
  readonly rings: number;
  /** Light and shake: the strength of its light, how far it reaches, and for how long; how far the camera shakes. */
  readonly light: number;
  readonly reach: number;
  readonly lightLife: number;
  readonly shake: number;
  /** The flash over the whole Map view: how opaque at most; 0 for none. */
  readonly screen: number;
  /** How hard it throws chunks. */
  readonly throw: number;
}

/**
 * CSIM, Blasts on the Map view: the Blast of each `blast`.
 *
 * - `frag`: a white flash, a short fireball that turns to grey smoke, many sparks, and dust that rolls out over the
 *   floor.
 * - `incendiary`: a low burst of orange flame that spreads flat over the floor, with embers, little smoke, and no
 *   dust.
 * - `rocket`: a larger fireball under a rising column of flame and smoke, with sparks, dust, and embers.
 * - `charge`: the largest fireball, under a tall column of flame and thick smoke, with two rings on the floor and a
 *   flash over the whole Map view.
 * - `flash`: a wide white flash without a fireball, with a flash over the whole Map view, sparks, two rings on the
 *   floor, and a cloud of white smoke.
 */
const BURSTS: Readonly<Record<BlastLook, Burst>> = {
  frag: {
    breach: 1.15,
    fire: 22,
    fireSize: 0.55,
    fireSpeed: 3.4,
    fireLife: 0.9,
    heat: 0.3,
    flat: 0.2,
    column: 0,
    smoke: 14,
    smokeSize: 1.1,
    smokeSpread: 1.3,
    smokeTone: 0.09,
    sparks: 120,
    sparkSpeed: 18,
    sparkLife: 0.6,
    sparkFlat: 0.05,
    orange: false,
    dust: 16,
    dustSpeed: 5,
    flash: 3.2,
    embers: 0,
    ring: 2.8,
    rings: 1,
    light: 60,
    reach: 11.4,
    lightLife: 0.665,
    shake: 0.1,
    screen: 0,
    throw: 1,
  },
  incendiary: {
    breach: 0.75,
    fire: 60,
    fireSize: 0.6,
    fireSpeed: 5.5,
    fireLife: 1.3,
    heat: 0.6,
    flat: 0.75,
    column: 6,
    smoke: 10,
    smokeSize: 1,
    smokeSpread: 1,
    smokeTone: 0.09,
    sparks: 40,
    sparkSpeed: 7,
    sparkLife: 1.1,
    sparkFlat: 0.5,
    orange: true,
    dust: 0,
    dustSpeed: 0,
    flash: 2.4,
    embers: 30,
    ring: 1.6,
    rings: 1,
    light: 40,
    reach: 8.25,
    lightLife: 0.59,
    shake: 0.04,
    screen: 0,
    throw: 0.6,
  },
  rocket: {
    breach: 1.9,
    fire: 46,
    fireSize: 0.9,
    fireSpeed: 5.5,
    fireLife: 1.2,
    heat: 0.34,
    flat: 0.15,
    column: 10,
    smoke: 30,
    smokeSize: 1.6,
    smokeSpread: 2.1,
    smokeTone: 0.09,
    sparks: 170,
    sparkSpeed: 22,
    sparkLife: 0.6,
    sparkFlat: 0.05,
    orange: false,
    dust: 30,
    dustSpeed: 8,
    flash: 5.5,
    embers: 20,
    ring: 4.6,
    rings: 1,
    light: 120,
    reach: 14.1,
    lightLife: 0.755,
    shake: 0.22,
    screen: 0.12,
    throw: 1.3,
  },
  charge: {
    breach: 3.1,
    fire: 90,
    fireSize: 1.3,
    fireSpeed: 8,
    fireLife: 1.5,
    heat: 0.36,
    flat: 0.1,
    column: 34,
    smoke: 60,
    smokeSize: 2.2,
    smokeSpread: 3.3,
    smokeTone: 0.09,
    sparks: 260,
    sparkSpeed: 27,
    sparkLife: 0.6,
    sparkFlat: 0.05,
    orange: false,
    dust: 60,
    dustSpeed: 12,
    flash: 9,
    embers: 60,
    ring: 7.5,
    rings: 2,
    light: 260,
    reach: 18.3,
    lightLife: 0.86,
    shake: 0.45,
    screen: 0.4,
    throw: 1.7,
  },
  flash: {
    breach: null,
    blast: 4.5,
    fire: 0,
    fireSize: 0,
    fireSpeed: 0,
    fireLife: 0,
    heat: 0,
    flat: 0,
    column: 0,
    smoke: 18,
    smokeSize: 1.2,
    smokeSpread: 1.6,
    smokeTone: 0.62,
    sparks: 70,
    sparkSpeed: 15,
    sparkLife: 0.35,
    sparkFlat: 0.1,
    orange: false,
    dust: 0,
    dustSpeed: 0,
    flash: 8,
    embers: 0,
    ring: 5,
    rings: 2,
    light: 260,
    reach: 17,
    lightLife: 0.5,
    shake: 0.06,
    screen: 0.3,
    throw: 0,
  },
};

/** The `blast`s of the lab that break what they reach, from the least breach radius to the greatest. */
const BREACHING = Object.values(BURSTS)
  .flatMap((burst) => (burst.breach === null ? [] : [{ breach: burst.breach, burst }]))
  .sort((one, other) => one.breach - other.breach);

/** How large a Blast is drawn, where 1 is as large as the Blast lab draws it. */
function scaleOf(effect: Pick<BlastEffect, 'look' | 'breachRadius' | 'blastRadius'>): number {
  const { breach, blast } = BURSTS[effect.look];
  return breach === null ? effect.blastRadius / (blast ?? effect.blastRadius) : effect.breachRadius / breach;
}

/** The Blasts are drawn as the Blast lab draws them, a second of whose is this many Time Units: a second at the Speed 1×. */
export const LAB_SECOND = 10;

/** CSIM, Blasts on the Map view: how long parts of a Blast are seen, in Time Units from the Blast. */
const BLAST_TIMES = {
  /** Size: the first ring runs out to the blast radius in this time, and the second one, fainter, in this. */
  ring: 4.2,
  secondRing: 7.5,
  bubble: 2.4,
  /** The flash over the whole Map view. */
  screen: 4.2,
  /** The soot spreads over the floor in this time. */
  scorch: 2,
  /** A puff of the trail of smoke of a rocket is seen for this long. */
  trail: 12,
} as const;

/** CSIM, Blasts on the Map view: nothing of a Blast but its rubble and its scorch is seen this many Time Units after it. */
export const BLAST_SEEN = 64;

/** Light and shake: the camera shakes the less the longer ago the Blast was, by this much in a second of the lab. */
const SHAKE_FADE = 5.5;

/**
 * Light and shake: the colour of the light of a Blast, and that of a `flash`, how it falls off, and how its strength
 * falls over its life.
 */
const BLAST_LIGHT = { colour: '#ffb060', white: '#f2f6ff', decay: 1.4, fade: 2.2 } as const;

/**
 * Light and shake: a value of a Blast by its breach radius, e.g. the strength of its light, which runs straight between
 * the values of the `blast`s of the lab at their breach radii, so that it is the greater the greater the breach radius,
 * and is that of the lab where a breach radius is that of the lab. One of a Blast that breaks nothing is that of the
 * lab times how large it is drawn.
 */
function byBreach(
  effect: Pick<BlastEffect, 'look' | 'breachRadius' | 'blastRadius'>,
  value: (burst: Burst) => number,
): number {
  const { breachRadius } = effect;
  if (BURSTS[effect.look].breach === null) {
    return value(BURSTS[effect.look]) * scaleOf(effect);
  }
  const first = BREACHING[0] as (typeof BREACHING)[number];
  const last = BREACHING[BREACHING.length - 1] as (typeof BREACHING)[number];
  if (breachRadius <= first.breach) {
    return (value(first.burst) * Math.max(0, breachRadius)) / first.breach;
  }
  for (let stop = 1; stop < BREACHING.length; stop += 1) {
    const high = BREACHING[stop] as (typeof BREACHING)[number];
    const low = BREACHING[stop - 1] as (typeof BREACHING)[number];
    if (breachRadius <= high.breach) {
      return lerp(
        value(low.burst),
        value(high.burst),
        (breachRadius - low.breach) / (high.breach - low.breach),
      );
    }
  }
  return (value(last.burst) * breachRadius) / last.breach;
}

/**
 * The marks of soot that a Blast with this breach radius leaves around its Blast point: one wide, and some beside it. A
 * `flash` leaves none.
 */
export function scorchOf(
  look: BlastLook,
  seed: number,
  point: FloorPoint,
  breachRadius: number,
): BlastScorch[] {
  if (look === 'flash') {
    return [];
  }
  const marks: BlastScorch[] = [{ x: point.x, z: point.z, radius: Math.max(0.7, breachRadius * 1.15) }];
  for (let mark = 0; mark < 5; mark += 1) {
    const chance = (salt: number): number => hash(seed * 61 + mark, salt);
    const around = chance(1) * FULL_TURN;
    const out = breachRadius * (0.7 + 0.6 * chance(2));
    marks.push({
      x: point.x + Math.cos(around) * out,
      z: point.z + Math.sin(around) * out,
      radius: Math.max(0.3, breachRadius * (0.3 + 0.3 * chance(3))),
    });
  }
  return marks;
}

const noParts = (puffs: Puffs, sparks: Sparks): BlastParts => {
  puffs.count = 0;
  sparks.count = 0;
  return {
    shapes: [],
    chunks: [],
    balls: [],
    streaks: [],
    tongues: [],
    glows: [],
    smoke: [],
    puffs,
    sparks,
    rings: [],
    bubbles: [],
    scorch: [],
    lights: [],
    shake: { x: 0, y: 0 },
    flash: 0,
  };
};

// ---------------------------------------------------------------------------------------------------------------
// Under way

/** How large the body of each Explosive is drawn, in metres: larger than it is, so that it is seen from afar. */
const BODY = {
  ball: 0.11,
  can: { long: 0.3, wide: 0.15 },
  canister: { long: 0.26, wide: 0.1 },
  rocket: { long: 0.5, wide: 0.11, nose: 0.2, fins: 0.2 },
  pack: { long: 0.34, wide: 0.2 },
} as const;

/** A thrown Explosive with a fuse lands this far short of its Blast point at most, and hops this high and this long. */
const HOP = { short: 0.45, high: 0.22, time: 2.5 } as const;
/**
 * A thrown Explosive rises over the straight line from where it leaves to where it lands by this many metres at the
 * middle of its flight, and this many more for each metre it flies, so that it passes a Wall, 2.53 metres high, half
 * a Tile from the Combatant that throws it.
 */
const LOB = { high: 2.5, perMetre: 0.1 } as const;

/** Where an Explosive under way is at a time, and which way it then flies. */
function underWayAt(
  effect: BlastEffect,
  time: number,
): { readonly at: ScenePoint; readonly toward: ScenePoint } {
  const { from, point } = effect;
  const dx = point.x - from.x;
  const dz = point.z - from.z;
  const flat = Math.hypot(dx, dz);
  const along = flat > 0 ? { x: dx / flat, z: dz / flat } : { x: 0, z: 1 };
  const level: ScenePoint = { x: along.x, y: 0, z: along.z };
  if (effect.delivery === 'set') {
    return { at: point, toward: level };
  }
  if (effect.delivery === 'launched') {
    // A rocket flies straight along its line, and is at its Blast point as it bursts.
    const flight = effect.burstsAt - effect.releasedAt;
    const share = flight > 0 ? clamp01((time - effect.releasedAt) / flight) : 1;
    const whole = Math.hypot(dx, point.y - from.y, dz);
    return {
      at: {
        x: lerp(from.x, point.x, share),
        y: lerp(from.y, point.y, share),
        z: lerp(from.z, point.z, share),
      },
      toward: whole > 0 ? { x: dx / whole, y: (point.y - from.y) / whole, z: dz / whole } : level,
    };
  }
  // A thrown one flies in an arc high over every Piece (TCOMBAT, Release): a lob that rises steeply, so that it clears
  // a Wall beside the Combatant that throws it. With a fuse it lands short of its Blast point, hops once, and lies there.
  const flight = effect.landsAt - effect.releasedAt;
  const fuse = effect.burstsAt - effect.landsAt;
  const short = fuse > 0 ? Math.min(HOP.short, flat * 0.3) : 0;
  const landing = { x: point.x - along.x * short, z: point.z - along.z * short };
  if (time < effect.landsAt && flight > 0) {
    const share = clamp01((time - effect.releasedAt) / flight);
    const arc = LOB.high + LOB.perMetre * flat;
    return {
      at: {
        x: lerp(from.x, landing.x, share),
        y: lerp(from.y, point.y, share) + arc * Math.sqrt(4 * share * (1 - share)),
        z: lerp(from.z, landing.z, share),
      },
      toward: level,
    };
  }
  const hop = short > 0 ? Math.min(HOP.time, fuse * 0.6) : 0;
  const share = hop > 0 ? clamp01((time - effect.landsAt) / hop) : 1;
  return {
    at: {
      x: lerp(landing.x, point.x, share),
      y: point.y + HOP.high * 4 * share * (1 - share),
      z: lerp(landing.z, point.z, share),
    },
    toward: level,
  };
}

const plus = (a: ScenePoint, b: ScenePoint, times: number): ScenePoint => ({
  x: a.x + b.x * times,
  y: a.y + b.y * times,
  z: a.z + b.z * times,
});

/**
 * CSIM, Blasts on the Map view: the solids of an Explosive by its `blast`: a small dark ball, a small can, a slimmer
 * pale one, a rocket, or a pack. It rests on `at`, a rocket flies along `toward`, and a can has turned end over end by
 * `spin`, in radians.
 */
export function explosiveShapes(
  look: ExplosiveBody,
  at: ScenePoint,
  toward: ScenePoint,
  spin = 0,
): BlastShape[] {
  if (isEleriumBody(look)) {
    return eleriumShapes(look, at, toward, spin);
  }
  if (look === 'frag') {
    const middle = { x: at.x, y: at.y + BODY.ball, z: at.z };
    return [{ shape: 'ball', from: middle, to: middle, width: BODY.ball * 2, colour: 'frag' }];
  }
  if (look === 'incendiary' || look === 'flash') {
    const colour = look === 'flash' ? 'canister' : 'can';
    const { long, wide } = BODY[colour];
    const axis = { x: toward.x * Math.cos(spin), y: Math.sin(spin), z: toward.z * Math.cos(spin) };
    const middle = { x: at.x, y: at.y + lerp(wide, long, Math.abs(Math.sin(spin))) / 2, z: at.z };
    return [
      {
        shape: 'cylinder',
        from: plus(middle, axis, -long / 2),
        to: plus(middle, axis, long / 2),
        width: wide,
        colour,
      },
    ];
  }
  if (look === 'rocket') {
    const middle = { x: at.x, y: Math.max(at.y, BODY.rocket.fins / 2), z: at.z };
    const tail = plus(middle, toward, -BODY.rocket.long / 2);
    const head = plus(middle, toward, BODY.rocket.long / 2);
    return [
      { shape: 'cylinder', from: tail, to: head, width: BODY.rocket.wide, colour: 'rocket' },
      {
        shape: 'cone',
        from: head,
        to: plus(head, toward, BODY.rocket.nose),
        width: BODY.rocket.wide,
        colour: 'nose',
      },
      {
        shape: 'cylinder',
        from: tail,
        to: plus(tail, toward, 0.08),
        width: BODY.rocket.fins,
        colour: 'nose',
      },
    ];
  }
  const middle = { x: at.x, y: at.y + BODY.pack.wide / 2, z: at.z };
  const across = { x: -toward.z, y: 0, z: toward.x };
  return [
    {
      shape: 'box',
      from: plus(middle, across, -BODY.pack.long / 2),
      to: plus(middle, across, BODY.pack.long / 2),
      width: BODY.pack.wide,
      colour: 'pack',
    },
  ];
}

/**
 * CSIM, Blasts on the Map view: an Explosive under way at a time: a small dark ball, a small can that tumbles, a
 * rocket with a flame at its tail, or a pack on the floor with a light that blinks, the faster the nearer its Blast.
 */
function addUnderWay(parts: BlastParts, effect: BlastEffect, time: number): void {
  const now = Math.min(time, effect.burstsAt);
  const { at, toward } = underWayAt(effect, now);
  const flies = now < effect.landsAt;
  // A can turns end over end while it flies, and lies on its side after.
  parts.shapes.push(...explosiveShapes(effect.body, at, toward, flies ? (now - effect.releasedAt) * 1.4 : 0));
  if (effect.look === 'rocket' && flies) {
    // The flame at its tail flickers.
    const tail = plus(
      { x: at.x, y: Math.max(at.y, BODY.rocket.fins / 2), z: at.z },
      toward,
      -BODY.rocket.long / 2,
    );
    const flicker = 0.75 + 0.25 * Math.sin(now * 9 + effect.index);
    parts.balls.push(
      { at: plus(tail, toward, -0.08), radius: 0.13 * flicker, heat: 1.1, glow: 0.9 },
      { at: plus(tail, toward, -0.26), radius: 0.1 * flicker, heat: 0.7, glow: 0.6 },
    );
    parts.streaks.push({
      from: tail,
      to: plus(tail, toward, -0.7 * flicker),
      width: 0.09,
      heat: 0.8,
      glow: 0.7,
    });
  }
  if (isEleriumBody(effect.body)) {
    addEleriumGlow(parts, effect.body, at, effect.burstsAt - now);
  } else if (effect.look === 'charge') {
    // The light of a pack blinks.
    parts.balls.push({
      at: { x: at.x, y: at.y + BODY.pack.wide + 0.03, z: at.z },
      radius: 0.07,
      heat: 0.3,
      glow: packLit(effect.burstsAt - now) ? 1 : 0.12,
    });
  }
}

/**
 * CSIM, Blasts on the Map view: how many times the light of an Explosive has blinked, this many Time Units before its
 * Blast: it blinks the faster the nearer the Blast is, about once in 4 Time Units at 30 before it and once in 1 at 5
 * before it. What it has made by a time grows by 1 / (0.4 + left / 8) a Time Unit, so it is a logarithm of what is left.
 */
const blinksBy = (left: number): number => -8 * Math.log(0.4 + Math.max(0, left) / 8);

/** Whether the light of a pack is lit, this many Time Units before its Blast. */
function packLit(left: number): boolean {
  const blinks = blinksBy(left);
  return blinks - Math.floor(blinks) < 0.5;
}

/** A puff that hangs where it is and stays as it is. */
const STILL_PUFF = {
  vx: 0,
  vy: 0,
  vz: 0,
  delay: 0,
  life: 1,
  drag: 0,
  lift: 0,
  heat: 0,
  grey: 0,
  opacity: 0,
  turn: 0,
  spin: 0,
  seed: 0,
} as const;

/** The glow around the crystal of Elerium: red, green, and blue, from 0 to 1, and the light it throws. */
const ELERIUM_GLOW = { puff: [0.42, 1, 0.2], light: '#8dff4f' } as const;

/**
 * CSIM, Demolition simulator: the glow of the Elerium in an Explosive under way and the light it throws on the floor,
 * which swell as the light of a pack blinks, and grow toward its Blast.
 */
function addEleriumGlow(parts: BlastParts, body: EleriumBody, at: ScenePoint, left: number): void {
  const glow = ELERIUM_GLOWS[body];
  const swell = 0.5 + 0.5 * Math.cos(blinksBy(left) * 2 * Math.PI);
  const nearing = 1 + 0.8 * Math.exp(-Math.max(0, left) / 3);
  const middle = { x: at.x, y: at.y + glow.high, z: at.z };
  if (parts.puffs.count < parts.puffs.most) {
    const puff: PuffPlan = {
      ...STILL_PUFF,
      ...middle,
      kind: GLOW,
      colour: ELERIUM_GLOW.puff,
      from: glow.wide,
      to: glow.wide,
      bright: (0.22 + 0.3 * swell) * nearing,
    };
    putPuff(parts.puffs, parts.puffs.count, puff, { x: 0, z: 0 }, 1, 0);
    parts.puffs.count += 1;
  }
  parts.lights.push({
    at: { ...middle, y: middle.y + 0.35 },
    strength: glow.strength * (0.5 + 0.5 * swell) * nearing,
    reach: glow.reach,
    decay: 1.6,
    heat: 0,
    colour: ELERIUM_GLOW.light,
  });
}

/** A rocket leaves a puff of its trail of smoke about this often along its line, in metres, and at most this many. */
const TRAIL = { step: 0.7, most: 60 } as const;

/** CSIM, Blasts on the Map view: the trail of smoke a rocket leaves along its line, which thins and rises. */
function addTrail(parts: BlastParts, effect: BlastEffect, time: number): void {
  const flight = effect.landsAt - effect.releasedAt;
  if (effect.look !== 'rocket' || flight <= 0 || time >= effect.landsAt + BLAST_TIMES.trail) {
    return;
  }
  const { from, point } = effect;
  const puffs = Math.min(
    TRAIL.most,
    Math.ceil(Math.hypot(point.x - from.x, point.y - from.y, point.z - from.z) / TRAIL.step),
  );
  for (let puff = 1; puff < puffs; puff += 1) {
    const left = time - (effect.releasedAt + (flight * puff) / puffs);
    if (left < 0 || left >= BLAST_TIMES.trail) {
      continue;
    }
    const at = underWayAt(effect, effect.releasedAt + (flight * puff) / puffs).at;
    const chance = hash(effect.index * 19 + puff, 3);
    parts.smoke.push({
      at: { x: at.x + (chance - 0.5) * 0.06 * left, y: at.y + 0.02 * left, z: at.z },
      radius: 0.1 + 0.03 * left * (0.7 + 0.6 * chance),
      opacity: 0.32 * clamp01(left / 0.5) * (1 - left / BLAST_TIMES.trail) ** 1.5,
      tone: 0.75,
      dust: false,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The Blast

/** What a puff is: fire that glows and turns to smoke, smoke, dust, the white flash, an ember, or a glow of its own colour. */
const FIRE = 0;
const SMOKE = 1;
export const DUST = 2;
const FLASH = 3;
const EMBER = 4;
export const GLOW = 5;

/**
 * One puff of a Blast, as the Blast lab sends it off, in metres and seconds of the lab: where it starts, beside the
 * Blast point over the floor and above the floor, how fast, how long it waits and then lives, how wide it is as it
 * starts and as it ends, how fast it slows, and how fast it rises (or falls); and how it looks: for how much of its
 * life fire glows, how light smoke is, how opaque dust or smoke is, how bright the flash is, and how it is turned.
 */
export interface PuffPlan {
  readonly kind: number;
  /** Rail weapons: the colour of a glow: red, green, and blue, from 0 to 1. */
  readonly colour?: readonly [number, number, number];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly delay: number;
  readonly life: number;
  readonly from: number;
  readonly to: number;
  readonly drag: number;
  readonly lift: number;
  readonly heat: number;
  readonly grey: number;
  readonly opacity: number;
  readonly bright: number;
  readonly turn: number;
  readonly spin: number;
  readonly seed: number;
}

/** One spark, as the Blast lab sends it off from the Blast point: how fast, and how long it lives. */
export interface SparkPlan {
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly life: number;
}

/** Everything of a Blast that the Blast lab sends off as it bursts, and for how long, in seconds of the lab, any of it is seen. */
interface BurstPlan {
  readonly puffs: readonly PuffPlan[];
  readonly sparks: readonly SparkPlan[];
  readonly lasts: number;
}

/** The sparks slow by this much in a second of the lab, fall by this much, and at the floor keep this much of their speed. */
const SPARK = { drag: 1.6, fall: 7, floor: 0.03, bounce: 0.4, slide: 0.6, tail: 0.03 } as const;
/** A puff never sinks below this height. */
const PUFF_FLOOR = 0.04;

/** The plan of each Blast, made once: it follows from the Blast alone. */
const plans = new WeakMap<BlastEffect, BurstPlan>();

/**
 * CSIM, Blasts on the Map view: the puffs and the sparks of a Blast as the Blast lab sends them off, each by numbers
 * of its own that follow from the place of the Explosive in the Tactical log, where the lab drew them at random.
 */
function planOf(effect: BlastEffect): BurstPlan {
  const made = plans.get(effect);
  if (made !== undefined) {
    return made;
  }
  const burst = BURSTS[effect.look];
  const base = Math.max(effect.point.y, 0.25);
  const puffs: PuffPlan[] = [];
  let part = 0;
  /** A number of its own for each part of each Blast. */
  const chanceOf =
    (part: number) =>
    (salt: number): number =>
      hash(effect.index * 7919 + part, salt);
  /** A direction over a half ball, the flatter toward the floor the greater `flat`. */
  const around = (chance: (salt: number) => number, flat: number, salt: number): [number, number, number] => {
    const angle = chance(salt) * FULL_TURN;
    const up = chance(salt + 1) * (1 - flat) + 0.04;
    const level = Math.sqrt(Math.max(0, 1 - up * up));
    return [Math.cos(angle) * level, up, Math.sin(angle) * level];
  };
  const puff = (
    kind: number,
    chance: (salt: number) => number,
    plan: Omit<PuffPlan, 'kind' | 'turn' | 'spin' | 'seed'>,
  ): void => {
    puffs.push({
      ...plan,
      kind,
      turn: chance(30) * FULL_TURN,
      spin: (chance(31) - 0.5) * 1.6,
      seed: chance(32),
    });
  };
  const resting = { vx: 0, vy: 0, vz: 0, delay: 0, drag: 0, lift: 0, heat: 0, grey: 0, opacity: 0 };
  // The white flash, at once, and a wider, fainter one after it.
  puff(FLASH, chanceOf(part++), {
    ...resting,
    x: 0,
    y: base + 0.2,
    z: 0,
    life: 0.13,
    from: burst.flash,
    to: burst.flash * 1.5,
    bright: 1.5,
  });
  puff(FLASH, chanceOf(part++), {
    ...resting,
    x: 0,
    y: base + 0.2,
    z: 0,
    life: 0.32,
    from: burst.flash * 0.5,
    to: burst.flash * 2.1,
    bright: 0.55,
  });
  // The fireball: puffs that burst out, slow, rise, glow, and turn to smoke.
  for (let fire = 0; fire < burst.fire; fire += 1) {
    const chance = chanceOf(part++);
    const [dx, dy, dz] = around(chance, burst.flat, 1);
    const speed = burst.fireSpeed * (0.25 + chance(3));
    const size = burst.fireSize * (0.5 + chance(4) * 0.5);
    puff(FIRE, chance, {
      ...resting,
      x: dx * 0.2,
      y: base + dy * 0.2,
      z: dz * 0.2,
      vx: dx * speed,
      vy: dy * speed,
      vz: dz * speed,
      life: burst.fireLife * (0.6 + chance(5) * 0.8),
      from: size,
      to: size * 2.6,
      drag: 3.2,
      lift: 1.6,
      heat: burst.heat * (0.7 + chance(6) * 0.6),
      bright: 1,
    });
  }
  // The column of flame that rises over a larger Blast.
  for (let column = 0; column < burst.column; column += 1) {
    const chance = chanceOf(part++);
    const size = burst.fireSize * (0.5 + chance(1) * 0.4);
    puff(FIRE, chance, {
      ...resting,
      x: (chance(2) - 0.5) * 0.6,
      y: base + chance(3) * 0.5,
      z: (chance(4) - 0.5) * 0.6,
      vx: (chance(5) - 0.5) * 1.5,
      vy: 3 + chance(6) * 5.5,
      vz: (chance(7) - 0.5) * 1.5,
      delay: chance(8) * 0.12,
      life: 1.6 + chance(9) * 1.3,
      from: size,
      to: size * 3,
      drag: 1.5,
      lift: 2.2,
      heat: 0.3,
      bright: 1,
    });
  }
  // The smoke, which billows up a moment later, spreads, and thins.
  for (let smoke = 0; smoke < burst.smoke; smoke += 1) {
    const chance = chanceOf(part++);
    const angle = chance(1) * FULL_TURN;
    const out = chance(2) * burst.smokeSpread * 0.7;
    puff(SMOKE, chance, {
      ...resting,
      x: Math.cos(angle) * out,
      y: 0.3 + chance(3) * 1.2,
      z: Math.sin(angle) * out,
      vx: Math.cos(angle) * 0.5,
      vy: 0.4 + chance(4) * 1.3,
      vz: Math.sin(angle) * 0.5,
      delay: 0.15 + chance(5) * 0.35,
      life: 2.5 + chance(6) * 3.2,
      from: burst.smokeSize * 0.6,
      to: burst.smokeSize * 2.2,
      drag: 1.2,
      lift: 0.25,
      grey: burst.smokeTone + chance(7) * 0.08,
      opacity: 0.5,
      bright: 1,
    });
  }
  // The dust, which rolls out low over the floor.
  for (let dust = 0; dust < burst.dust; dust += 1) {
    const chance = chanceOf(part++);
    const angle = chance(1) * FULL_TURN;
    const speed = burst.dustSpeed * (0.6 + chance(2) * 0.6);
    puff(DUST, chance, {
      ...resting,
      x: Math.cos(angle) * 0.3,
      y: 0.15,
      z: Math.sin(angle) * 0.3,
      vx: Math.cos(angle) * speed,
      vy: 0.3 + chance(3) * 0.5,
      vz: Math.sin(angle) * speed,
      life: 0.9 + chance(4) * 0.9,
      from: 0.5,
      to: 1.8 + chance(5),
      drag: 2.8,
      opacity: 0.3,
      bright: 1,
    });
  }
  // The embers, which fly up and glimmer.
  for (let ember = 0; ember < burst.embers; ember += 1) {
    const chance = chanceOf(part++);
    const [dx, dy, dz] = around(chance, 0.2, 1);
    const speed = 1 + chance(3) * 4;
    puff(EMBER, chance, {
      ...resting,
      x: 0,
      y: base + 0.3,
      z: 0,
      vx: dx * speed,
      vy: dy * speed + 1.5,
      vz: dz * speed,
      delay: chance(4) * 0.3,
      life: 1.5 + chance(5) * 2.5,
      from: 0.09,
      to: 0.05,
      drag: 1.2,
      lift: 0.5,
      bright: 1,
    });
  }
  // The sparks, which fly out low and fast.
  const sparks: SparkPlan[] = [];
  for (let spark = 0; spark < burst.sparks; spark += 1) {
    const chance = chanceOf(100_000 + spark);
    const [dx, dy, dz] = around(chance, burst.sparkFlat, 1);
    const speed = burst.sparkSpeed * (0.3 + chance(3) * 0.9);
    sparks.push({ vx: dx * speed, vy: dy * speed, vz: dz * speed, life: 0.25 + chance(4) * burst.sparkLife });
  }
  const lasts = Math.max(
    burst.lightLife,
    ...puffs.map((plan) => plan.delay + plan.life),
    ...sparks.map((plan) => plan.life),
  );
  const plan = { puffs, sparks, lasts };
  plans.set(effect, plan);
  return plan;
}

/**
 * How far something has come `since` seconds after it started at `from` with the speed `speed`, as it slows by `drag`
 * in a second and gains `lift` of speed upward in a second.
 */
function flown(from: number, speed: number, drag: number, lift: number, since: number): number {
  if (drag <= 0) {
    return from + speed * since + (lift / 2) * since * since;
  }
  const slowed = (1 - Math.exp(-drag * since)) / drag;
  return from + speed * slowed + (lift / drag) * (since - slowed);
}
/** The speed of the same at that time. */
function speedAt(speed: number, drag: number, lift: number, since: number): number {
  if (drag <= 0) {
    return speed + lift * since;
  }
  const kept = Math.exp(-drag * since);
  return speed * kept + (lift / drag) * (1 - kept);
}

/**
 * CSIM, Blasts on the Map view: a puff of a Blast, `since` seconds of the lab after it started to live, written into
 * `puffs` at `place`: where it is, as wide as `scale` times its plan, and its colour: fire glows from pale yellow over
 * orange to a dark red and turns to smoke, smoke and dust come and thin, the flash fades, and an ember glimmers.
 */
export function putPuff(
  puffs: Puffs,
  place: number,
  plan: PuffPlan,
  point: FloorPoint,
  scale: number,
  since: number,
): void {
  const share = since / plan.life;
  const x = flown(plan.x, plan.vx, plan.drag, 0, since);
  const y = Math.max(PUFF_FLOOR, flown(plan.y, plan.vy, plan.drag, plan.lift, since));
  const z = flown(plan.z, plan.vz, plan.drag, 0, since);
  let red: number;
  let green: number;
  let blue: number;
  let opacity = 0;
  if (plan.kind === FIRE) {
    if (share < plan.heat) {
      const glowing = share / plan.heat;
      const bright = 1.25 - glowing * 0.75;
      if (glowing < 0.3) {
        const step = glowing / 0.3;
        red = 1;
        green = lerp(0.95, 0.62, step);
        blue = lerp(0.8, 0.16, step);
      } else {
        const step = (glowing - 0.3) / 0.7;
        red = lerp(1, 0.62, step);
        green = lerp(0.62, 0.13, step);
        blue = lerp(0.16, 0.02, step);
      }
      opacity = glowing * glowing * 0.55;
      red = red * bright + 0.06 * opacity;
      green = green * bright + 0.055 * opacity;
      blue = blue * bright + 0.05 * opacity;
    } else {
      const smoking = (share - plan.heat) / (1 - plan.heat);
      const glow = Math.max(0, 1 - smoking * 4) * 0.5;
      const grey = 0.06 + 0.1 * smoking;
      opacity = 0.55 * (1 - smoking) ** 1.5;
      red = grey * opacity + 0.62 * glow;
      green = grey * opacity + 0.13 * glow;
      blue = grey * opacity + 0.02 * glow;
    }
  } else if (plan.kind === SMOKE || plan.kind === DUST) {
    opacity = plan.opacity * Math.min(1, share * 6) * (1 - share) ** 1.3;
    if (plan.kind === SMOKE) {
      red = plan.grey * opacity;
      green = plan.grey * opacity;
      blue = plan.grey * opacity * 0.95;
    } else {
      red = DUST_COLOUR[0] * opacity;
      green = DUST_COLOUR[1] * opacity;
      blue = DUST_COLOUR[2] * opacity;
    }
  } else if (plan.kind === FLASH) {
    const bright = (1 - share) ** 2 * plan.bright;
    red = bright;
    green = 0.9 * bright;
    blue = 0.68 * bright;
  } else if (plan.kind === GLOW) {
    const bright = (1 - share) ** 2 * plan.bright;
    [red, green, blue] = (plan.colour ?? [1, 1, 1]).map((each) => each * bright) as [number, number, number];
  } else {
    const bright = (1 - share) * (0.6 + 0.4 * Math.sin(since * 30 + plan.turn));
    red = bright;
    green = 0.5 * bright;
    blue = 0.1 * bright;
  }
  puffs.position[place * 3] = point.x + x * scale;
  puffs.position[place * 3 + 1] = y * scale;
  puffs.position[place * 3 + 2] = point.z + z * scale;
  puffs.colour[place * 4] = red;
  puffs.colour[place * 4 + 1] = green;
  puffs.colour[place * 4 + 2] = blue;
  puffs.colour[place * 4 + 3] = opacity;
  puffs.size[place] = (plan.from + (plan.to - plan.from) * (1 - (1 - share) ** 2)) * scale;
  puffs.fx[place * 4] = plan.turn + plan.spin * since;
  puffs.fx[place * 4 + 1] = plan.seed;
  puffs.fx[place * 4 + 2] = share;
  puffs.fx[place * 4 + 3] = plan.kind >= FLASH ? 0 : 1;
}

/** The colour of dust. */
const DUST_COLOUR = [0.45, 0.42, 0.36] as const;

/**
 * CSIM, Blasts on the Map view: a spark of a Blast, `since` seconds of the lab after the Blast, written into `sparks`
 * at `place`: it flies from the Blast point, slows, falls, and hops off the floor, a streak bright at its head that
 * fades as it dies, orange from an Incendiary grenade and from white to orange from any other.
 */
export function putSpark(
  sparks: Sparks,
  place: number,
  plan: SparkPlan,
  from: ScenePoint,
  scale: number,
  since: number,
  orange: boolean,
): void {
  const { drag, fall, floor } = SPARK;
  const high = (when: number): number => flown(from.y, plan.vy, drag, -fall, when);
  let start = { x: 0, y: from.y, z: 0 };
  let speed = { x: plan.vx, y: plan.vy, z: plan.vz };
  let after = since;
  if (high(since) < floor) {
    // It hops off the floor where it first comes down to it.
    let low = 0;
    let top = since;
    for (let step = 0; step < 14; step += 1) {
      const middle = (low + top) / 2;
      if (high(middle) < floor) {
        top = middle;
      } else {
        low = middle;
      }
    }
    start = { x: flown(0, plan.vx, drag, 0, low), y: floor, z: flown(0, plan.vz, drag, 0, low) };
    speed = {
      x: speedAt(plan.vx, drag, 0, low) * SPARK.slide,
      y: -speedAt(plan.vy, drag, -fall, low) * SPARK.bounce,
      z: speedAt(plan.vz, drag, 0, low) * SPARK.slide,
    };
    after = since - low;
  }
  const x = flown(start.x, speed.x, drag, 0, after);
  const y = Math.max(floor, flown(start.y, speed.y, drag, -fall, after));
  const z = flown(start.z, speed.z, drag, 0, after);
  const share = since / plan.life;
  const bright = 1 - share;
  const green = orange ? 0.45 : lerp(0.9, 0.4, share);
  const blue = orange ? 0.08 : lerp(0.6, 0.05, share);
  const at = place * 6;
  sparks.position[at] = from.x + x * scale;
  sparks.position[at + 1] = y * scale;
  sparks.position[at + 2] = from.z + z * scale;
  sparks.position[at + 3] = from.x + (x - speedAt(speed.x, drag, 0, after) * SPARK.tail) * scale;
  sparks.position[at + 4] = (y - speedAt(speed.y, drag, -fall, after) * SPARK.tail) * scale;
  sparks.position[at + 5] = from.z + (z - speedAt(speed.z, drag, 0, after) * SPARK.tail) * scale;
  sparks.colour[at] = bright;
  sparks.colour[at + 1] = green * bright;
  sparks.colour[at + 2] = blue * bright;
  sparks.colour[at + 3] = bright * 0.3;
  sparks.colour[at + 4] = green * bright * 0.2;
  sparks.colour[at + 5] = 0;
}

/** CSIM, Blasts on the Map view: the Blasts that are seen at a time, with how long ago each was, in seconds of the lab. */
interface Seen {
  readonly effect: BlastEffect;
  readonly plan: BurstPlan;
  readonly since: number;
}

/**
 * CSIM, Blasts on the Map view: the puffs and the sparks of the Blasts seen. Of more than there is room for, each
 * Blast draws only every so many of its own, the same ones at every time while the same Blasts are seen, so that a
 * burst of many Blasts thins out rather than holds up the frame.
 */
function addBursts(parts: BlastParts, seen: readonly Seen[]): void {
  const { puffs, sparks } = parts;
  const wanted = {
    puffs: seen.reduce((sum, item) => sum + item.plan.puffs.length, 0),
    sparks: seen.reduce((sum, item) => sum + item.plan.sparks.length, 0),
  };
  const every = {
    puffs: Math.max(1, Math.ceil(wanted.puffs / puffs.most)),
    sparks: Math.max(1, Math.ceil(wanted.sparks / sparks.most)),
  };
  for (const { effect, plan, since } of seen) {
    const scale = scaleOf(effect);
    for (let place = 0; place < plan.puffs.length && puffs.count < puffs.most; place += every.puffs) {
      const puff = plan.puffs[place] as PuffPlan;
      const lived = since - puff.delay;
      if (lived >= 0 && lived < puff.life) {
        putPuff(puffs, puffs.count, puff, effect.point, scale, lived);
        puffs.count += 1;
      }
    }
    const from = { x: effect.point.x, y: Math.max(effect.point.y, 0.25), z: effect.point.z };
    const orange = BURSTS[effect.look].orange;
    for (let place = 0; place < plan.sparks.length && sparks.count < sparks.most; place += every.sparks) {
      const spark = plan.sparks[place] as SparkPlan;
      if (since < spark.life) {
        putSpark(sparks, sparks.count, spark, from, scale, since, orange);
        sparks.count += 1;
      }
    }
  }
}

/**
 * Everything of the Blast of an Explosive but its puffs and sparks and the shake of the camera, this many Time Units
 * after it: `age` is 0 or more. Returns how far it shakes the camera.
 */
function addBurst(parts: BlastParts, effect: BlastEffect, age: number): number {
  const burst = BURSTS[effect.look];
  const { point } = effect;
  const scale = scaleOf(effect);
  const since = age / LAB_SECOND;
  const base = Math.max(point.y, 0.25);

  // Size: a ring runs out over the floor from the Blast point to the blast radius, fast; a second, fainter one more
  // slowly; and a bubble of light swells over it for a moment.
  const rings = [
    { lasts: BLAST_TIMES.ring, glow: 0.75 },
    { lasts: BLAST_TIMES.secondRing, glow: 0.35 },
  ].slice(0, burst.rings);
  for (const ring of rings) {
    if (age < ring.lasts) {
      const share = age / ring.lasts;
      parts.rings.push({
        at: { x: point.x, z: point.z },
        radius: effect.blastRadius * easedOut(share, 3),
        glow: ring.glow * (1 - share) ** 2,
      });
    }
  }
  if (age < BLAST_TIMES.bubble) {
    const share = age / BLAST_TIMES.bubble;
    parts.bubbles.push({
      at: { x: point.x, y: base * scale, z: point.z },
      radius: burst.ring * 0.62 * scale * easedOut(share, 3),
      glow: 0.3 * (1 - share) ** 2,
    });
  }

  // Light and shake: it lights what is around it for a moment, and shakes the camera, the more the wider it breaks.
  const lightLife = burst.lightLife;
  if (since < lightLife) {
    parts.lights.push({
      at: { x: point.x, y: (base + 0.8) * scale, z: point.z },
      strength: byBreach(effect, (each) => each.light) * (1 - since / lightLife) ** BLAST_LIGHT.fade,
      reach: byBreach(effect, (each) => each.reach),
      decay: BLAST_LIGHT.decay,
      heat: 1,
      colour: effect.look === 'flash' ? BLAST_LIGHT.white : BLAST_LIGHT.colour,
    });
  }
  if (burst.screen > 0 && age < BLAST_TIMES.screen) {
    // It eases out as the flash of the lab does.
    parts.flash = Math.max(parts.flash, burst.screen * (1 - easedOut(age / BLAST_TIMES.screen, 1.8)));
  }

  // The soot spreads over the floor around the Blast point, and stays.
  const sooted = 0.4 + 0.6 * easedOut(age / BLAST_TIMES.scorch);
  for (const mark of effect.scorch) {
    parts.scorch.push(sooted >= 1 ? mark : { ...mark, radius: mark.radius * sooted });
  }
  return byBreach(effect, (each) => each.shake) * Math.exp(-SHAKE_FADE * since);
}

/**
 * Light and shake: the camera shakes as far as the strongest shake of the Blasts of the moment, `reach`, and quickly
 * to and fro by the time of the Tactical combat, in Time Units, as the camera of the lab does.
 */
function shakeOf(reach: number, time: number): { x: number; y: number } {
  if (reach <= 0.001) {
    return { x: 0, y: 0 };
  }
  const at = (time / LAB_SECOND) * 60;
  return {
    x: (Math.sin(at * 1.7) + Math.sin(at * 2.9 + 1)) * 0.5 * reach,
    y: (Math.sin(at * 2.3 + 2) + Math.sin(at * 3.7)) * 0.5 * reach,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Flames

/** CSIM, Blasts on the Map view, Flames: a Burning Tile: it burns from `since` until `until`, in Time Units. */
export interface FlameTile {
  readonly tile: TilePosition;
  readonly since: number;
  readonly until: number;
}

/** CSIM, Blasts on the Map view, Flames: a Tile whose floor is scorched, from `since` on, in Time Units. */
export interface ScorchedTile {
  readonly tile: TilePosition;
  readonly since: number;
}

/** Flames: they die down over the last Time Units for which a Tile burns, and flare up over its first. */
const FLAMES_DIE = 15;
const FLAMES_FLARE = 3;
/** Flames: so many tongues of flame stand over a Burning Tile, and the soot of one spreads in so many Time Units. */
const TONGUES = 4;
const TILE_SCORCH = { radius: 0.62, time: 6 } as const;
/**
 * Flames: the light of the strongest Burning Tiles, and how it falls off: slowly, so that it reaches the Pieces and
 * the figures around them.
 */
const FLAME_LIGHT = { power: 5, decay: 0.6 } as const;

/**
 * CSIM, Blasts on the Map view, Flames: how strongly a Burning Tile burns at a time, from 0 to 1: it flares up as it
 * starts to burn, and dies down over the last 15 Time Units for which it burns. 0 while it does not burn.
 */
function flameStrength(flame: Pick<FlameTile, 'since' | 'until'>, time: number): number {
  if (time < flame.since || time >= flame.until) {
    return 0;
  }
  return Math.min(1, 0.3 + 0.7 * ((time - flame.since) / FLAMES_FLARE), (flame.until - time) / FLAMES_DIE);
}

/**
 * CSIM, Blasts on the Map view, Flames: the flames over the Burning Tiles at a time: a glow on the floor of each,
 * tongues of flame that lick up over it and sway, smoke and an ember that rise from it, and a light that flickers on
 * what is near, one for the Tiles that started to burn together.
 */
function addFlames(parts: BlastParts, flames: readonly FlameTile[], time: number): void {
  const groups = new Map<number, { x: number; z: number; tiles: number; strength: number }>();
  for (const flame of flames) {
    const strength = flameStrength(flame, time);
    if (strength <= 0) {
      continue;
    }
    const { x, y } = flame.tile;
    const seed = x * 71 + y * 131;
    const burnt = time - flame.since;
    // The floor of the whole Tile glows, so that it is seen which Tiles burn.
    parts.glows.push({
      x: x + 0.5,
      z: y + 0.5,
      heat: 0.45,
      glow: 0.3 * strength * (0.8 + 0.2 * Math.sin(time * 2.1 + seed)),
    });
    for (let tongue = 0; tongue < TONGUES; tongue += 1) {
      const chance = (salt: number): number => hash(seed + tongue * 13, salt);
      // Each tongue stands on its place of the Tile, licks up and sinks back, and sways.
      const lick = 0.5 + 0.5 * Math.sin(time * (1.3 + 1.4 * chance(1)) + chance(2) * FULL_TURN);
      const high = (0.5 + 0.8 * chance(3)) * strength * (0.6 + 0.4 * lick);
      const base = { x: x + 0.18 + 0.64 * chance(4), y: 0, z: y + 0.18 + 0.64 * chance(5) };
      const sway = 0.22 * Math.sin(time * 1.7 + seed + tongue * 2.1);
      const wide = (0.3 + 0.16 * chance(6)) * strength ** 0.5;
      // The flame is pale at its heart and has the colour of flame around it.
      parts.tongues.push(
        {
          from: base,
          to: { x: base.x + sway * high, y: high, z: base.z + sway * 0.6 * high },
          width: wide,
          heat: 0.42,
          glow: 0.6 * strength,
        },
        {
          from: base,
          to: { x: base.x + sway * high * 0.6, y: high * 0.6, z: base.z + sway * 0.36 * high },
          width: wide * 0.55,
          heat: 0.8,
          glow: 0.5 * strength,
        },
      );
    }
    const chance = (salt: number): number => hash(seed, salt);
    // Smoke rises from it, and an ember.
    const smoked = burnt / (12 + 5 * chance(7)) + chance(8);
    const rising = smoked - Math.floor(smoked);
    parts.smoke.push({
      at: {
        x: x + 0.3 + 0.4 * chance(9) + 0.25 * rising,
        y: 0.6 + 1.9 * rising,
        z: y + 0.3 + 0.4 * chance(10),
      },
      radius: 0.2 + 0.3 * rising,
      opacity: 0.3 * strength * Math.sin(Math.PI * rising),
      tone: 0.3,
      dust: false,
    });
    const glowed = burnt / (7 + 4 * chance(11)) + chance(12);
    const drifted = glowed - Math.floor(glowed);
    parts.balls.push({
      at: {
        x: x + 0.2 + 0.6 * chance(13) + 0.15 * Math.sin(drifted * 9 + seed),
        y: 0.3 + 1.7 * drifted,
        z: y + 0.2 + 0.6 * chance(14),
      },
      radius: 0.03,
      heat: 0.7 - 0.3 * drifted,
      glow: strength * (1 - drifted),
    });
    const group = groups.get(flame.since) ?? { x: 0, z: 0, tiles: 0, strength: 0 };
    group.x += x + 0.5;
    group.z += y + 0.5;
    group.tiles += 1;
    group.strength += strength;
    groups.set(flame.since, group);
  }
  for (const [since, group] of groups) {
    parts.lights.push({
      at: { x: group.x / group.tiles, y: 0.9, z: group.z / group.tiles },
      strength:
        FLAME_LIGHT.power *
        0.5 *
        (group.strength / group.tiles) *
        (0.75 + 0.15 * Math.sin(time * 3.1 + since) + 0.1 * Math.sin(time * 7.3 + since * 1.3)),
      reach: 3.5 + Math.sqrt(group.tiles),
      decay: FLAME_LIGHT.decay,
      heat: 0.6,
      colour: null,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The whole of it

/** CSIM, Demolition simulator: the chunks of what no Blast broke, and when it broke, in Time Units. */
export interface ThrownChunks {
  readonly at: number;
  readonly chunks: readonly BlastChunk[];
}

/**
 * CSIM, Blasts on the Map view: everything drawn of some Explosives, of the flames over the Burning Tiles, and of the
 * scorched Tiles, at a time of the Tactical combat. Of an Explosive nothing is drawn before its Release took effect.
 * It is drawn under way until it bursts, and then its Blast, and from then on the rubble and the scorch it left. While
 * `still`, the camera stays where it is: the system asks for reduced motion. The puffs and the sparks of the Blasts
 * are written into `room`, which a caller that draws at every frame keeps, so that no frame makes them anew. `thrown`
 * are chunks that no Blast threw.
 */
export function blastParts(
  effects: readonly BlastEffect[],
  flames: readonly FlameTile[],
  scorched: readonly ScorchedTile[],
  time: number,
  still = false,
  room: { readonly puffs: Puffs; readonly sparks: Sparks } = { puffs: puffsOf(), sparks: sparksOf() },
  thrown: readonly ThrownChunks[] = [],
): BlastParts {
  const parts = noParts(room.puffs, room.sparks);
  for (const { at, chunks } of thrown) {
    for (const chunk of chunks) {
      parts.chunks.push(chunkSolid(chunk, time - at));
    }
  }
  // Of the rubble of more chunks than the Map view draws, that of the earliest Blasts is thinned out.
  let rubbleRoom = RUBBLE_MOST;
  const thinned = new Map<BlastEffect, number>();
  for (let place = effects.length - 1; place >= 0; place -= 1) {
    const effect = effects[place];
    if (effect === undefined || !effect.burst || time < effect.burstsAt || effect.chunks.length === 0) {
      continue;
    }
    const drawn = Math.min(effect.chunks.length, Math.max(rubbleRoom, 24));
    thinned.set(effect, Math.ceil(effect.chunks.length / drawn));
    rubbleRoom -= drawn;
  }
  const seen: Seen[] = [];
  let shake = 0;
  for (const effect of effects) {
    if (time < effect.releasedAt) {
      continue;
    }
    addTrail(parts, effect, time);
    const age = time - effect.burstsAt;
    if (!effect.burst || age < 0) {
      addUnderWay(parts, effect, time);
      continue;
    }
    shake = Math.max(shake, addBurst(parts, effect, age));
    if (age < BLAST_SEEN) {
      const plan = planOf(effect);
      if (age / LAB_SECOND < plan.lasts) {
        seen.push({ effect, plan, since: age / LAB_SECOND });
      }
    }
    const every = thinned.get(effect) ?? 1;
    for (let chunk = 0; chunk < effect.chunks.length; chunk += every) {
      parts.chunks.push(chunkSolid(effect.chunks[chunk] as BlastChunk, age));
    }
  }
  addBursts(parts, seen);
  if (!still) {
    parts.shake = shakeOf(shake, time);
  }
  addFlames(parts, flames, time);
  for (const { tile, since } of scorched) {
    if (time < since) {
      continue;
    }
    const seed = tile.x * 71 + tile.y * 131;
    parts.scorch.push({
      x: tile.x + 0.5 + (hash(seed, 21) - 0.5) * 0.16,
      z: tile.y + 0.5 + (hash(seed, 22) - 0.5) * 0.16,
      radius: TILE_SCORCH.radius * (0.35 + 0.65 * easedOut((time - since) / TILE_SCORCH.time)),
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------------------------
// Harm

/** CSIM, Blasts on the Map view, Harm: what a Blast or a burn took of a Combatant, and when, in Time Units. */
export interface BlastHarm {
  readonly combatant: string;
  readonly at: number;
  readonly harm: ShotHarm;
}

/**
 * CSIM, Blasts on the Map view, Harm: how the figure of a Combatant flashes at a time by what the Blasts and the
 * burns took of it, as a hit makes it flash: white where one took only armor, and Health flash where it took health,
 * the stronger the greater the share it took, fading over 8 Time Units. Null while it does not flash.
 */
export function harmFlash(
  harms: readonly BlastHarm[],
  time: number,
  id: string,
): { readonly took: ShotHarm['took']; readonly strength: number } | null {
  let flash: { took: ShotHarm['took']; strength: number } | null = null;
  for (const { combatant, at, harm } of harms) {
    const since = time - at;
    if (combatant !== id || since < 0 || since >= SHOT_TIMES.hitFlash) {
      continue;
    }
    const strength =
      (FLASH_LEAST + (1 - FLASH_LEAST) * clamp01(harm.share)) * (1 - since / SHOT_TIMES.hitFlash) ** 2;
    if (flash === null || strength > flash.strength) {
      flash = { took: harm.took, strength };
    }
  }
  return flash;
}
