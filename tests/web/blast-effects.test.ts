/**
 * Tests of CSIM2, Blasts on the Map view: what the Map view draws of an Explosive at a time, as plain values: the
 * Explosive under way, its Blast by its `blast`, the chunks its Blast throws and the rubble they come to lie as, the
 * scorch, the flames over a Burning Tile, and the flash of a figure that a Blast or a burn harms.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TILE_VOXELS, edgeOf } from '../../src/engine/index.ts';
import {
  BLAST_TIMES,
  BODY,
  CHUNKS_OF_A_BLAST,
  FLAMES_DIE,
  LOOKS,
  RUBBLE_MOST,
  SHAKE_REACH,
  TONGUES,
  blastParts,
  chunkSolid,
  chunksOf,
  explosiveShapes,
  flameStrength,
  harmFlash,
  packLit,
  scorchOf,
  type BlastChunk,
  type BlastEffect,
  type BlastHarm,
  type BlastParts,
  type FlameTile,
} from '../../src/web/combat-v2/blast-effects.ts';
import { VOXEL, columnBoxes, heightOfVoxels, mapShown, type Box } from '../../src/web/combat-v2/map-model.ts';
import { FLASH_LEAST, SHOT_TIMES } from '../../src/web/combat-v2/shot-effects.ts';
import { PIECES, TEST_MATERIALS, WALL_TOP, at, open } from '../helpers/tactical-combat.ts';

/** The colour of the PieceMaterial of the Fixture Wall. */
const STONE = TEST_MATERIALS.find((material) => material.id === 'test_stone')!.color;
/** How high and how long the Fixture Wall is drawn, in metres: it reaches a Voxel past each end of its Edge. */
const WALL_HIGH = heightOfVoxels(WALL_TOP);
const WALL_LONG = (TILE_VOXELS + 2) * VOXEL;
/** A Combat map 40 Tiles wide and 32 high that holds nothing, on which the boxes of the Voxel columns are placed. */
const SHOWN = mapShown(open(40, 32), PIECES);
/**
 * The boxes of the Voxel columns of a Wall on the north Edge of a Tile, as they are drawn standing: every Voxel column
 * of the Wall unless `columns` says which.
 */
const wallOn = (x: number, y: number, columns: readonly number[] = PIECES.form('wall').columns): Box[] =>
  columnBoxes(SHOWN, { edge: edgeOf(at(x, y), 'north'), tile: null, piece: 'wall', columns });
/** A Combat map 40 Tiles wide and 32 high. */
const BOUNDS = { width: 40, height: 32 };
/** A Blast over the middle of the Tile (8, 2), which breaks as wide as a Frag grenade does. */
const BLAST = { seed: 12, point: { x: 8.5, z: 2.5 }, breachRadius: 1.15, look: 'frag' } as const;

/** A Frag grenade thrown at 5 Time Units over 6 Tiles, which lands at 10 and bursts at 16, and broke nothing. */
const effect = (values: Partial<BlastEffect> = {}): BlastEffect => ({
  index: 12,
  look: 'frag',
  delivery: 'thrown',
  releasedAt: 5,
  landsAt: 10,
  burstsAt: 16,
  burst: true,
  broke: [],
  from: { x: 2.6, y: 1.4, z: 2.5 },
  point: { x: 8.5, y: 0, z: 2.5 },
  breachRadius: 1.15,
  blastRadius: 3.5,
  chunks: [],
  scorch: scorchOf(12, { x: 8.5, z: 2.5 }, 1.15),
  fell: false,
  burns: null,
  ...values,
});
const incendiary = (values: Partial<BlastEffect> = {}): BlastEffect =>
  effect({ look: 'incendiary', burstsAt: 10, breachRadius: 0.75, blastRadius: 1.5, burns: 70, ...values });
/** A rocket launched at 5 Time Units, which a Wall stops 1 metre above the floor at 6.2. */
const rocket = (values: Partial<BlastEffect> = {}): BlastEffect =>
  effect({
    look: 'rocket',
    delivery: 'launched',
    landsAt: 6.2,
    burstsAt: 6.2,
    point: { x: 8.5, y: 1, z: 2.5 },
    breachRadius: 1.9,
    ...values,
  });
/** A pack set on the floor at 5 Time Units, which bursts at 45. */
const charge = (values: Partial<BlastEffect> = {}): BlastEffect =>
  effect({
    look: 'charge',
    delivery: 'set',
    landsAt: 5,
    burstsAt: 45,
    from: { x: 8.5, y: 0, z: 2.5 },
    breachRadius: 3.1,
    blastRadius: 5.5,
    ...values,
  });

const partsOf = (effects: readonly BlastEffect[], time: number, still = false): BlastParts =>
  blastParts(effects, [], [], time, still);
const drawnNothing = (parts: BlastParts): boolean =>
  [
    parts.shapes,
    parts.chunks,
    parts.balls,
    parts.streaks,
    parts.tongues,
    parts.glows,
    parts.smoke,
    parts.rings,
    parts.scorch,
    parts.lights,
  ].every((list) => list.length === 0) &&
  parts.shake.x === 0 &&
  parts.shake.y === 0 &&
  parts.flash === 0;
const middleOf = (shape: {
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
}) => ({
  x: (shape.from.x + shape.to.x) / 2,
  y: (shape.from.y + shape.to.y) / 2,
  z: (shape.from.z + shape.to.z) / 2,
});
/** How far from the Blast point over the floor something is. */
const farOf = (point: { x: number; z: number }, from = { x: 8.5, z: 2.5 }): number =>
  Math.hypot(point.x - from.x, point.z - from.z);
/** How high the lowest point of a chunk is over the floor. */
const lowestOf = ({ solid }: { solid: { y: number; sizeY: number; sizeZ: number; pitch: number } }): number =>
  solid.y -
  ((solid.sizeY / 2) * Math.abs(Math.cos(solid.pitch)) + (solid.sizeZ / 2) * Math.abs(Math.sin(solid.pitch)));

