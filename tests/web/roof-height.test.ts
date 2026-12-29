/**
 * Tests of CSIM, Drawing of the Pieces, Roof: how high a roof lies, by the walls that carry it. The kinds of Piece and the
 * PieceMaterials are Fixture ones, so that no test depends on the kinds of the Game build.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  emptyCombatMap,
  withEdgePiece,
  withRoof,
  type CombatMap,
  type PieceKind,
  type PieceMaterial,
} from '../../src/engine/index.ts';
import { lookGeometry } from '../../src/web/tactical-combat/map-look.ts';
import { mapShown } from '../../src/web/tactical-combat/map-model.ts';
import { HALF_WALL_TOP, WALL_TOP, boxPart, piecesWith } from '../helpers/tactical-combat.ts';

const HIGH_WALL_TOP = 60;
const HIGH_WALL: PieceKind = {
  id: 'high_wall',
  name: 'High wall',
  standsOn: 'edge',
  size: null,
  movement: 'blocked',
  sight: 'blocked',
  shelters: true,
  opensAs: null,
  parts: [boxPart([-1, 0, -1], [16, HIGH_WALL_TOP, 1], 'test_stone')],
  variants: [],
};
const SLATE: PieceMaterial = {
  id: 'test_slate',
  name: 'Test slate',
  covers: 'roof',
  stopsShots: false,
  color: '#405060',
  pattern: 'plain',
  breaksAs: 'soft',
};
const PIECES = piecesWith([HIGH_WALL], [SLATE]);

/** Stands Edge pieces of a kind along sides of the 4 by 3 Tiles from 2, 2, over which the roof lies. */
function walled(
  map: CombatMap,
  kind: string,
  sides: readonly ('north' | 'south' | 'west' | 'east')[],
): CombatMap {
  let next = map;
  for (const side of sides) {
    const isAcross = side === 'north' || side === 'south';
    for (let k = 0; k < (isAcross ? 4 : 3); k += 1) {
      next = withEdgePiece(
        next,
        isAcross
          ? { line: 'north', x: 2 + k, y: side === 'north' ? 2 : 5 }
          : { line: 'west', x: side === 'west' ? 2 : 6, y: 2 + k },
        { kind, variant: null },
      );
    }
  }
  return next;
}

/** How high the roof lies over those Tiles, in Voxels. */
function heightOfRoof(map: CombatMap): number | undefined {
  const roofed = withRoof(map, { shape: 'flat', x: 2, y: 2, width: 4, depth: 3, material: 'test_slate' });
  return lookGeometry(mapShown(roofed, PIECES)).roofs[0]?.base;
}

const BLANK = emptyCombatMap('custom:1', 'Blank', 8, 7);

describe('how high a roof lies', () => {
  it('lies on the walls of its building', () => {
    expect(heightOfRoof(walled(BLANK, 'wall', ['north', 'south', 'west', 'east']))).toBe(WALL_TOP);
    expect(heightOfRoof(walled(BLANK, 'high_wall', ['north', 'south', 'west', 'east']))).toBe(HIGH_WALL_TOP);
  });

  it('lies on the Walls of a low wing, not on the High wall of the hall beside it', () => {
    const wing = walled(walled(BLANK, 'wall', ['north', 'south', 'west']), 'high_wall', ['east']);
    expect(heightOfRoof(wing)).toBe(WALL_TOP);
  });

  it('lies as high as a Wall where a wall carries one side alone, however high that wall is', () => {
    expect(heightOfRoof(walled(BLANK, 'high_wall', ['north']))).toBe(WALL_TOP);
  });

  it('lies on what stands under it where no side has a wall, and as high as a Wall over nothing', () => {
    expect(heightOfRoof(walled(BLANK, 'half_wall', ['north', 'south']))).toBe(HALF_WALL_TOP);
    expect(heightOfRoof(BLANK)).toBe(WALL_TOP);
  });
});
