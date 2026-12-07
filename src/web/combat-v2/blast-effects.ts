/**
 * CSIM2, Blasts on the Map view: what an Explosive looks like on the Map view: as it is under way from its Release to
 * its Blast, the Blast by its `blast`, the chunks it throws and the rubble and the scorch they leave, and the flames
 * over a Burning Tile. Every part is a function of what the Tactical log holds of the Explosive and of the time of the
 * Tactical combat alone, in Time Units, so that a Blast always looks the same, a paused Tactical combat holds it
 * still, and the slider of the replay moves it forward and back. Nothing here reads a clock, a browser, or a rule.
 *
 * East is +x, south is +z, and up is +y, in metres, as in `combat-view.ts`.
 */
import type { BlastLook, Delivery, PieceRubble, TilePosition } from '../../engine/index.ts';
import { hash } from '../combat-replay-shots.ts';
import type { FloorPoint, ScenePoint, Solid } from './combat-view.ts';
import type { Box } from './map-model.ts';
import { FLASH_LEAST, SHOT_TIMES, type ShotHarm } from './shot-effects.ts';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;
/** A share that starts fast and ends gently. */
const easedOut = (share: number, power = 2): number => 1 - (1 - clamp01(share)) ** power;
const FULL_TURN = Math.PI * 2;

/** What falls gains this much speed downward in each Time Unit, in metres a Time Unit: as on the ground, at 10 Time Units a second. */
export const GRAVITY = 0.0981;

// ---------------------------------------------------------------------------------------------------------------
// What is drawn

/**
 * How hot something glows, from 0, a dark red, over orange and yellow, to 1, a pale yellow; above 1 it is white. The
 * scene gives each heat its colour.
 */
export type Heat = number;

