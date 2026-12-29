/**
 * Tests of PCAT: Panel and Breaking a Piece, on the module that decides them without a browser. The kinds of Piece, the
 * PieceMaterials, and the Explosives are Fixture ones, so that no test depends on those of the Game build.
 */
import { describe, expect, it } from 'vite-plus/test';
import { pieceBreaking } from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import { mapShown } from '../../src/web/tactical-combat/map-model.ts';
import {
  BREAK_NOTHING,
  BREAK_SMALL_HOLE,
  blastPointAt,
  breakChoiceOf,
  breakChoices,
  breakWithOf,
  brokenWith,
  catalogueBlast,
  oneKindGround,
} from '../../src/web/tactical-combat/piece-catalogue.ts';
import { CONTENT, PIECES, SANDBAGS_TOP, TEST_FRAG, TEST_ROCKET } from '../helpers/tactical-combat.ts';

/** How the camera of these tests looks: a point 1 metre over the floor is seen 0.3 Tiles north-west of where it stands. */
const LEAN = { x: -0.3, z: -0.3 };
const DRAWN = { cutWalls: false, bursts: [] };

describe('PCAT: Panel', () => {
  it('Break: "Nothing", "Small hole", and each Explosive by its name; "Small hole" bursts by a breach radius of 0.2 and the blast of frag, and an Explosive by its own', () => {
    const explosives = [TEST_FRAG, TEST_ROCKET];
    expect(breakChoices(explosives).map((option) => option.label)).toEqual([
      'Nothing',
      'Small hole',
      'Test frag grenade',
      'Test rocket',
    ]);
    expect(breakWithOf(BREAK_NOTHING, explosives)).toBeNull();
    expect(breakWithOf(BREAK_SMALL_HOLE, explosives)).toMatchObject({ breachRadius: 20, look: 'frag' });
    expect(breakWithOf(breakChoiceOf(TEST_ROCKET), explosives)).toEqual({
      breachRadius: TEST_ROCKET.breachRadius,
      blastRadius: TEST_ROCKET.blastRadius,
      look: 'rocket',
      delivery: 'launched',
    });
    // An Explosive that the Game build has no more breaks nothing.
    expect(breakWithOf(breakChoiceOf(TEST_ROCKET), [TEST_FRAG])).toBeNull();
  });
});

describe('PCAT: Breaking a Piece', () => {
  const ground = oneKindGround(PIECES, PIECES.kind('sandbags')!, null, 0);
  const shown = mapShown(ground.map, PIECES);
  const top = SANDBAGS_TOP / 15;

  it('a click bursts at the point under the pointer, on the floor or on a Piece', () => {
    // The middle of the top of the Sandbags on the Tile (3, 3) is seen north-west of where it stands.
    const onTop = blastPointAt(shown, DRAWN, { x: 3.5 + LEAN.x * top, z: 3.5 + LEAN.z * top }, LEAN);
    expect(onTop.x).toBeCloseTo(3.5 * 15);
    expect(onTop.y).toBeCloseTo(3.5 * 15);
    expect(onTop.z).toBeCloseTo(SANDBAGS_TOP);
    // Its east side, a third of a metre over the floor.
    const onSide = blastPointAt(shown, DRAWN, { x: 3.9, z: 3.6 }, LEAN);
    expect(onSide.x).toBeCloseTo(4 * 15);
    expect(onSide.y).toBeCloseTo(3.7 * 15);
    expect(onSide.z).toBeCloseTo(5);
    // The floor, where no Piece stands under the pointer.
    expect(blastPointAt(shown, DRAWN, { x: 1.5, z: 1.5 }, LEAN)).toEqual({ x: 22.5, y: 22.5, z: 0 });
  });

  it('a click breaks by the first step of a Blast, which is shown as a Blast of a fight is, and no Tile burns', () => {
    const point = { x: 3.5 * 15, y: 3.5 * 15, z: SANDBAGS_TOP };
    const smallHole = breakWithOf(BREAK_SMALL_HOLE, [])!;
    const breaks = pieceBreaking(CONTENT, ground.map, [], point, smallHole.breachRadius);
    if (!Array.isArray(breaks)) {
      throw new Error('The rules break no Piece of the ground.');
    }
    expect(breaks.map((piece) => [piece.piece, piece.tile, piece.falls])).toEqual([
      ['sandbags', { x: 3, y: 3 }, false],
    ]);
    const blast = catalogueBlast(shown, breaks, { index: 0, time: 12, point, breakWith: smallHole }, []);
    expect(blast).toMatchObject({ burst: true, burstsAt: 12, look: 'frag', fell: false, burns: null });
    expect(blast.releasedAt).toBeLessThan(12);
    expect(blast.breachRadius).toBeCloseTo(0.2);
    // What broke is thrown as chunks.
    expect(blast.chunks.length).toBeGreaterThan(0);
  });

  it('what is broken stays broken: the Voxel columns that break are added to those of their Piece that were broken', () => {
    const tile = { x: 3, y: 3 };
    const edge = { line: 'north', x: 1, y: 1 } as const;
    const once = brokenWith([], [{ edge: null, tile, piece: 'sandbags', columns: [4, 2], falls: false }]);
    expect(once).toEqual([{ tile, columns: [2, 4] }]);
    const twice = brokenWith(once, [
      { edge: null, tile, piece: 'sandbags', columns: [2, 7], falls: false },
      { edge, tile: null, piece: 'wall', columns: [0], falls: false },
    ]);
    expect(twice).toEqual([
      { tile, columns: [2, 4, 7] },
      { edge, columns: [0] },
    ]);
    // A click that breaks nothing leaves what is broken as it is.
    expect(brokenWith(twice, [])).toBe(twice);
  });
});