describe('CSIM2: Blasts on the Map view, Breaking', () => {
  it('cuts each Voxel column a Blast broke into chunks in the colour of its Piece, where the Voxel column stood', () => {
    expect(chunksOf([], BLAST, BOUNDS)).toEqual([]);
    expect(chunksOf(wallOn(8, 2, []), BLAST, BOUNDS)).toEqual([]);
    const chunks = chunksOf(wallOn(8, 2), BLAST, BOUNDS);
    // The Wall is cut along its height and along its length into chunks, each about half a metre long and about 0.3
    // metres across.
    const each = Math.round(WALL_HIGH / 0.5);
    const beside = Math.round(WALL_LONG / 0.3);
    expect(chunks).toHaveLength(beside * each);
    for (const chunk of chunks) {
      // In the `color` of the PieceMaterial of its Voxels.
      expect(chunk.colour).toBe(STONE);
      // It stands on the north Edge of the Tile (8, 2), within the length and the height of the Wall.
      expect(chunk.from.z).toBeCloseTo(2, 9);
      expect(chunk.from.x).toBeGreaterThan(8 - VOXEL);
      expect(chunk.from.x).toBeLessThan(9 + VOXEL);
      expect(chunk.from.y - chunk.sizeY / 2).toBeGreaterThanOrEqual(-1e-9);
      expect(chunk.from.y + chunk.sizeY / 2).toBeLessThanOrEqual(WALL_HIGH + 1e-9);
      expect(chunk.sizeY).toBeCloseTo(WALL_HIGH / each, 9);
      // How dark the soot leaves it.
      expect(chunk.shade).toBeGreaterThanOrEqual(0);
      expect(chunk.shade).toBeLessThanOrEqual(1);
    }
    // Together they are as high as the Voxel columns they are cut from.
    const high = chunks.reduce((sum, chunk) => sum + chunk.sizeY, 0);
    expect(high).toBeCloseTo(beside * WALL_HIGH, 6);
    // The Voxel columns of a part of the Wall are cut into fewer.
    const part = chunksOf(wallOn(8, 2, PIECES.form('wall').columns.slice(0, 4)), BLAST, BOUNDS);
    expect(part.length).toBeGreaterThan(0);
    expect(part.length).toBeLessThan(chunks.length);
  });

  it('throws the chunks of each Blast its own way, and those of the same Blast always the same way', () => {
    const chunks = chunksOf(wallOn(8, 2), BLAST, BOUNDS);
    expect(chunksOf(wallOn(8, 2), BLAST, BOUNDS)).toEqual(chunks);
    const other = chunksOf(wallOn(8, 2), { ...BLAST, seed: 13 }, BOUNDS);
    expect(other).toHaveLength(chunks.length);
    expect(other.map((chunk) => chunk.lying.solid.x)).not.toEqual(chunks.map((chunk) => chunk.lying.solid.x));
    // They scatter: no two come to lie on the same spot.
    const spots = new Set(
      chunks.map((chunk) => `${chunk.lying.solid.x.toFixed(3)},${chunk.lying.solid.z.toFixed(3)}`),
    );
    expect(spots.size).toBe(chunks.length);
  });

  it('a chunk near the Blast point flies far, and one that only fell with its Piece drops where it stood', () => {
    const flown = (chunks: readonly BlastChunk[]): number =>
      chunks.reduce((sum, chunk) => sum + farOf(chunk.lying.solid, { x: chunk.from.x, z: chunk.from.z }), 0) /
      chunks.length;
    // A Wall half a Tile from the Blast point, and one 4 Tiles from it, beyond the breach radius.
    const near = chunksOf(wallOn(8, 2), BLAST, BOUNDS);
    const far = chunksOf(wallOn(12, 2), BLAST, BOUNDS);
    expect(flown(near)).toBeGreaterThan(1);
    expect(flown(far)).toBeLessThan(0.5);
    // What flies far flies away from the Blast point, which lies south of the Wall: to the north.
    const north = near.filter((chunk) => chunk.lying.solid.z < chunk.from.z).length;
    expect(north).toBeGreaterThan(near.length * 0.8);
    // A stronger Blast throws them farther.
    expect(flown(chunksOf(wallOn(8, 2), { ...BLAST, look: 'charge' }, BOUNDS))).toBeGreaterThan(flown(near));
  });

  it('a Blast throws at most 220 chunks, however many Voxel columns it broke', () => {
    expect(CHUNKS_OF_A_BLAST).toBe(220);
    /** The boxes of a number of Walls, on the north Edges of the Tiles of the rows from the third on. */
    const walls = (count: number): Box[] =>
      Array.from({ length: count }, (_, place) => wallOn(place % 40, 2 + Math.floor(place / 40))).flat();
    const one = chunksOf(walls(1), BLAST, BOUNDS);
    // As many Walls as are cut into no more chunks than a Blast throws: each is cut as one Wall is.
    const fit = Math.floor(CHUNKS_OF_A_BLAST / one.length);
    expect(fit).toBeGreaterThan(1);
    expect(chunksOf(walls(fit), BLAST, BOUNDS)).toHaveLength(fit * one.length);
    // Of one more the chunks are longer, so that they are fewer: at least one of each Wall.
    const more = chunksOf(walls(fit + 1), BLAST, BOUNDS);
    expect(more.length).toBeLessThanOrEqual(CHUNKS_OF_A_BLAST);
    expect(more.length).toBeGreaterThanOrEqual(fit + 1);
    expect(more.length).toBeLessThan((fit + 1) * one.length);
    for (const chunk of more) {
      expect(chunk.sizeY).toBeGreaterThan(one[0]!.sizeY);
    }
    // Of 320 Walls only some are thrown, each as one chunk as high as the Wall.
    const many = chunksOf(walls(320), BLAST, BOUNDS);
    expect(many.length).toBeLessThanOrEqual(CHUNKS_OF_A_BLAST);
    expect(many.length).toBeGreaterThanOrEqual(100);
    for (const chunk of many) {
      expect(chunk.sizeY).toBeCloseTo(WALL_HIGH, 9);
    }
  });

  it('no chunk comes to lie outside the Combat map', () => {
    // A Wall on the north rim of a Combat map 12 Tiles wide and 8 high, with the Blast south of it.
    const bounds = { width: 12, height: 8 };
    const chunks = chunksOf(
      [...wallOn(0, 0), ...wallOn(11, 0)],
      { seed: 3, point: { x: 0.5, z: 0.5 }, breachRadius: 3.1, look: 'charge' },
      bounds,
    );
    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect(chunk.lying.solid.x).toBeGreaterThan(0);
      expect(chunk.lying.solid.x).toBeLessThan(bounds.width);
      expect(chunk.lying.solid.z).toBeGreaterThan(0);
      expect(chunk.lying.solid.z).toBeLessThan(bounds.height);
    }
  });

  it('a chunk flies from where it stood, falls, tumbles, hops once where it lands, and lies as rubble', () => {
    const chunks = chunksOf(wallOn(8, 2), BLAST, BOUNDS);
    for (const chunk of chunks) {
      // At the Blast it stands where its Voxel column stood, upright.
      const standing = chunkSolid(chunk, 0);
      expect(standing.solid).toMatchObject({ x: chunk.from.x, z: chunk.from.z, turn: chunk.turn });
      expect(Math.abs(standing.solid.pitch)).toBe(0);
      expect(standing.solid.y).toBeCloseTo(chunk.from.y, 9);
      expect(chunkSolid(chunk, -3)).toEqual(standing);
      // It lands, hops once, and then lies: on its side on the floor, where it stays.
      expect(chunk.lands).toBeGreaterThan(0);
      expect(chunk.rests).toBeGreaterThanOrEqual(chunk.lands);
      expect(chunkSolid(chunk, chunk.rests)).toBe(chunk.lying);
      expect(chunkSolid(chunk, chunk.rests + 500)).toBe(chunk.lying);
      expect(lowestOf(chunk.lying)).toBeCloseTo(0, 9);
      expect(Math.abs(Math.sin(chunk.lying.solid.pitch))).toBeGreaterThan(0.95);
      // On its way it never sinks into the floor, and it moves without a leap, to where it lies.
      let last = standing;
      for (let age = 0.1; age < chunk.rests; age += 0.1) {
        const now = chunkSolid(chunk, age);
        expect(lowestOf(now)).toBeGreaterThanOrEqual(-1e-9);
        expect(farOf(now.solid, last.solid)).toBeLessThan(0.2);
        expect(Math.abs(now.solid.y - last.solid.y)).toBeLessThan(0.3);
        expect(now.colour).toBe(chunk.colour);
        last = now;
      }
      expect(farOf(last.solid, chunk.lying.solid)).toBeLessThan(0.2);
    }
    // One near the Blast point tumbles over at least once on its way.
    expect(chunks.some((chunk) => Math.abs(chunk.tumble) > Math.PI)).toBe(true);
    // It hops: after it has landed, it is off the floor again before it lies.
    const hopping = chunks.find((chunk) => chunk.rests - chunk.lands > 1)!;
    const midHop = chunkSolid(hopping, (hopping.lands + hopping.rests) / 2);
    expect(midHop.solid.y).toBeGreaterThan(hopping.lying.solid.y);
  });

  it('the Map view draws the rubble of every Blast, and of more than 1500 chunks that of the earliest Blasts thinned out', () => {
    expect(RUBBLE_MOST).toBe(1500);
    const walls = Array.from({ length: 11 }, (_, place) => wallOn(4 + place, 2)).flat();
    const chunks = chunksOf(walls, BLAST, BOUNDS);
    expect(chunks.length).toBeGreaterThan(200);
    // One Blast: every chunk is drawn, flying at first and lying in the end, and stays for as long as it is shown.
    const one = [effect({ chunks })];
    expect(partsOf(one, 16).chunks).toHaveLength(chunks.length);
    expect(partsOf(one, 17).chunks).not.toEqual(chunks.map((chunk) => chunk.lying));
    expect(partsOf(one, 500).chunks).toEqual(chunks.map((chunk) => chunk.lying));
    expect(partsOf(one, 100_000).chunks).toEqual(chunks.map((chunk) => chunk.lying));
    // Before its Blast no chunk is drawn: the Pieces stand.
    expect(partsOf(one, 15.9).chunks).toEqual([]);
    // Ten Blasts: no more than 1500 are drawn, the latest Blast whole, and of each Blast some.
    const ten = Array.from({ length: 10 }, (_, place) =>
      effect({ index: 20 + place, releasedAt: 5 + place, landsAt: 10 + place, burstsAt: 16 + place, chunks }),
    );
    const drawn = partsOf(ten, 500).chunks;
    expect(drawn.length).toBeLessThanOrEqual(RUBBLE_MOST);
    expect(drawn.length).toBeGreaterThan(1200);
    expect(partsOf(ten.slice(-1), 500).chunks).toHaveLength(chunks.length);
    expect(partsOf(ten, 16.5).chunks).toHaveLength(chunks.length);
  });
});