/** A glowing ball: `glow` is how bright it is, from 0 to 1. */
export interface BlastBall {
  readonly at: ScenePoint;
  readonly radius: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A glowing line between two points, e.g. a spark. */
export interface BlastStreak {
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A tongue of flame: a cone that glows, from the middle of its base to its tip, `width` wide at its base. */
export interface BlastTongue {
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A glow over the floor of a Tile, by the middle of the Tile. */
export interface BlastGlow {
  readonly x: number;
  readonly z: number;
  readonly heat: Heat;
  readonly glow: number;
}

/** A puff of smoke, or of dust: `tone` is how light it is, from 0, black, to 1. */
export interface BlastSmoke {
  readonly at: ScenePoint;
  readonly radius: number;
  readonly opacity: number;
  readonly tone: number;
  /** Whether it is dust, which has the colour of the ground. */
  readonly dust: boolean;
}

/** A ring that glows on the floor around a point. */
export interface BlastRing {
  readonly at: FloorPoint;
  readonly radius: number;
  readonly glow: number;
}

/** A round mark of soot on the floor. */
export interface BlastScorch {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** A light that a Blast or flames throw on what is around them: `strength` is from 0 to 1, and `reach` in metres. */
export interface BlastLight {
  readonly at: ScenePoint;
  readonly strength: number;
  readonly reach: number;
  readonly heat: Heat;
}

/** What a part of an Explosive, or of what a figure holds over a Release, is made of, by which it has its colour. */
export type ShapeColour = 'frag' | 'can' | 'rocket' | 'nose' | 'pack' | 'tube';

/**
 * One solid of an Explosive: a ball around `from`, or a box, a cylinder, or a cone whose axis runs from `from` to
 * `to`, the cone with its point at `to`. `width` is how wide it is across that axis.
 */
export interface BlastShape {
  readonly shape: 'ball' | 'box' | 'cylinder' | 'cone';
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly colour: ShapeColour;
}

/**
 * A chunk as it is drawn: its solid, the PieceMaterial it is of, by its identifier and by its `color`, a number of
 * its own, by which it shows a place of the pattern of its PieceMaterial, and how dark it is, from 0 to 1.
 */
export interface BlastSolid {
  readonly solid: Solid;
  readonly colour: string;
  readonly material: string;
  readonly place: number;
  readonly shade: number;
}

/** Everything drawn of some Explosives and of the flames at one time. */
export interface BlastParts {
  readonly shapes: BlastShape[];
  /** The chunks that fly, and the rubble. */
  readonly chunks: BlastSolid[];
  readonly balls: BlastBall[];
  readonly streaks: BlastStreak[];
  /** Flames: the tongues of flame over the Burning Tiles, and the glow on the floor of each. */
  readonly tongues: BlastTongue[];
  readonly glows: BlastGlow[];
  readonly smoke: BlastSmoke[];
  readonly rings: BlastRing[];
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
 * CSIM2, Blasts on the Map view, Breaking: one chunk, a part of the Voxel columns that a Blast broke. It stands where
 * its Voxel columns stood, flies from the Blast point, falls, tumbles, hops once, and comes to lie as rubble.
 */
export interface BlastChunk {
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
export const CHUNKS_OF_A_BLAST = 220;
export const RUBBLE_MOST = 1500;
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
 * CSIM2, Blasts on the Map view, Breaking: the chunks of the Voxel columns that a Blast broke, which `boxes` holds as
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
  if (boxes.length === 0) {
    return [];
  }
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
  while (count() > CHUNKS_OF_A_BLAST && length < 4) {
    length *= 1.25;
  }
  const every = Math.max(1, Math.ceil(count() / CHUNKS_OF_A_BLAST));
  const power = LOOKS[blast.look].throw;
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
      const chance = (salt: number): number => hash(blast.seed * 977 + chunks.length, salt);
      const from: ScenePoint = {
        x: box.x + (turned ? 0 : along),
        y: box.y - box.sizeY / 2 + high * (part + 0.5),
        z: box.z + (turned ? along : 0),
      };
      const dx = from.x - blast.point.x;
      const dz = from.z - blast.point.z;
      const far = Math.hypot(dx, dz);
      // 1 at the Blast point, and 0 from the breach radius on, where a Voxel column only fell with its Piece.
      const near = clamp01(1 - far / Math.max(0.01, blast.breachRadius));
      const away = (far > 0.01 ? Math.atan2(dz, dx) : chance(1) * FULL_TURN) + (chance(2) - 0.5) * 1.1;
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
      const rise = power * (0.08 + 0.3 * near * chance(4)) + 0.04 * chance(5);
      const lands = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * Math.max(0, from.y - low))) / GRAVITY;
      const hop = 0.3 * Math.abs(rise - GRAVITY * lands);
      const rests = lands + (2 * hop) / GRAVITY;
      // Over the floor it slides half as fast while it hops, and it comes to lie on the Combat map.
      const flown = lands + (rests - lands) / 2;
      const speed = power * (0.03 + 0.3 * near) * (0.5 + chance(3));
      const rest = {
        x: Math.min(bounds.width - 0.15, Math.max(0.15, from.x + Math.cos(away) * speed * flown)),
        z: Math.min(bounds.height - 0.15, Math.max(0.15, from.z + Math.sin(away) * speed * flown)),
      };
      const shade = clamp01(1 - 0.5 * near * (0.5 + 0.5 * chance(9)) - 0.1 * chance(11));
      const own = blast.seed * 977 + chunks.length;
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
export const SPECKS_OF_A_BLAST = 140;
/** Glass: a speck is about this large and this thin, in metres, and a pane gives one for each so many metres of its height. */
const SPECK = { size: 0.06, thin: 0.015, every: 0.16 } as const;

/**
 * CSIM2, Blasts on the Map view, Glass: the specks into which the glass shatters that `boxes` holds, each box a part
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
 * CSIM2, Blasts on the Map view, Breaking: a chunk this many Time Units after its Blast: it flies from where it
 * stood, falls, tumbles, hops once where it lands, and lies as rubble from then on.
 */
export function chunkSolid(chunk: BlastChunk, age: number): BlastSolid {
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
 * CSIM2, Blasts on the Map view: one Explosive as the Map view draws it, from its Release on: under way until its
 * Blast, then the Blast, and from then on the rubble and the scorch it left. Each time is in Time Units of the
 * Tactical combat.
 */
export interface BlastEffect {
  /** The place of its Release in the Tactical log, from which what differs from one Explosive to another follows. */
  readonly index: number;
  /** The `blast` and the `delivery` of the Explosive. */
  readonly look: BlastLook;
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

/** How much each `blast` shows of each part of a Blast. */
interface Look {
  /** The white flash: how wide it is beside the breach radius; 0 for none. */
  readonly flash: number;
  /** The fireball: how many puffs, for how many Time Units, how hot, and how high beside how wide. */
  readonly fireball: number;
  readonly fireballTime: number;
  readonly heat: Heat;
  readonly fireballHeight: number;
  /** How far past the breach radius its flame spreads over the floor as it fades, beside that radius. */
  readonly spread: number;
  /** The column of flame over it: how many puffs, and how high it rises, in metres. */
  readonly column: number;
  readonly columnHeight: number;
  /** The smoke: how many puffs, for how many Time Units, how opaque, and how light. */
  readonly smoke: number;
  readonly smokeTime: number;
  readonly smokeOpacity: number;
  readonly smokeTone: number;
  readonly sparks: number;
  readonly dust: number;
  readonly embers: number;
  readonly rings: number;
  /** The flash over the whole Map view: how opaque at most. */
  readonly viewFlash: number;
  /** How hard it throws chunks, and how strongly it lights what is around it, from 0 to 1. */
  readonly throw: number;
  readonly light: number;
}

/**
 * CSIM2, Blasts on the Map view: the Blast of each `blast`.
 *
 * - `frag`: a white flash, a short fireball that turns to grey smoke, many sparks, and dust that rolls out over the
 *   floor.
 * - `incendiary`: a low burst of orange flame that spreads flat over the floor, with embers, little smoke, and no
 *   dust.
 * - `rocket`: a larger fireball under a rising column of flame and smoke, with sparks, dust, and embers.
 * - `charge`: the largest fireball, under a tall column of flame and thick smoke, with two rings on the floor and a
 *   flash over the whole Map view.
 */
export const LOOKS: Readonly<Record<BlastLook, Look>> = {
  frag: {
    flash: 1.5,
    fireball: 9,
    fireballTime: 4,
    heat: 1,
    fireballHeight: 0.9,
    spread: 0,
    column: 0,
    columnHeight: 0,
    smoke: 12,
    smokeTime: 26,
    smokeOpacity: 0.42,
    smokeTone: 0.62,
    sparks: 36,
    dust: 14,
    embers: 0,
    rings: 1,
    viewFlash: 0,
    throw: 1,
    light: 0.8,
  },
  incendiary: {
    flash: 0,
    fireball: 18,
    fireballTime: 9,
    heat: 0.72,
    fireballHeight: 0.28,
    spread: 0.8,
    column: 0,
    columnHeight: 0,
    smoke: 3,
    smokeTime: 16,
    smokeOpacity: 0.25,
    smokeTone: 0.4,
    sparks: 0,
    dust: 0,
    embers: 18,
    rings: 1,
    viewFlash: 0,
    throw: 0.6,
    light: 0.6,
  },
  rocket: {
    flash: 1.3,
    fireball: 14,
    fireballTime: 6,
    heat: 1,
    fireballHeight: 1,
    spread: 0,
    column: 8,
    columnHeight: 3.2,
    smoke: 16,
    smokeTime: 32,
    smokeOpacity: 0.45,
    smokeTone: 0.5,
    sparks: 30,
    dust: 14,
    embers: 12,
    rings: 1,
    viewFlash: 0,
    throw: 1.3,
    light: 0.9,
  },
  charge: {
    flash: 1.4,
    fireball: 24,
    fireballTime: 8,
    heat: 1,
    fireballHeight: 1,
    spread: 0,
    column: 16,
    columnHeight: 5.5,
    smoke: 30,
    smokeTime: 45,
    smokeOpacity: 0.6,
    smokeTone: 0.28,
    sparks: 50,
    dust: 26,
    embers: 20,
    rings: 2,
    viewFlash: 0.4,
    throw: 1.7,
    light: 1,
  },
};

/** CSIM2, Blasts on the Map view: how long each part of a Blast is seen, in Time Units from the Blast. */
export const BLAST_TIMES = {
  /** The white flash at the Blast point. */
  flash: 1.6,
  /** A ring runs out to the blast radius in this time, and a second one starts this long after the first. */
  ring: 4.5,
  ringGap: 1.6,
  /** The light on the Pieces and the figures around it, the shake of the camera, and the flash over the Map view. */
  light: 5,
  shake: 6,
  viewFlash: 3,
  sparks: 9,
  dust: 16,
  embers: 22,
  /** The soot spreads over the floor in this time. */
  scorch: 2,
  /** A puff of the trail of smoke of a rocket is seen for this long. */
  trail: 12,
} as const;

/** Light and shake: a Blast moves the camera by up to this share of its breach radius. */
export const SHAKE_REACH = 0.09;
/** Light and shake: the light of a Blast reaches this far past this multiple of its blast radius, in metres. */
const LIGHT_REACH = { times: 1.5, past: 4 } as const;

/** The marks of soot that a Blast with this breach radius leaves around its Blast point: one wide, and some beside it. */
export function scorchOf(seed: number, point: FloorPoint, breachRadius: number): BlastScorch[] {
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

const noParts = (): BlastParts => ({
  shapes: [],
  chunks: [],
  balls: [],
  streaks: [],
  tongues: [],
  glows: [],
  smoke: [],
  rings: [],
  scorch: [],
  lights: [],
  shake: { x: 0, y: 0 },
  flash: 0,
});

// ---------------------------------------------------------------------------------------------------------------
// Under way

/** How large the body of each Explosive is drawn, in metres: larger than it is, so that it is seen from afar. */
export const BODY = {
  ball: 0.11,
  can: { long: 0.3, wide: 0.15 },
  rocket: { long: 0.5, wide: 0.11, nose: 0.2, fins: 0.2 },
  pack: { long: 0.34, wide: 0.2 },
} as const;

/** A thrown Explosive with a fuse lands this far short of its Blast point at most, and hops this high and this long. */
const HOP = { short: 0.45, high: 0.22, time: 2.5 } as const;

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
  // A thrown one flies in an arc. With a fuse it lands short of its Blast point, hops once, and lies there.
  const flight = effect.landsAt - effect.releasedAt;
  const fuse = effect.burstsAt - effect.landsAt;
  const short = fuse > 0 ? Math.min(HOP.short, flat * 0.3) : 0;
  const landing = { x: point.x - along.x * short, z: point.z - along.z * short };
  if (time < effect.landsAt && flight > 0) {
    const share = clamp01((time - effect.releasedAt) / flight);
    const arc = 0.5 + 0.12 * flat;
    return {
      at: {
        x: lerp(from.x, landing.x, share),
        y: lerp(from.y, point.y, share) + arc * 4 * share * (1 - share),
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
 * CSIM2, Blasts on the Map view: the solids of an Explosive by its `blast`: a small dark ball, a small can, a rocket,
 * or a pack. It rests on `at`, a rocket flies along `toward`, and a can has turned end over end by `spin`, in radians.
 */
export function explosiveShapes(look: BlastLook, at: ScenePoint, toward: ScenePoint, spin = 0): BlastShape[] {
  if (look === 'frag') {
    const middle = { x: at.x, y: at.y + BODY.ball, z: at.z };
    return [{ shape: 'ball', from: middle, to: middle, width: BODY.ball * 2, colour: 'frag' }];
  }
  if (look === 'incendiary') {
    const axis = { x: toward.x * Math.cos(spin), y: Math.sin(spin), z: toward.z * Math.cos(spin) };
    const middle = {
      x: at.x,
      y: at.y + lerp(BODY.can.wide, BODY.can.long, Math.abs(Math.sin(spin))) / 2,
      z: at.z,
    };
    return [
      {
        shape: 'cylinder',
        from: plus(middle, axis, -BODY.can.long / 2),
        to: plus(middle, axis, BODY.can.long / 2),
        width: BODY.can.wide,
        colour: 'can',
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
 * CSIM2, Blasts on the Map view: an Explosive under way at a time: a small dark ball, a small can that tumbles, a
 * rocket with a flame at its tail, or a pack on the floor with a light that blinks, the faster the nearer its Blast.
 */
function addUnderWay(parts: BlastParts, effect: BlastEffect, time: number): void {
  const now = Math.min(time, effect.burstsAt);
  const { at, toward } = underWayAt(effect, now);
  const flies = now < effect.landsAt;
  // A can turns end over end while it flies, and lies on its side after.
  parts.shapes.push(...explosiveShapes(effect.look, at, toward, flies ? (now - effect.releasedAt) * 1.4 : 0));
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
  if (effect.look === 'charge') {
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
 * CSIM2, Blasts on the Map view: whether the light of a pack is lit, this many Time Units before its Blast: it blinks
 * the faster the nearer the Blast is, about once in 4 Time Units at 30 before it and once in 1 at 5 before it.
 */
export function packLit(left: number): boolean {
  // The blinks made by a time grow by 1 / (0.4 + left / 8) a Time Unit, so their number is a logarithm of what is left.
  const blinks = -8 * Math.log(0.4 + Math.max(0, left) / 8);
  return blinks - Math.floor(blinks) < 0.5;
}

/** A rocket leaves a puff of its trail of smoke about this often along its line, in metres, and at most this many. */
const TRAIL = { step: 0.7, most: 60 } as const;

/** CSIM2, Blasts on the Map view: the trail of smoke a rocket leaves along its line, which thins and rises. */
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

/** Everything of the Blast of an Explosive, this many Time Units after it: `age` is 0 or more. */
function addBurst(parts: BlastParts, effect: BlastEffect, age: number, still: boolean): void {
  const look = LOOKS[effect.look];
  const { point } = effect;
  const wide = effect.breachRadius;
  const chanceOf =
    (part: number) =>
    (salt: number): number =>
      hash(effect.index * 131 + part, salt);

  // The flash: white, at once, and gone.
  if (look.flash > 0 && age < BLAST_TIMES.flash) {
    const share = age / BLAST_TIMES.flash;
    parts.balls.push({
      at: { x: point.x, y: Math.max(point.y, wide * 0.3), z: point.z },
      radius: wide * look.flash * (0.5 + 0.5 * share),
      heat: 1.2,
      glow: (1 - share) ** 2,
    });
  }

  // Size: the fireball is as wide as the breach radius. It bursts out at once, cools, and fades.
  if (age < look.fireballTime) {
    const share = age / look.fireballTime;
    const grown = easedOut(age / 1.2, 3);
    // The puffs lie over each other, and what glows adds up. Each glows the less the more of them there are and the
    // closer they lie, so that the fireball is pale at its core alone and has the colour of flame toward its rim.
    const bright = Math.min(0.85, (4 / look.fireball) * (1 + look.spread * share) ** 2);
    for (let puff = 0; puff < look.fireball; puff += 1) {
      const chance = chanceOf(puff);
      const around = chance(1) * FULL_TURN;
      const size = wide * (0.34 + 0.22 * chance(3));
      const out = (Math.max(0, wide - size) * grown + wide * look.spread * share) * Math.sqrt(chance(2));
      const radius = size * (0.45 + 0.55 * grown) * (1 - 0.35 * share);
      parts.balls.push({
        at: {
          x: point.x + Math.cos(around) * out,
          y: Math.max(
            radius * 0.3,
            point.y +
              (chance(4) - 0.2) * wide * look.fireballHeight * grown +
              0.05 * age * look.fireballHeight,
          ),
          z: point.z + Math.sin(around) * out,
        },
        radius,
        heat: look.heat * (0.82 - share * (0.55 + 0.25 * chance(5))),
        glow: bright * (1 - share) ** 1.2,
      });
    }
  }

  // The column of flame that rises over a larger Blast.
  for (let puff = 0; puff < look.column; puff += 1) {
    const chance = chanceOf(100 + puff);
    const since = age - (puff / look.column) * 3;
    const lasts = 10 + 6 * chance(1);
    if (since < 0 || since >= lasts) {
      continue;
    }
    const share = since / lasts;
    parts.balls.push({
      at: {
        x: point.x + (chance(2) - 0.5) * wide * 0.5,
        y:
          point.y +
          wide * 0.4 +
          look.columnHeight * easedOut(share) * (0.45 + (0.55 * (puff + 1)) / look.column),
        z: point.z + (chance(3) - 0.5) * wide * 0.5,
      },
      radius: wide * (0.3 + 0.25 * share) * (0.7 + 0.5 * chance(4)),
      heat: 0.85 - 0.8 * share,
      glow: 0.7 * (1 - share) ** 1.5,
    });
  }

  // The smoke the fireball turns to, which rises, spreads, drifts, and thins.
  for (let puff = 0; puff < look.smoke; puff += 1) {
    const chance = chanceOf(200 + puff);
    const since = age - look.fireballTime * (0.25 + 0.6 * chance(1));
    const lasts = look.smokeTime * (0.6 + 0.4 * chance(2));
    if (since < 0 || since >= lasts) {
      continue;
    }
    const share = since / lasts;
    const around = chance(3) * FULL_TURN;
    const out = wide * 0.7 * Math.sqrt(chance(4));
    const rises = look.columnHeight > 0 ? look.columnHeight * (0.5 + 0.7 * chance(5)) : 0.9 + 1.4 * chance(5);
    parts.smoke.push({
      at: {
        x: point.x + Math.cos(around) * out + 0.02 * since,
        y: point.y + wide * look.fireballHeight * (0.3 + 0.6 * chance(6)) + rises * easedOut(share),
        z: point.z + Math.sin(around) * out + 0.006 * since,
      },
      radius: Math.max(0.25, wide * (0.35 + 0.5 * share) * (0.7 + 0.6 * chance(7))),
      opacity: look.smokeOpacity * clamp01(since / 1.5) * (1 - share) ** 1.4,
      tone: look.smokeTone + (chance(8) - 0.5) * 0.16,
      dust: false,
    });
  }

  // The sparks, which fly out and up, fall, and die where they land.
  for (let spark = 0; spark < look.sparks; spark += 1) {
    const chance = chanceOf(300 + spark);
    const around = chance(1) * FULL_TURN;
    const up = 0.25 + 1.1 * chance(2);
    const speed = (0.35 + 0.75 * chance(3)) * (0.7 + 0.25 * wide);
    const rise = speed * Math.sin(up);
    const start = Math.max(point.y, 0.1);
    const lands = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * start)) / GRAVITY;
    const lasts = Math.min(lands, BLAST_TIMES.sparks * (0.45 + 0.55 * chance(4)));
    if (age >= lasts) {
      continue;
    }
    const at = (when: number): ScenePoint => ({
      x: point.x + Math.cos(around) * speed * Math.cos(up) * when,
      y: Math.max(0.02, start + rise * when - (GRAVITY / 2) * when * when),
      z: point.z + Math.sin(around) * speed * Math.cos(up) * when,
    });
    parts.streaks.push({
      from: at(Math.max(0, age - 0.6)),
      to: at(age),
      width: 0.05,
      heat: 0.95 - (0.5 * age) / lasts,
      glow: (1 - age / lasts) ** 1.2,
    });
  }

  // The dust, which rolls out low over the floor toward the blast radius.
  for (let puff = 0; puff < look.dust; puff += 1) {
    const chance = chanceOf(400 + puff);
    const lasts = BLAST_TIMES.dust * (0.6 + 0.4 * chance(1));
    if (age >= lasts) {
      continue;
    }
    const share = age / lasts;
    const around = ((puff + chance(2)) / look.dust) * FULL_TURN;
    const out =
      wide * 0.4 +
      Math.max(0, effect.blastRadius * 0.85 - wide * 0.4) * easedOut(share, 2.5) * (0.6 + 0.4 * chance(3));
    parts.smoke.push({
      at: {
        x: point.x + Math.cos(around) * out,
        y: 0.12 + 0.25 * share + 0.1 * chance(4),
        z: point.z + Math.sin(around) * out,
      },
      radius: 0.22 + 0.55 * share * (0.7 + 0.6 * chance(5)),
      opacity: 0.34 * clamp01(age / 0.8) * (1 - share) ** 1.3,
      tone: 0.6,
      dust: true,
    });
  }

  // The embers, which drift up and glimmer.
  for (let ember = 0; ember < look.embers; ember += 1) {
    const chance = chanceOf(500 + ember);
    const since = age - 3 * chance(1);
    const lasts = BLAST_TIMES.embers * (0.4 + 0.6 * chance(2));
    if (since < 0 || since >= lasts) {
      continue;
    }
    const share = since / lasts;
    const around = chance(3) * FULL_TURN;
    const out = wide * (1 + look.spread) * (0.3 + 0.9 * chance(4));
    parts.balls.push({
      at: {
        x: point.x + Math.cos(around) * out + 0.12 * Math.sin(since * 0.9 + ember),
        y: 0.1 + (0.5 + 1.6 * chance(5)) * easedOut(share),
        z: point.z + Math.sin(around) * out,
      },
      radius: 0.035 + 0.02 * chance(6),
      heat: 0.75 - 0.4 * share,
      glow: (1 - share) ** 1.2 * (0.7 + 0.3 * Math.sin(since * 2.3 + ember)),
    });
  }

  // Size: a ring runs out over the floor from the Blast point to the blast radius.
  for (let ring = 0; ring < look.rings; ring += 1) {
    const since = age - ring * BLAST_TIMES.ringGap;
    if (since < 0 || since >= BLAST_TIMES.ring) {
      continue;
    }
    const share = since / BLAST_TIMES.ring;
    parts.rings.push({
      at: { x: point.x, z: point.z },
      radius: effect.blastRadius * easedOut(share),
      glow: 0.8 * (1 - share) ** 1.2,
    });
  }

  // Light and shake: it lights what is around it for a moment, and shakes the camera, the more the wider it breaks.
  if (age < BLAST_TIMES.light) {
    parts.lights.push({
      at: { x: point.x, y: point.y + 0.8, z: point.z },
      strength: look.light * (1 - age / BLAST_TIMES.light) ** 2,
      reach: effect.blastRadius * LIGHT_REACH.times + LIGHT_REACH.past,
      heat: 0.9,
    });
  }
  if (!still && age < BLAST_TIMES.shake) {
    const reach = SHAKE_REACH * wide * (1 - age / BLAST_TIMES.shake) ** 2;
    parts.shake.x += reach * Math.sin(FULL_TURN * 0.7 * age + effect.index);
    parts.shake.y += reach * Math.cos(FULL_TURN * 0.9 * age + effect.index * 1.7);
  }
  if (look.viewFlash > 0 && age < BLAST_TIMES.viewFlash) {
    parts.flash = Math.max(parts.flash, look.viewFlash * (1 - age / BLAST_TIMES.viewFlash) ** 2);
  }

  // The soot spreads over the floor around the Blast point, and stays.
  const sooted = 0.4 + 0.6 * easedOut(age / BLAST_TIMES.scorch);
  for (const mark of effect.scorch) {
    parts.scorch.push(sooted >= 1 ? mark : { ...mark, radius: mark.radius * sooted });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Flames

/** CSIM2, Blasts on the Map view, Flames: a Burning Tile: it burns from `since` until `until`, in Time Units. */
export interface FlameTile {
  readonly tile: TilePosition;
  readonly since: number;
  readonly until: number;
}

/** CSIM2, Blasts on the Map view, Flames: a Tile whose floor is scorched, from `since` on, in Time Units. */
export interface ScorchedTile {
  readonly tile: TilePosition;
  readonly since: number;
}

/** Flames: they die down over the last Time Units for which a Tile burns, and flare up over its first. */
export const FLAMES_DIE = 15;
const FLAMES_FLARE = 3;
/** Flames: so many tongues of flame stand over a Burning Tile, and the soot of one spreads in so many Time Units. */
export const TONGUES = 4;
const TILE_SCORCH = { radius: 0.62, time: 6 } as const;

/**
 * CSIM2, Blasts on the Map view, Flames: how strongly a Burning Tile burns at a time, from 0 to 1: it flares up as it
 * starts to burn, and dies down over the last 15 Time Units for which it burns. 0 while it does not burn.
 */
export function flameStrength(flame: Pick<FlameTile, 'since' | 'until'>, time: number): number {
  if (time < flame.since || time >= flame.until) {
    return 0;
  }
  return Math.min(1, 0.3 + 0.7 * ((time - flame.since) / FLAMES_FLARE), (flame.until - time) / FLAMES_DIE);
}

/**
 * CSIM2, Blasts on the Map view, Flames: the flames over the Burning Tiles at a time: a glow on the floor of each,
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
        0.5 *
        (group.strength / group.tiles) *
        (0.75 + 0.15 * Math.sin(time * 3.1 + since) + 0.1 * Math.sin(time * 7.3 + since * 1.3)),
      reach: 3.5 + Math.sqrt(group.tiles),
      heat: 0.6,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The whole of it

/**
 * CSIM2, Blasts on the Map view: everything drawn of some Explosives, of the flames over the Burning Tiles, and of the
 * scorched Tiles, at a time of the Tactical combat. Of an Explosive nothing is drawn before its Release took effect.
 * It is drawn under way until it bursts, and then its Blast, and from then on the rubble and the scorch it left. While
 * `still`, the camera stays where it is: the system asks for reduced motion.
 */
export function blastParts(
  effects: readonly BlastEffect[],
  flames: readonly FlameTile[],
  scorched: readonly ScorchedTile[],
  time: number,
  still = false,
): BlastParts {
  const parts = noParts();
  // Of the rubble of more chunks than the Map view draws, that of the earliest Blasts is thinned out.
  let room = RUBBLE_MOST;
  const thinned = new Map<BlastEffect, number>();
  for (let place = effects.length - 1; place >= 0; place -= 1) {
    const effect = effects[place];
    if (effect === undefined || !effect.burst || time < effect.burstsAt || effect.chunks.length === 0) {
      continue;
    }
    const drawn = Math.min(effect.chunks.length, Math.max(room, 24));
    thinned.set(effect, Math.ceil(effect.chunks.length / drawn));
    room -= drawn;
  }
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
    addBurst(parts, effect, age, still);
    const every = thinned.get(effect) ?? 1;
    for (let chunk = 0; chunk < effect.chunks.length; chunk += every) {
      parts.chunks.push(chunkSolid(effect.chunks[chunk] as BlastChunk, age));
    }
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

/** CSIM2, Blasts on the Map view, Harm: what a Blast or a burn took of a Combatant, and when, in Time Units. */
export interface BlastHarm {
  readonly combatant: string;
  readonly at: number;
  readonly harm: ShotHarm;
}

/**
 * CSIM2, Blasts on the Map view, Harm: how the figure of a Combatant flashes at a time by what the Blasts and the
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
