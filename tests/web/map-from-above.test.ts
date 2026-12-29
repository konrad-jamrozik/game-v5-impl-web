/** MVIEW, Combat map from above: where the picture shows what is on a Combat map, decided without a browser. */
import { describe, expect, it } from 'vite-plus/test';
import {
  emptyCombatMap,
  withStartingArea,
  withTileObject,
  type CombatMap,
  type PieceKind,
  type Side,
} from '../../src/engine/index.ts';
import { mapFromAbove } from '../../src/web/tactical-combat/map-from-above.ts';
import { SANDBAGS_TOP, boxPart, piecesWith } from '../helpers/tactical-combat.ts';

/** A Fixture kind of Tile object that fills 2 Tiles from west to east and stands on the east one alone. */
const BENCH: PieceKind = {
  id: 'bench',
  name: 'Bench',
  standsOn: 'tiles',
  size: [2, 1],
  movement: null,
  sight: 'open',
  shelters: true,
  opensAs: null,
  parts: [boxPart([15, 0, 0], [30, SANDBAGS_TOP, 15], 'test_sack')],
  variants: [],
};
const PIECES = piecesWith([BENCH]);
const BLANK = emptyCombatMap('custom:1', 'Blank', 6, 4);

/** The rectangles, in Tiles, that the picture of a Combat map has beyond those of a blank one. */
const shownOn = (map: CombatMap, sides?: readonly Side[]) =>
  mapFromAbove(map, PIECES, sides)
    .slice(mapFromAbove(BLANK, PIECES).length)
    .map(({ x, y, width, height }) => ({ x, y, width, height }));

const tile = (x: number, y: number) => ({ x, y, width: 1, height: 1 });

describe('MVIEW: Combat map from above', () => {
  it('a Tile object is where it stands on the Combat map, turned clockwise by its quarter turns', () => {
    const turned = ([0, 1, 2, 3] as const).map((turns) =>
      shownOn(withTileObject(BLANK, PIECES, { x: 2, y: 1 }, { kind: 'bench', turns })),
    );
    // The east end of the two Tiles turns to the south, then to the west, and then to the north.
    expect(turned).toEqual([[tile(3, 1)], [tile(2, 2)], [tile(2, 1)], [tile(2, 1)]]);
  });

  it('only the Starting areas of the sides asked for are shown, so that the Player learns nothing of the Enemies', () => {
    const map = withStartingArea(
      withStartingArea(BLANK, PIECES, { x: 0, y: 3 }, 'agents'),
      PIECES,
      { x: 5, y: 0 },
      'enemies',
    );
    expect(shownOn(map, ['agents'])).toEqual([tile(0, 3)]);
    expect(shownOn(map, ['agents', 'enemies'])).toEqual([tile(5, 0), tile(0, 3)]);
  });
});
