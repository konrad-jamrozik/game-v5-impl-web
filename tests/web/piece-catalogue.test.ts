/**
 * Tests of PCAT: Panel and Breaking a Piece, on the module that decides them without a browser. The kinds of Piece, the
 * PieceMaterials, and the Explosives are Fixture ones, so that no test depends on those of the Game build.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  edgePieceOn,
  layoutOf,
  tileObjectAt,
  type CombatMap,
  type Layout,
  type PieceKind,
} from '../../src/engine/index.ts';
import { pieceBreaking } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { mapShown } from '../../src/web/combat-v2/map-model.ts';
import {
  BREAK_NOTHING,
  BREAK_SMALL_HOLE,
  GROUND_AROUND,
  allKindsGround,
  blastPointAt,
  breakChoiceOf,
  breakChoices,
  breakWithOf,
  brokenWith,
  catalogueBlast,
  catalogueFigures,
  catalogueKinds,
  kindFacts,
  oneKindGround,
  selectedKind,
} from '../../src/web/combat-v2/piece-catalogue.ts';
import {
  CONTENT,
  PIECES,
  SANDBAGS_TOP,
  TEST_FRAG,
  TEST_ROCKET,
  boxPart,
  piecesWith,
} from '../helpers/tactical-combat.ts';

/** A Fixture kind of Tile object that fills 2 Tiles from west to east. */
const BENCH: PieceKind = {
  id: 'bench',
  name: 'Bench',
  standsOn: 'tiles',
  size: [2, 1],
  movement: null,
  sight: 'open',
  shelters: true,
  opensAs: null,
  parts: [boxPart([0, 0, 0], [30, SANDBAGS_TOP, 15], 'test_sack')],
  variants: [],
};
const WITH_BENCH = piecesWith([BENCH]);
const kindOf = (id: string): PieceKind => WITH_BENCH.kind(id)!;
const laid = (map: CombatMap): Layout => layoutOf(map, WITH_BENCH);
/** How many Edge pieces stand on a Combat map. */
const edgePieces = (map: CombatMap): number =>
  [...laid(map).northEdges, ...laid(map).westEdges].filter((piece) => piece !== null).length;

/** How the camera of these tests looks: a point 1 metre over the floor is seen 0.3 Tiles north-west of where it stands. */
const LEAN = { x: -0.3, z: -0.3 };
const DRAWN = { cutWalls: false, bursts: [] };