describe('CSIM2: Blasts on the Map view, an Explosive under way', () => {
  it('draws nothing of an Explosive before its Release takes effect', () => {
    for (const explosive of [effect(), incendiary(), rocket(), charge()]) {
      expect(drawnNothing(partsOf([explosive], 4.99))).toBe(true);
      expect(drawnNothing(partsOf([explosive], 5))).toBe(false);
    }
    expect(drawnNothing(partsOf([], 100))).toBe(true);
  });

  it('frag: a small dark ball flies in an arc, hops once where it lands, and lies there', () => {
    const ballAt = (time: number) => {
      const parts = partsOf([effect({ burst: false })], time);
      expect(parts.shapes).toHaveLength(1);
      expect(parts.shapes[0]).toMatchObject({ shape: 'ball', colour: 'frag', width: BODY.ball * 2 });
      // Nothing glows, smokes, or lights anything yet.
      expect([parts.balls, parts.streaks, parts.smoke, parts.rings, parts.lights, parts.scorch]).toEqual([
        [],
        [],
        [],
        [],
        [],
        [],
      ]);
      return parts.shapes[0]!.from;
    };
    // It leaves the hand, and in the middle of its flight it is higher than the hand: an arc.
    expect(ballAt(5).x).toBeCloseTo(2.6, 9);
    expect(ballAt(5).y).toBeCloseTo(1.4 + BODY.ball, 9);
    const half = ballAt(7.5);
    expect(half.y).toBeGreaterThan(1.6);
    expect(half.x).toBeGreaterThan(4.5);
    expect(half.x).toBeLessThan(6.5);
    expect(half.z).toBeCloseTo(2.5, 9);
    // It lands short of its Blast point, on the floor.
    const landed = ballAt(10);
    expect(landed.y).toBeCloseTo(BODY.ball, 9);
    expect(landed.x).toBeLessThan(8.5);
    expect(landed.x).toBeGreaterThan(8);
    // It hops once: off the floor, and then it lies at its Blast point until it bursts.
    expect(ballAt(11.25).y).toBeGreaterThan(landed.y + 0.1);
    for (const time of [12.5, 14, 15.99]) {
      expect(ballAt(time)).toEqual({ x: 8.5, y: BODY.ball, z: 2.5 });
    }
  });

  it('incendiary: a small can flies in an arc, and is at its Blast point as it bursts', () => {
    const can = incendiary({ burst: false });
    const flying = partsOf([can], 7.5).shapes;
    expect(flying).toHaveLength(1);
    expect(flying[0]).toMatchObject({ shape: 'cylinder', colour: 'can', width: BODY.can.wide });
    expect(
      Math.hypot(
        flying[0]!.to.x - flying[0]!.from.x,
        flying[0]!.to.y - flying[0]!.from.y,
        flying[0]!.to.z - flying[0]!.from.z,
      ),
    ).toBeCloseTo(BODY.can.long, 9);
    expect(middleOf(flying[0]!).y).toBeGreaterThan(1.6);
    // It turns end over end while it flies: its axis points another way a moment later.
    const tilt = (time: number): number => {
      const [shape] = partsOf([can], time).shapes;
      return Math.atan2(shape!.to.y - shape!.from.y, shape!.to.x - shape!.from.x);
    };
    expect(tilt(7.5)).not.toBeCloseTo(tilt(8), 2);
    // Without a fuse it does not land short: it is at its Blast point as it bursts.
    const last = middleOf(partsOf([can], 9.999).shapes[0]!);
    expect(last.x).toBeCloseTo(8.5, 2);
    expect(last.y).toBeLessThan(0.3);
  });

  it('rocket: it flies straight along its line with a flame at its tail, and leaves a trail of smoke', () => {
    const flying = partsOf([rocket({ burst: false })], 5.6);
    // A body, a nose ahead of it, and fins at its tail.
    expect(flying.shapes.map((shape) => [shape.shape, shape.colour])).toEqual([
      ['cylinder', 'rocket'],
      ['cone', 'nose'],
      ['cylinder', 'nose'],
    ]);
    // Half of its flight has passed: it is half way along the straight line to its Blast point.
    const body = middleOf(flying.shapes[0]!);
    expect(body.x).toBeCloseTo((2.6 + 8.5) / 2, 9);
    expect(body.y).toBeCloseTo((1.4 + 1) / 2, 9);
    expect(body.z).toBeCloseTo(2.5, 9);
    expect(flying.shapes[1]!.to.x).toBeGreaterThan(flying.shapes[0]!.to.x);
    // The flame at its tail: what glows is behind it.
    expect(flying.balls).toHaveLength(2);
    expect(flying.streaks).toHaveLength(1);
    for (const ball of flying.balls) {
      expect(ball.at.x).toBeLessThan(flying.shapes[0]!.from.x);
      expect(ball.glow).toBeGreaterThan(0);
    }
    // The trail of smoke lies along the line behind it, and none ahead of it.
    expect(flying.smoke.length).toBeGreaterThan(2);
    for (const puff of flying.smoke) {
      expect(puff.at.x).toBeGreaterThan(2.6);
      expect(puff.at.x).toBeLessThan(body.x);
      expect(puff.dust).toBe(false);
    }
    // The trail thins after the Blast, and is gone 12 Time Units after the flight.
    const trailAt = (time: number): number =>
      partsOf([rocket({ burst: false })], time).smoke.reduce((sum, puff) => sum + puff.opacity, 0);
    expect(trailAt(12)).toBeLessThan(trailAt(7));
    expect(BLAST_TIMES.trail).toBe(12);
    expect(partsOf([rocket({ burst: false })], 6.2 + BLAST_TIMES.trail).smoke).toEqual([]);
  });

  it('charge: a pack lies on the floor with a light that blinks the faster the nearer its Blast', () => {
    const lying = partsOf([charge({ burst: false })], 20);
    expect(lying.shapes).toHaveLength(1);
    expect(lying.shapes[0]).toMatchObject({ shape: 'box', colour: 'pack', width: BODY.pack.wide });
    const pack = middleOf(lying.shapes[0]!);
    expect(pack).toEqual({ x: 8.5, y: BODY.pack.wide / 2, z: 2.5 });
    // Its light sits on the pack, and is bright while it is lit and dim otherwise.
    expect(lying.balls).toHaveLength(1);
    expect(lying.balls[0]!.at.y).toBeGreaterThan(BODY.pack.wide);
    const lit = (time: number): boolean => partsOf([charge({ burst: false })], time).balls[0]!.glow === 1;
    expect(lit(20)).toBe(packLit(25));
    /** How often the light goes on or off between two moments before the Blast. */
    const flips = (from: number, to: number): number => {
      let count = 0;
      for (let left = from; left < to; left += 0.01) {
        count += packLit(left) === packLit(left + 0.01) ? 0 : 1;
      }
      return count;
    };
    // About once in 4 Time Units at 30 before its Blast, and once in 1 at 5 before it.
    expect(flips(25, 35)).toBeGreaterThanOrEqual(3);
    expect(flips(25, 35)).toBeLessThanOrEqual(7);
    expect(flips(2.5, 7.5)).toBeGreaterThanOrEqual(8);
    expect(flips(0, 5)).toBeGreaterThan(flips(5, 10));
    expect(flips(5, 10)).toBeGreaterThan(flips(25, 30));
    // It is lit about half of the time.
    const share =
      Array.from({ length: 4000 }, (_, step) => packLit(step / 100)).filter(Boolean).length / 4000;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it('an Explosive whose Blast the Tactical log does not hold stays as it is at the time it bursts', () => {
    // E.g. one under way as the Tactical combat ends, while the Map view plays on.
    const frag = effect({ burst: false });
    expect(partsOf([frag], 400)).toEqual(partsOf([frag], 16));
    expect(partsOf([frag], 400).shapes[0]!.from).toEqual({ x: 8.5, y: BODY.ball, z: 2.5 });
  });

  it('the solids of an Explosive are those of its `blast`, resting on the point they are given', () => {
    const here = { x: 3, y: 0, z: 4 };
    const east = { x: 1, y: 0, z: 0 };
    expect(explosiveShapes('frag', here, east).map((shape) => shape.colour)).toEqual(['frag']);
    expect(explosiveShapes('incendiary', here, east).map((shape) => shape.colour)).toEqual(['can']);
    expect(explosiveShapes('rocket', here, east).map((shape) => shape.colour)).toEqual([
      'rocket',
      'nose',
      'nose',
    ]);
    expect(explosiveShapes('charge', here, east).map((shape) => shape.colour)).toEqual(['pack']);
    for (const look of ['frag', 'incendiary', 'rocket', 'charge'] as const) {
      for (const shape of explosiveShapes(look, here, east)) {
        // None sinks into the floor.
        expect(Math.min(shape.from.y, shape.to.y) - shape.width / 2).toBeGreaterThanOrEqual(-1e-9);
        expect(farOf(middleOf(shape), { x: 3, z: 4 })).toBeLessThan(0.6);
      }
    }
  });
});

describe('CSIM2: Blasts on the Map view, the Blast', () => {
  const fireballOf = (parts: BlastParts) => parts.balls.filter((ball) => ball.radius > 0.1);

  it('frag: a white flash, a short fireball that turns to grey smoke, many sparks, and dust over the floor', () => {
    const frag = [effect()];
    const first = partsOf(frag, 16.3);
    // The white flash: hotter than any flame, and gone at once.
    expect(first.balls.some((ball) => ball.heat > 1)).toBe(true);
    expect(partsOf(frag, 16 + BLAST_TIMES.flash).balls.some((ball) => ball.heat > 1)).toBe(false);
    // The fireball is short: gone after 4 Time Units.
    expect(fireballOf(partsOf(frag, 18)).length).toBe(LOOKS.frag.fireball);
    expect(fireballOf(partsOf(frag, 16 + LOOKS.frag.fireballTime))).toEqual([]);
    // Many sparks.
    expect(first.streaks).toHaveLength(LOOKS.frag.sparks);
    expect(LOOKS.frag.sparks).toBeGreaterThanOrEqual(30);
    expect(partsOf(frag, 16 + BLAST_TIMES.sparks).streaks).toEqual([]);
    // Grey smoke rises once the fireball turns to it, and dust rolls out low over the floor.
    const later = partsOf(frag, 22);
    const smoke = later.smoke.filter((puff) => !puff.dust);
    const dust = later.smoke.filter((puff) => puff.dust);
    expect(smoke.length).toBeGreaterThan(6);
    expect(dust.length).toBeGreaterThan(6);
    for (const puff of smoke) {
      expect(puff.tone).toBeGreaterThan(0.45);
    }
    for (const puff of dust) {
      expect(puff.at.y).toBeLessThan(0.6);
    }
    const outOf = (time: number): number =>
      Math.max(
        ...partsOf(frag, time)
          .smoke.filter((puff) => puff.dust)
          .map((puff) => farOf(puff.at)),
      );
    expect(outOf(24)).toBeGreaterThan(outOf(17));
    expect(outOf(30)).toBeLessThanOrEqual(3.5);
    // No flash over the whole Map view, no column of flame, and no embers.
    expect(first.flash).toBe(0);
    expect(LOOKS.frag).toMatchObject({ column: 0, embers: 0, viewFlash: 0, rings: 1 });
  });

  it('incendiary: a low burst of orange flame that spreads flat over the floor, with embers, little smoke, no dust', () => {
    const can = [incendiary()];
    const first = partsOf(can, 10.5);
    // No white flash and no sparks.
    expect(first.balls.every((ball) => ball.heat <= 1)).toBe(true);
    expect(first.streaks).toEqual([]);
    // Low: no puff of its flame is higher than a figure's knee; flat: it spreads past its breach radius as it fades.
    const spread = (time: number): number =>
      Math.max(...fireballOf(partsOf(can, time)).map((ball) => farOf(ball.at)));
    for (const time of [10.5, 12, 15, 18]) {
      for (const ball of fireballOf(partsOf(can, time))) {
        expect(ball.at.y).toBeLessThan(0.6);
        // Orange: cooler than the pale core of a fireball.
        expect(ball.heat).toBeLessThan(0.75);
      }
    }
    expect(spread(18)).toBeGreaterThan(spread(10.5));
    expect(spread(18)).toBeGreaterThan(0.75);
    // Embers drift up for long after the flame.
    const embers = partsOf(can, 10 + LOOKS.incendiary.fireballTime + 2).balls;
    expect(embers.length).toBeGreaterThan(5);
    expect(embers.every((ball) => ball.radius < 0.1)).toBe(true);
    // Little smoke, and no dust at any time.
    expect(LOOKS.incendiary.smoke).toBeLessThan(LOOKS.frag.smoke / 2);
    for (const time of [10.5, 12, 15, 20, 30]) {
      expect(partsOf(can, time).smoke.filter((puff) => puff.dust)).toEqual([]);
    }
    expect(LOOKS.incendiary).toMatchObject({ flash: 0, sparks: 0, dust: 0, column: 0 });
  });

  it('rocket: a larger fireball under a rising column of flame and smoke, with sparks, dust, and embers', () => {
    const launched = [rocket()];
    // Larger: it breaks wider than a Frag grenade, and its fireball is as wide.
    const widest = (effects: readonly BlastEffect[], time: number): number =>
      Math.max(...fireballOf(partsOf(effects, time)).map((ball) => farOf(ball.at) + ball.radius));
    expect(widest(launched, 8)).toBeGreaterThan(widest([effect()], 18));
    // The column of flame rises over it: its top is higher later.
    const top = (time: number): number =>
      Math.max(...fireballOf(partsOf(launched, time)).map((ball) => ball.at.y));
    expect(top(14)).toBeGreaterThan(top(8));
    expect(top(14)).toBeGreaterThan(1 + 2);
    const first = partsOf(launched, 6.5);
    expect(first.streaks).toHaveLength(LOOKS.rocket.sparks);
    const later = partsOf(launched, 12);
    expect(later.smoke.some((puff) => puff.dust)).toBe(true);
    expect(later.smoke.some((puff) => !puff.dust)).toBe(true);
    expect(later.balls.some((ball) => ball.radius < 0.1)).toBe(true);
    // The smoke rises as a column: higher than that of a Frag grenade.
    const smokeTop = (effects: readonly BlastEffect[], time: number): number =>
      Math.max(
        ...partsOf(effects, time)
          .smoke.filter((puff) => !puff.dust)
          .map((puff) => puff.at.y),
      );
    expect(smokeTop(launched, 6.2 + 20)).toBeGreaterThan(smokeTop([effect()], 16 + 20));
  });

  it('charge: the largest fireball under a tall column of flame and thick smoke, two rings, and a flash over the Map view', () => {
    const pack = [charge()];
    // The largest: the most puffs of its fireball, the tallest column, the thickest and darkest smoke, the hardest throw.
    for (const look of ['frag', 'incendiary', 'rocket'] as const) {
      expect(LOOKS.charge.fireball).toBeGreaterThan(LOOKS[look].fireball);
      expect(LOOKS.charge.columnHeight).toBeGreaterThan(LOOKS[look].columnHeight);
      expect(LOOKS.charge.smoke).toBeGreaterThan(LOOKS[look].smoke);
      expect(LOOKS.charge.smokeOpacity).toBeGreaterThan(LOOKS[look].smokeOpacity);
      expect(LOOKS.charge.throw).toBeGreaterThan(LOOKS[look].throw);
      // Only the charge flashes over the whole Map view, and only it has two rings.
      expect(LOOKS[look].viewFlash).toBe(0);
      expect(LOOKS[look].rings).toBe(1);
    }
    // Two rings on the floor, the second after the first.
    expect(partsOf(pack, 45.5).rings).toHaveLength(1);
    const rings = partsOf(pack, 45 + BLAST_TIMES.ringGap + 1).rings;
    expect(rings).toHaveLength(2);
    expect(rings[0]!.radius).toBeGreaterThan(rings[1]!.radius);
    // The flash over the whole Map view: at once, fading, and gone after 3 Time Units.
    expect(partsOf(pack, 45).flash).toBeCloseTo(LOOKS.charge.viewFlash, 9);
    expect(partsOf(pack, 46).flash).toBeLessThan(partsOf(pack, 45).flash);
    expect(partsOf(pack, 46).flash).toBeGreaterThan(0);
    expect(partsOf(pack, 45 + BLAST_TIMES.viewFlash).flash).toBe(0);
    // The column is tall: its flame rises above 5 metres.
    const top = Math.max(...fireballOf(partsOf(pack, 45 + 12)).map((ball) => ball.at.y));
    expect(top).toBeGreaterThan(5);
  });

  it('Size: the fireball is as wide as the breach radius, and a ring runs out from the Blast point to the blast radius', () => {
    for (const explosive of [effect(), rocket(), charge()]) {
      const wide = explosive.breachRadius;
      // Once it has burst out, it fills the breach radius and does not pass it.
      const grown = fireballOf(partsOf([explosive], explosive.burstsAt + 2)).filter(
        (ball) => ball.at.y < wide * 1.2,
      );
      const reach = Math.max(...grown.map((ball) => farOf(ball.at) + ball.radius));
      expect(reach).toBeLessThanOrEqual(wide + 1e-9);
      expect(reach).toBeGreaterThan(wide * 0.7);
      // The ring starts at the Blast point and runs out to the blast radius, fading as it goes.
      const ringAt = (age: number) => partsOf([explosive], explosive.burstsAt + age).rings[0];
      expect(ringAt(0)).toMatchObject({ at: { x: 8.5, z: 2.5 }, radius: 0 });
      const ages = [0, 0.5, 1, 2, 3, 4, BLAST_TIMES.ring - 0.01];
      const radii = ages.map((age) => ringAt(age)!.radius);
      expect(radii.every((radius, place) => place === 0 || radius > radii[place - 1]!)).toBe(true);
      expect(radii.at(-1)).toBeCloseTo(explosive.blastRadius, 3);
      expect(ringAt(4)!.glow).toBeLessThan(ringAt(0.5)!.glow);
      expect(ringAt(BLAST_TIMES.ring + explosive.breachRadius)).toBeUndefined();
    }
  });

  it('Light and shake: a Blast lights what is around it for a moment and shakes the camera, the more the wider it breaks', () => {
    const frag = [effect()];
    // One light over the Blast point, which reaches past the blast radius and fades within 5 Time Units.
    const light = (time: number) => partsOf(frag, time).lights;
    expect(light(16)).toHaveLength(1);
    expect(light(16)[0]).toMatchObject({ at: { x: 8.5, z: 2.5 }, strength: LOOKS.frag.light });
    expect(light(16)[0]!.reach).toBeGreaterThan(3.5);
    expect(light(18)[0]!.strength).toBeLessThan(light(16)[0]!.strength);
    expect(light(16 + BLAST_TIMES.light)).toEqual([]);
    // The camera is moved by up to a share of the breach radius, less and less, and stands again after 6 Time Units.
    const shaken = (effects: readonly BlastEffect[], from: number, still = false): number => {
      let most = 0;
      for (let age = 0; age < BLAST_TIMES.shake; age += 0.05) {
        const { shake } = partsOf(effects, from + age, still);
        most = Math.max(most, Math.hypot(shake.x, shake.y));
      }
      return most;
    };
    expect(shaken(frag, 16)).toBeGreaterThan(0);
    expect(shaken(frag, 16)).toBeLessThanOrEqual(SHAKE_REACH * 1.15 * Math.SQRT2);
    expect(partsOf(frag, 16 + BLAST_TIMES.shake).shake).toEqual({ x: 0, y: 0 });
    expect(shaken(frag, 16 + 3)).toBeLessThan(shaken(frag, 16));
    // The more the greater the breach radius.
    expect(shaken([charge()], 45)).toBeGreaterThan(shaken([rocket()], 6.2));
    expect(shaken([rocket()], 6.2)).toBeGreaterThan(shaken(frag, 16));
    // Under reduced motion the camera stays still, and everything else is drawn as it is.
    expect(shaken([charge()], 45, true)).toBe(0);
    const still = partsOf([charge()], 45.5, true);
    const moving = partsOf([charge()], 45.5);
    expect(still.flash).toBe(moving.flash);
    expect(still.flash).toBeGreaterThan(0);
    expect({ ...still, shake: null }).toEqual({ ...moving, shake: null });
  });

  it('Scorch: the floor around the Blast point is scorched, and the scorch stays', () => {
    const marks = scorchOf(12, { x: 8.5, z: 2.5 }, 1.15);
    expect(scorchOf(12, { x: 8.5, z: 2.5 }, 1.15)).toEqual(marks);
    // One wide mark over the Blast point, as wide as the Blast breaks, and smaller ones around it.
    expect(marks[0]).toMatchObject({ x: 8.5, z: 2.5 });
    expect(marks[0]!.radius).toBeGreaterThanOrEqual(1.15);
    expect(marks.length).toBeGreaterThan(3);
    for (const mark of marks.slice(1)) {
      expect(mark.radius).toBeLessThan(marks[0]!.radius);
      expect(farOf(mark)).toBeLessThan(1.15 * 1.5);
    }
    // A Blast that breaks wider scorches wider.
    expect(scorchOf(12, { x: 8.5, z: 2.5 }, 3.1)[0]!.radius).toBeGreaterThan(marks[0]!.radius * 2);
    // The soot spreads as the Blast bursts, and from then on it is there as it is.
    const frag = [effect()];
    expect(partsOf(frag, 15.99).scorch).toEqual([]);
    expect(partsOf(frag, 16).scorch[0]!.radius).toBeLessThan(marks[0]!.radius);
    expect(partsOf(frag, 16 + BLAST_TIMES.scorch).scorch).toEqual(marks);
    expect(partsOf(frag, 100_000).scorch).toEqual(marks);
  });

  it('once a Blast is over, only its rubble and its scorch are drawn', () => {
    const chunks = chunksOf(wallOn(8, 2), BLAST, BOUNDS);
    for (const explosive of [
      effect({ chunks }),
      incendiary({ chunks }),
      rocket({ chunks }),
      charge({ chunks }),
    ]) {
      const over = partsOf([explosive], explosive.burstsAt + 120);
      expect(over.chunks).toEqual(chunks.map((chunk) => chunk.lying));
      expect(over.scorch).toEqual(explosive.scorch);
      expect({ ...over, chunks: [], scorch: [] }).toEqual({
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
    }
  });

  it('a Blast always looks the same at the same time, forward and backward, and each Blast its own way', () => {
    const frag = [effect()];
    const shown = partsOf(frag, 18.4);
    // E.g. the slider of the replay is dragged past it and back.
    partsOf(frag, 40);
    partsOf(frag, 3);
    expect(partsOf(frag, 18.4)).toEqual(shown);
    const other = partsOf([effect({ index: 13 })], 18.4);
    expect(other.streaks).toHaveLength(shown.streaks.length);
    expect(other.streaks).not.toEqual(shown.streaks);
  });
});

describe('CSIM2: Blasts on the Map view, Flames', () => {
  /** A Tile that burns from 10 Time Units to 80. */
  const flame = (x: number, y: number, since = 10, until = 80): FlameTile => ({
    tile: at(x, y),
    since,
    until,
  });
  const flamesAt = (flames: readonly FlameTile[], time: number): BlastParts =>
    blastParts([], flames, [], time);

  it('flames flare up as a Tile starts to burn, and die down over the last 15 Time Units for which it burns', () => {
    expect(FLAMES_DIE).toBe(15);
    const burning = flame(8, 2);
    expect(flameStrength(burning, 9.99)).toBe(0);
    expect(flameStrength(burning, 10)).toBeGreaterThan(0);
    expect(flameStrength(burning, 10)).toBeLessThan(flameStrength(burning, 12));
    for (const time of [13, 30, 65]) {
      expect(flameStrength(burning, time)).toBe(1);
    }
    // Over the last 15 Time Units, less and less: half as strong 7.5 Time Units before the end.
    expect(flameStrength(burning, 80 - 7.5)).toBeCloseTo(0.5, 9);
    expect(flameStrength(burning, 80 - 3)).toBeCloseTo(0.2, 9);
    expect(flameStrength(burning, 80)).toBe(0);
    expect(flameStrength(burning, 200)).toBe(0);
  });

  it('flames stand over each Burning Tile, with smoke and an ember that rise, and a glow on its floor', () => {
    const flames = [flame(8, 2), flame(9, 2), flame(8, 3)];
    const parts = flamesAt(flames, 40);
    // On each Tile: a glow on its floor, tongues of flame, each pale at its heart, a puff of smoke, and an ember.
    expect(parts.glows.map((glow) => [glow.x, glow.z])).toEqual([
      [8.5, 2.5],
      [9.5, 2.5],
      [8.5, 3.5],
    ]);
    expect(parts.tongues).toHaveLength(3 * TONGUES * 2);
    expect(parts.smoke).toHaveLength(3);
    expect(parts.balls).toHaveLength(3);
    flames.forEach(({ tile }, place) => {
      const tongues = parts.tongues.slice(place * TONGUES * 2, (place + 1) * TONGUES * 2);
      for (const tongue of tongues) {
        // It stands on the floor of its Tile and licks up.
        expect(tongue.from.y).toBe(0);
        expect(tongue.from.x).toBeGreaterThan(tile.x);
        expect(tongue.from.x).toBeLessThan(tile.x + 1);
        expect(tongue.from.z).toBeGreaterThan(tile.y);
        expect(tongue.from.z).toBeLessThan(tile.y + 1);
        expect(tongue.to.y).toBeGreaterThan(0.1);
        expect(tongue.to.y).toBeLessThan(1.5);
      }
      for (let tongue = 0; tongue < TONGUES; tongue += 1) {
        const [outer, inner] = [tongues[tongue * 2]!, tongues[tongue * 2 + 1]!];
        expect(inner.from).toEqual(outer.from);
        expect(inner.to.y).toBeLessThan(outer.to.y);
        expect(inner.width).toBeLessThan(outer.width);
        expect(inner.heat).toBeGreaterThan(outer.heat);
      }
      expect(parts.smoke[place]!.at.y).toBeGreaterThan(0.5);
      expect(parts.smoke[place]!.dust).toBe(false);
    });
    // The flames move: a tongue is not as high a moment later, and the smoke and the ember have risen or begun anew.
    const later = flamesAt(flames, 40.5);
    expect(later.tongues.map((tongue) => tongue.to.y)).not.toEqual(
      parts.tongues.map((tongue) => tongue.to.y),
    );
    expect(later.smoke[0]!.at.y).not.toBe(parts.smoke[0]!.at.y);
    expect(later.balls[0]!.at.y).not.toBe(parts.balls[0]!.at.y);
    // And they look the same at the same time.
    expect(flamesAt(flames, 40)).toEqual(parts);
  });

  it('the flames throw a flickering light on what is near: one for the Tiles that started to burn together', () => {
    const together = [flame(8, 2), flame(9, 2), flame(8, 3), flame(9, 3)];
    const [light, ...others] = flamesAt(together, 40).lights;
    expect(others).toEqual([]);
    // It stands over the middle of them.
    expect(light!.at.x).toBeCloseTo(9, 9);
    expect(light!.at.z).toBeCloseTo(3, 9);
    expect(light!.reach).toBeGreaterThan(3);
    // It flickers: its strength changes from moment to moment, and it never goes out while they burn.
    const strengths = Array.from(
      { length: 40 },
      (_, step) => flamesAt(together, 40 + step / 8).lights[0]!.strength,
    );
    expect(new Set(strengths.map((strength) => strength.toFixed(3))).size).toBeGreaterThan(10);
    expect(Math.min(...strengths)).toBeGreaterThan(0.2);
    // Tiles that another Blast set burning later have a light of their own.
    expect(flamesAt([...together, flame(20, 20, 30, 100)], 40).lights).toHaveLength(2);
  });

  it('the flames are lower and dimmer as they die down, and none stands over a Tile that burns no more', () => {
    const flames = [flame(8, 2)];
    const tongueGlow = (time: number): number => flamesAt(flames, time).tongues[0]!.glow;
    expect(tongueGlow(40)).toBeCloseTo(0.6, 9);
    expect(tongueGlow(80 - 7.5)).toBeCloseTo(0.3, 9);
    expect(tongueGlow(80 - 1.5)).toBeCloseTo(0.06, 9);
    const highest = (time: number): number =>
      Math.max(
        ...Array.from({ length: 20 }, (_, step) =>
          Math.max(...flamesAt(flames, time + step / 10).tongues.map((tongue) => tongue.to.y)),
        ),
      );
    expect(highest(77)).toBeLessThan(highest(40) / 2);
    expect(flamesAt(flames, 80).lights).toEqual([]);
    expect(drawnNothing(flamesAt(flames, 80))).toBe(true);
    expect(drawnNothing(flamesAt(flames, 9.9))).toBe(true);
  });

  it('the floor of a Tile that burns or has burned is scorched, from the moment it started to burn, and stays so', () => {
    const scorched = [
      { tile: at(8, 2), since: 10 },
      { tile: at(9, 2), since: 30 },
    ];
    const scorchAt = (time: number) => blastParts([], [], scorched, time).scorch;
    expect(scorchAt(9.9)).toEqual([]);
    expect(scorchAt(10)).toHaveLength(1);
    expect(scorchAt(30)).toHaveLength(2);
    // The mark lies on its Tile, spreads over the first moments, and then stays as it is, also once nothing burns.
    const [first] = scorchAt(10);
    const [whole] = scorchAt(20);
    expect(first!.radius).toBeLessThan(whole!.radius);
    expect(whole).toMatchObject({ x: first!.x, z: first!.z });
    expect(whole!.x).toBeGreaterThan(8.3);
    expect(whole!.x).toBeLessThan(8.7);
    expect(whole!.z).toBeGreaterThan(2.3);
    expect(whole!.z).toBeLessThan(2.7);
    expect(whole!.radius).toBeGreaterThan(0.5);
    expect(scorchAt(100_000)[0]).toEqual(whole);
    // The slider of the replay moved back before a Tile started to burn: its floor is not scorched yet.
    expect(scorchAt(20)).toHaveLength(1);
  });
});

describe('CSIM2: Blasts on the Map view, Harm', () => {
  const harmed = (values: Partial<BlastHarm> = {}): BlastHarm => ({
    combatant: 'enemies-2',
    at: 16,
    harm: { took: 'health', share: 0.5 },
    ...values,
  });

  it('the figure of a Combatant that a Blast or a burn harms flashes as a hit makes it flash', () => {
    const harms = [harmed()];
    // At once, and fading over the time a hit flashes for.
    expect(harmFlash(harms, 15.9, 'enemies-2')).toBeNull();
    const flash = harmFlash(harms, 16, 'enemies-2');
    expect(flash).toEqual({ took: 'health', strength: FLASH_LEAST + (1 - FLASH_LEAST) * 0.5 });
    expect(harmFlash(harms, 18, 'enemies-2')!.strength).toBeLessThan(flash!.strength);
    expect(harmFlash(harms, 16 + SHOT_TIMES.hitFlash, 'enemies-2')).toBeNull();
    // No other figure flashes.
    expect(harmFlash(harms, 16, 'agents-1')).toBeNull();
    expect(harmFlash([], 16, 'enemies-2')).toBeNull();
  });

  it('it flashes white where the harm took only armor, and the stronger the greater the share it took', () => {
    expect(harmFlash([harmed({ harm: { took: 'armor', share: 0.2 } })], 16, 'enemies-2')!.took).toBe('armor');
    const strength = (share: number): number =>
      harmFlash([harmed({ harm: { took: 'health', share } })], 16, 'enemies-2')!.strength;
    expect(strength(0.05)).toBeGreaterThanOrEqual(FLASH_LEAST);
    expect(strength(0.9)).toBeGreaterThan(strength(0.3));
    expect(strength(1)).toBeCloseTo(1, 9);
    // A share of more than all it had flashes no stronger.
    expect(strength(3)).toBe(strength(1));
  });

  it('of several harms of late, the one that flashes strongest is seen', () => {
    // A Blast took most of its armor, and a burn a little of its health 5 Time Units later.
    const harms = [
      harmed({ at: 16, harm: { took: 'armor', share: 0.9 } }),
      harmed({ at: 21, harm: { took: 'health', share: 0.1 } }),
    ];
    expect(harmFlash(harms, 16.5, 'enemies-2')!.took).toBe('armor');
    expect(harmFlash(harms, 21, 'enemies-2')!.took).toBe('health');
    expect(harmFlash(harms, 21, 'enemies-2')!.strength).toBeCloseTo(FLASH_LEAST + (1 - FLASH_LEAST) * 0.1, 9);
  });
});