describe('PCAT: Panel', () => {
  it('Kinds: every PieceKind, the Edge pieces first and then the Tile objects, each by name, and the first is selected', () => {
    expect(catalogueKinds(WITH_BENCH).map((kind) => kind.name)).toEqual([
      'Door',
      'Doorway',
      'Half-wall',
      'Wall',
      'Wall with window',
      'Bench',
      'Sandbags',
    ]);
    expect(selectedKind(WITH_BENCH, '')?.id).toBe('door');
    expect(selectedKind(WITH_BENCH, 'sandbags')?.id).toBe('sandbags');
    // The kind last selected is one that the Game build has no more.
    expect(selectedKind(WITH_BENCH, 'statue')?.id).toBe('door');
  });

  it('Show, One kind: the kind stands alone with 3 Tiles of ground around it, an Edge piece on an Edge in the middle, beside a standing figure and a Kneeling figure of the Agents’ side', () => {
    const bench = oneKindGround(WITH_BENCH, kindOf('bench'), null, 0);
    expect([bench.map.width, bench.map.height]).toEqual([2 + 2 * GROUND_AROUND, 1 + 2 * GROUND_AROUND]);
    expect(tileObjectAt(laid(bench.map), { x: 3, y: 3 })?.kind.id).toBe('bench');
    expect(laid(bench.map).objects).toHaveLength(1);
    expect(edgePieces(bench.map)).toBe(0);
    // Turned by a quarter, it fills 1 Tile from west to east and 2 from north to south.
    const turned = oneKindGround(WITH_BENCH, kindOf('bench'), null, 1);
    expect([turned.map.width, turned.map.height]).toEqual([1 + 2 * GROUND_AROUND, 2 + 2 * GROUND_AROUND]);
    // An Edge piece stands on the Edge in the middle of the ground.
    const wall = oneKindGround(WITH_BENCH, kindOf('wall'), 'plaster', 0);
    expect([wall.map.width, wall.map.height]).toEqual([7, 6]);
    expect(edgePieceOn(laid(wall.map), { line: 'north', x: 3, y: 3 })).toMatchObject({
      kind: { id: 'wall' },
      variant: 'plaster',
    });
    expect(edgePieces(wall.map)).toBe(1);
    expect(laid(wall.map).objects).toHaveLength(0);
    expect(wall.places[0]?.at).toEqual({ x: 3.5, z: 3 });

    const figures = catalogueFigures(kindOf('bench'), 0);
    expect(figures.map((figure) => figure.side)).toEqual(['agents', 'agents']);
    expect(figures.map((figure) => figure.kneel > 0)).toEqual([false, true]);
    // Each stands on a Tile of the ground that the kind does not fill.
    for (const figure of figures) {
      expect(figure.x).toBeLessThan(bench.map.width);
      expect(tileObjectAt(laid(bench.map), { x: figure.x, y: figure.y })).toBeNull();
    }
  });

  it('Show, All kinds: every kind stands once on one bare ground, in rows, the Edge pieces first, with 1 Tile between one and the next, each behind its name', () => {
    const ground = allKindsGround(WITH_BENCH);
    expect(ground.places.map((place) => place.kind)).toEqual(
      catalogueKinds(WITH_BENCH).map((kind) => kind.id),
    );
    expect(edgePieces(ground.map)).toBe(5);
    expect(laid(ground.map).objects.map((object) => object.kind.id)).toEqual(['bench', 'sandbags']);
    expect(ground.map.groundMaterials).toHaveLength(0);
    // The first row runs from the west: each kind stands 1 Tile east of the one before it.
    const first = ground.places.filter((place) => place.at.z === ground.places[0]!.at.z);
    expect(first.length).toBeGreaterThan(1);
    first.slice(1).forEach((place, index) => {
      expect(place.at.x - first[index]!.at.x).toBe(2);
    });
    // Its name lies in front of it, i.e. south of it, as the opening camera looks from the south.
    for (const place of ground.places) {
      expect(place.name.x).toBe(place.at.x);
      expect(place.name.z).toBeGreaterThan(place.at.z);
    }
  });

  it('Facts: what the rules know of the kind selected', () => {
    expect(kindFacts(WITH_BENCH, kindOf('door'))).toEqual({
      name: 'Door',
      id: 'door',
      stands: 'Edge piece',
      movement: 'Open',
      sight: 'Blocked',
      shelters: 'Yes',
      opensAs: 'Doorway',
      top: '38 Voxels, 2.53 m',
      voxels: '1,292 Voxels in 34 Voxel columns',
      materials: [
        { id: 'test_stone', name: 'Test stone', colour: '#808080', stopsShots: true },
        { id: 'test_leaf', name: 'Test leaf', colour: '#3f6d54', stopsShots: true },
      ],
    });
    // A Tile object has its size in Tiles and no Movement, and a kind that is no Door opens as nothing.
    expect(kindFacts(WITH_BENCH, kindOf('bench'))).toMatchObject({
      stands: 'Tile object, 2 by 1 Tiles',
      movement: null,
      sight: 'Open',
      opensAs: null,
      top: '8 Voxels, 0.53 m',
      voxels: '3,600 Voxels in 450 Voxel columns',
    });
    // A PieceMaterial that stops no shot is said to stop none.
    expect(kindFacts(WITH_BENCH, kindOf('wall_with_window')).materials).toContainEqual({
      id: 'test_pane',
      name: 'Test pane',
      colour: '#9fc4d4',
      stopsShots: false,
    });
  });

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
