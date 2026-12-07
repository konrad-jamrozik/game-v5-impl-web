/**
 * Tests of CSIM2, Fight, Selected Combatant, and Orders by pointer, on the modules that decide them without a
 * browser: the row of buttons of the Explosives a Combatant carries, the mark of an Explosive for a Bomb by pointer,
 * the Order input of a Bomb, and the preview of a Blast with its readout.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  TILE_VOXELS,
  edgeOf,
  type Explosive,
  type PieceKind,
  type TacticalBlast,
  type TacticalCombatState,
  type TilePosition,
} from '../../src/engine/index.ts';
import { tacticalBlast } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { isRejection } from '../../src/engine/result.ts';
import {
  BOMB_HELP_LINE,
  HELP_PARTS,
  NO_READINGS,
  blastPreviewOf,
  blastReadout,
  bombInput,
  combatViewAt,
  explosiveButtons,
  explosiveMarked,
  orderLine,
} from '../../src/web/combat-v2/combat-model.ts';
import {
  RING_STRETCHES,
  combatViewOf,
  ringStretches,
  type BlastPreview,
} from '../../src/web/combat-v2/combat-view.ts';
import { VOXEL, columnBoxes, heightOfVoxels, mapShown, type Box } from '../../src/web/combat-v2/map-model.ts';
import {
  CONTENT,
  HALF_WALL_TOP,
  LINTEL_FROM,
  PIECES,
  SANDBAGS_TOP,
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_MATERIALS,
  TEST_ROCKET,
  WALL_TOP,
  after,
  applied,
  at,
  begunByHand,
  boxPart,
  combatant,
  field,
  open,
  piecesWith,
  scene,
  withObject,
  withPiece,
} from '../helpers/tactical-combat.ts';

/** The colour of a Fixture PieceMaterial. */
const colourOf = (id: string): string => TEST_MATERIALS.find((material) => material.id === id)!.color;
const STONE = colourOf('test_stone');
const PLASTER = colourOf('test_plaster');
const SACK = colourOf('test_sack');

/** The Explosives of the examples of CSIM2, each with the values of a Fixture Explosive. */
const NAMED: readonly Explosive[] = [
  { ...TEST_FRAG, id: 'frag_grenade', name: 'Frag grenade' },
  { ...TEST_INCENDIARY, id: 'incendiary_grenade', name: 'Incendiary grenade' },
  { ...TEST_ROCKET, id: 'rocket', name: 'Rocket' },
  { ...TEST_CHARGE, id: 'c4_charge', name: 'C4 charge' },
];

/**
 * A fight by hand on a field: Agent 1 on (3, 3) with the Facing east, carrying one of each Fixture Explosive, Agent 2
 * and Agent 3 behind it, and Soldier 1 and Soldier 2 to the east.
 */
function fight(map = field()): TacticalCombatState {
  const explosives = Object.fromEntries(
    [TEST_FRAG, TEST_INCENDIARY, TEST_ROCKET, TEST_CHARGE].map((explosive) => [explosive.id, 1]),
  );
  return begunByHand(
    scene(
      map,
      [
        { tile: at(2, 2), setup: { name: 'Agent 1', explosives }, values: { facing: 'east' } },
        { tile: at(0, 5), setup: { name: 'Agent 2' }, values: { facing: 'east' } },
        { tile: at(0, 7), setup: { name: 'Agent 3' }, values: { facing: 'east' } },
      ],
      [
        { tile: at(10, 6), setup: { name: 'Soldier 1' }, values: { facing: 'west' } },
        { tile: at(8, 3), setup: { name: 'Soldier 2' }, values: { facing: 'west' } },
      ],
    ),
  );
}

/** What `getTacticalBlast` returns for a Bomb of a Combatant with a Fixture Explosive at a Tile. */
function blastOf(
  state: TacticalCombatState,
  id: string,
  explosive: Explosive,
  tile: TilePosition,
): TacticalBlast {
  const blast = tacticalBlast(CONTENT, state, id, explosive.id, tile);
  if (isRejection(blast)) {
    throw new Error(blast.message);
  }
  return blast;
}

/** A Blast that would do nothing, at the Blast point over (12, 7), unless `values` say otherwise. */
const would = (values: Partial<Extract<TacticalBlast, { allowed: true }>> = {}): TacticalBlast => ({
  allowed: true,
  blastPoint: { x: 80.5, y: 45.5, z: 0 },
  time: 100,
  pieces: [],
  harmed: [],
  burning: [],
  ...values,
});

/** A Wall on the north Edge of a Tile of row 7 of which Voxel columns would break. */
const breaks = (x: number, falls: boolean) => ({
  edge: edgeOf(at(x, 6), 'north'),
  tile: null,
  piece: 'wall' as const,
  columns: falls ? [0, 1, 2, 3, 4, 5, 6] : [0, 1],
  falls,
});

describe('CSIM2: Selected Combatant, Explosive buttons', () => {
  const state = fight();
  const agent = combatant(state, 'agents-1');

  it('one button for each Explosive the Combatant carries reads its name and how many of it the Combatant carries', () => {
    // In the order of the Explosives of the Tactical combat.
    expect(explosiveButtons(state, agent, null).map((button) => button.label)).toEqual([
      `${TEST_FRAG.name} ×1`,
      `${TEST_INCENDIARY.name} ×1`,
      `${TEST_ROCKET.name} ×1`,
      `${TEST_CHARGE.name} ×1`,
    ]);
    expect(explosiveButtons(state, agent, null).map((button) => button.explosive)).toEqual(
      state.explosives.map((explosive) => explosive.id),
    );
    // A Combatant that carries none has no button, and neither has an Explosive of which it carries none.
    expect(explosiveButtons(state, combatant(state, 'agents-2'), null)).toEqual([]);
    const some = { ...agent, explosives: { [TEST_ROCKET.id]: 0, [TEST_FRAG.id]: 2 } };
    expect(explosiveButtons(state, some, null).map((button) => button.label)).toEqual([
      `${TEST_FRAG.name} ×2`,
    ]);
    // With the name of an Explosive of the Game build, as CSIM2 gives it.
    const named: TacticalCombatState = { ...state, explosives: NAMED };
    expect(
      explosiveButtons(named, { ...agent, explosives: { frag_grenade: 2 } }, null).map(
        (button) => button.label,
      ),
    ).toEqual(['Frag grenade ×2']);
  });

  it('the button of an Explosive whose delivery is set gives the Bomb at the Tile the Combatant stands on, and any other marks its Explosive', () => {
    const buttons = explosiveButtons(state, agent, TEST_ROCKET.id);
    expect(buttons.map((button) => button.input)).toEqual([
      null,
      null,
      null,
      {
        kind: 'order',
        combatant: 'agents-1',
        order: { kind: 'bomb', explosive: TEST_CHARGE.id, tile: at(2, 2) },
      },
    ]);
    expect(buttons.map((button) => button.marked)).toEqual([false, false, true, false]);
    // An Explosive that is set is given at once, so its button is never marked.
    expect(explosiveButtons(state, agent, TEST_CHARGE.id).some((button) => button.marked)).toBe(false);
    // Each button says what pressing it does, and the marked one how the mark is taken away.
    expect(buttons[3]!.tooltip).toBe(
      `Give the Combatant the Bomb with the ${TEST_CHARGE.name} at the Tile it stands on`,
    );
    expect(buttons[2]!.tooltip).toContain('Press again, or Escape, to take the mark away');
    expect(buttons[0]!.tooltip).toContain(`Mark the ${TEST_FRAG.name}`);
    // The rules take the Order input of the button: the Combatant has the Bomb by hand.
    const sent = applied(state, buttons[3]!.input!);
    expect(combatant(sent, 'agents-1').order).toMatchObject({
      kind: 'bomb',
      explosive: TEST_CHARGE.id,
      tile: at(2, 2),
      by: 'input',
    });
    expect(orderLine(sent, combatant(sent, 'agents-1'))).toBe(
      `Bomb (3, 3) with a ${TEST_CHARGE.name} by hand`,
    );
    // A Combatant that is not Able to fight is given nothing.
    const fallen = { ...agent, condition: 'incapacitated' as const };
    expect(explosiveButtons(state, fallen, null).map((button) => button.disabledReason)).toEqual(
      Array.from({ length: 4 }, () => 'Agent 1 is not Able to fight'),
    );
    expect(buttons.every((button) => button.disabledReason === null)).toBe(true);
  });

  it('an Explosive is marked while the fight goes on and the selected Combatant is Able to fight and carries it', () => {
    expect(explosiveMarked(state, agent, TEST_FRAG.id)).toBe(TEST_FRAG.id);
    expect(explosiveMarked(state, agent, TEST_ROCKET.id)).toBe(TEST_ROCKET.id);
    // None was pressed, none is selected, and an Explosive that is set is never marked.
    expect(explosiveMarked(state, agent, null)).toBeNull();
    expect(explosiveMarked(state, null, TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(null, agent, TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(state, agent, TEST_CHARGE.id)).toBeNull();
    expect(explosiveMarked(state, agent, 'no_explosive')).toBeNull();
    // Another Combatant, which carries none of it, has no mark.
    expect(explosiveMarked(state, combatant(state, 'agents-2'), TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(state, { ...agent, condition: 'dead' }, TEST_FRAG.id)).toBeNull();
    // The mark goes once the Combatant has made the Release of the last it carried.
    const thrown = after(
      applied(state, bombInput('agents-1', TEST_FRAG.id, at(8, 2))),
      TEST_FRAG.releaseTime,
    );
    expect(combatant(thrown, 'agents-1').explosives[TEST_FRAG.id] ?? 0).toBe(0);
    expect(explosiveMarked(thrown, combatant(thrown, 'agents-1'), TEST_FRAG.id)).toBeNull();
    expect(explosiveMarked(thrown, combatant(thrown, 'agents-1'), TEST_ROCKET.id)).toBe(TEST_ROCKET.id);
    // And outside the fight, e.g. once the Tactical combat has ended.
    expect(explosiveMarked({ ...state, stage: 'ended' }, agent, TEST_FRAG.id)).toBeNull();
  });

  it('Bomb by pointer: the Order input gives the selected Combatant the Bomb with the marked Explosive at the Tile', () => {
    const input = bombInput('agents-1', TEST_FRAG.id, at(8, 2));
    expect(input).toEqual({
      kind: 'order',
      combatant: 'agents-1',
      order: { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(8, 2) },
    });
    const sent = applied(state, input);
    expect(orderLine(sent, combatant(sent, 'agents-1'))).toBe(`Bomb (9, 3) with a ${TEST_FRAG.name} by hand`);
  });

  it('the Help note tells of the Explosive buttons, the Bomb by pointer, and the preview of the Blast', () => {
    expect(HELP_PARTS.map((part) => part.heading)).toContain('Explosives');
    expect(HELP_PARTS.find((part) => part.heading === 'Explosives')?.text).toBe(BOMB_HELP_LINE);
    for (const told of ['one for each Explosive', 'whether or not Orders by pointer is on', 'Escape']) {
      expect(BOMB_HELP_LINE).toContain(told);
    }
    expect(HELP_PARTS.find((part) => part.heading === 'View')?.text).toContain(
      'Escape: take the mark of an Explosive away, then deselect, then close.',
    );
  });
});

describe('CSIM2: Orders by pointer, Blast', () => {
  const named: TacticalCombatState = { ...fight(), explosives: NAMED };

  it('the readout names the Explosive and the Tile and says what the Blast would do, as the worked example does', () => {
    const head = 'Frag grenade at (12, 7)';
    const pieces = [breaks(3, true), breaks(4, true), breaks(5, true), breaks(6, false), breaks(7, false)];
    const harmed = [
      { combatant: 'enemies-2', damage: 28 },
      { combatant: 'agents-3', damage: 6 },
    ];
    expect(blastReadout(named, 'frag_grenade', at(11, 6), would({ pieces, harmed }))).toEqual({
      text: `${head}: 3 Pieces fall, 2 more break · Soldier 2 −28 · Agent 3 −6`,
      refused: false,
    });
    // Each part only where the Blast would do it, and the Tiles that would burn after them.
    const read = (values: Parameters<typeof would>[0]): string =>
      blastReadout(named, 'frag_grenade', at(11, 6), would(values)).text;
    expect(read({})).toBe(`${head}: no harm`);
    expect(read({ pieces: [breaks(3, true)] })).toBe(`${head}: 1 Piece falls`);
    expect(read({ pieces: [breaks(3, false), breaks(4, false)] })).toBe(`${head}: 2 Pieces break`);
    expect(read({ harmed: [harmed[0]!] })).toBe(`${head}: Soldier 2 −28`);
    expect(read({ burning: [at(11, 6)] })).toBe(`${head}: 1 Tile burns`);
    expect(
      blastReadout(
        named,
        'incendiary_grenade',
        at(0, 0),
        would({ harmed, burning: Array.from({ length: 9 }, (_, x) => at(x, 0)) }),
      ).text,
    ).toBe('Incendiary grenade at (1, 1): Soldier 2 −28 · Agent 3 −6 · 9 Tiles burn');
  });

  it('the readout of a Blast the rules foresee reads what they return', () => {
    // Agent 1 throws at the Tile of Soldier 2, 6 Tiles east and a Tile south of it, in the open.
    const state = fight();
    const blast = blastOf(state, 'agents-1', TEST_FRAG, at(8, 3));
    if (!blast.allowed) {
      throw new Error(blast.message);
    }
    expect(blast.harmed.map((harm) => harm.combatant)).toContain('enemies-2');
    const told = blast.harmed.map((harm) => `${combatant(state, harm.combatant).name} −${harm.damage}`);
    expect(blastReadout(state, TEST_FRAG.id, at(8, 3), blast)).toEqual({
      text: `${TEST_FRAG.name} at (9, 4): ${told.join(' · ')}`,
      refused: false,
    });
  });

  it('where the rules would not let the Explosive be sent there, the readout says why, and the Map view shows no ring', () => {
    const state = fight(field(16));
    // A launched Explosive is sent to another Tile than the one its Combatant stands on, and a thrown one no farther
    // than its range, which is 10 Tiles: the Tile 13 Tiles east of Agent 1 is too far.
    const refused = [
      { explosive: TEST_ROCKET, tile: at(2, 2), reason: 'ownTile' },
      { explosive: TEST_FRAG, tile: at(15, 2), reason: 'outOfRange' },
    ];
    for (const { explosive, tile, reason } of refused) {
      const blast = blastOf(state, 'agents-1', explosive, tile);
      if (blast.allowed) {
        throw new Error('The rules would let the Release start.');
      }
      expect(blast.reason).toBe(reason);
      expect(blastReadout(state, explosive.id, tile, blast)).toEqual({ text: blast.message, refused: true });
      expect(blast.message).toContain(explosive.name);
      expect(blastPreviewOf(state, PIECES, explosive.id, blast)).toBeNull();
    }
    // A thrown Explosive may be sent to the Tile its Combatant stands on, which its Blast then harms.
    const own = blastOf(state, 'agents-1', TEST_FRAG, at(2, 2));
    if (!own.allowed) {
      throw new Error(own.message);
    }
    expect(blastReadout(state, TEST_FRAG.id, at(2, 2), own).text).toMatch(
      new RegExp(`^${TEST_FRAG.name} at \\(3, 3\\): Agent 1 −\\d+$`),
    );
  });

  it('the preview holds the Blast point, how far the Blast would break and how far it would harm, the Voxel columns that would break, and the Tiles that would burn', () => {
    // A Wall on the north Edge of the Tile that Agent 1 throws at, 6 Tiles east of it.
    const state = fight(withPiece(field(), at(8, 2), 'north', 'wall'));
    const blast = blastOf(state, 'agents-1', TEST_FRAG, at(8, 2));
    if (!blast.allowed) {
      throw new Error(blast.message);
    }
    const preview = blastPreviewOf(state, PIECES, TEST_FRAG.id, blast)!;
    // The Blast point of a thrown Explosive is the middle of its Tile, and the radii are in Tiles, which are metres.
    expect(preview.at).toEqual({ x: 8.5, z: 2.5 });
    expect(preview.breachRadius).toBe(1.15);
    expect(preview.blastRadius).toBe(3.5);
    expect(preview.burning).toEqual([]);
    // Every Voxel column of the Wall lies within 1.15 Tiles of the Blast point, so the Wall would fall: one box over
    // the whole of it, a little larger than the Wall is drawn, so that the tint covers it.
    expect(blast.pieces).toEqual([
      {
        edge: edgeOf(at(8, 2), 'north'),
        tile: null,
        piece: 'wall',
        columns: PIECES.form('wall').columns,
        falls: true,
      },
    ]);
    expect(preview.columns).toHaveLength(1);
    const [box] = preview.columns as [BlastPreview['columns'][number]];
    expect(box.x).toBeCloseTo(8.5, 9);
    expect(box.z).toBeCloseTo(2, 9);
    expect(box.y).toBeCloseTo(heightOfVoxels(WALL_TOP) / 2, 9);
    // The Wall is 2 Voxels thick and reaches a Voxel past each end of its Edge.
    const [long, high, thick] = [(TILE_VOXELS + 2) * VOXEL, heightOfVoxels(WALL_TOP), 2 * VOXEL];
    expect(box.sizeX).toBeGreaterThan(long);
    expect(box.sizeX).toBeLessThan(long + VOXEL);
    expect(box.sizeY).toBeGreaterThan(high);
    expect(box.sizeY).toBeLessThan(high + VOXEL);
    expect(box.sizeZ).toBeGreaterThan(thick);
    expect(box.sizeZ).toBeLessThan(thick + VOXEL);
    expect([box.turn, box.pitch]).toEqual([0, 0]);
    // The Explosive that leaves flames: each Tile that would burn, as the rules return them.
    const flames = blastOf(state, 'agents-1', TEST_INCENDIARY, at(8, 4));
    if (!flames.allowed) {
      throw new Error(flames.message);
    }
    const burning = blastPreviewOf(state, PIECES, TEST_INCENDIARY.id, flames)!;
    expect(burning.burning).toEqual(flames.burning);
    expect(burning.burning.length).toBeGreaterThan(0);
    expect(burning.breachRadius).toBe(0.75);
    expect(burning.blastRadius).toBe(1.5);
    // The Map view draws it from the readings, and nothing of it without them.
    const viewOf = (blastPreview: BlastPreview | null) =>
      combatViewAt({
        state,
        pieces: PIECES,
        time: state.time,
        selected: 'agents-1',
        shotOf: () => null,
        readings: { ...NO_READINGS, blast: blastPreview },
      }).blastPreview;
    expect(viewOf(preview)).toBe(preview);
    expect(viewOf(null)).toBeNull();
    expect(combatViewOf([]).blastPreview).toBeNull();
  });

  it('the boxes of Voxel columns: those of an Edge piece astride its Edge, and those of a Tile object as it is turned', () => {
    const T = TILE_VOXELS;
    // A Wall with the variant of plaster, a Half-wall on a west Edge, a Wall with window, a Door with that variant,
    // Sandbags, and a plank of 2 by 1 Tiles after one quarter turn.
    const plank: PieceKind = {
      ...PIECES.kind('sandbags')!,
      id: 'plank',
      size: [2, 1],
      parts: [boxPart([0, 0, 0], [2 * T, 4, T], 'test_sack')],
    };
    const pieces = piecesWith([plank]);
    let map = withPiece(open(8, 4), at(2, 1), 'north', 'wall', 'plaster');
    map = withPiece(map, at(1, 2), 'west', 'half_wall');
    map = withPiece(map, at(4, 2), 'north', 'wall_with_window');
    map = withPiece(map, at(6, 2), 'north', 'door', 'plaster');
    map = withObject(map, at(4, 0));
    map = withObject(map, at(7, 0), 'plank', 1, pieces);
    const shown = mapShown(map, pieces);
    /** Where a box lies, in Voxels: from west to east, from north to south, and from the ground up. */
    const reachOf = (box: Box): number[] =>
      [
        box.x - box.sizeX / 2,
        box.x + box.sizeX / 2,
        box.z - box.sizeZ / 2,
        box.z + box.sizeZ / 2,
        box.y - box.sizeY / 2,
        box.y + box.sizeY / 2,
      ].map((metres) => Math.round((metres / VOXEL) * 1e6) / 1e6);
    /** The numbers of the Voxel columns of a kind of Edge piece at some places along its Edge, in both of its rows. */
    const across = (...along: number[]): number[] => along.flatMap((l) => [l + 1, T + 2 + l + 1]);
    // The third and the fourth Voxel column along the Edge of a Wall are one box, and the seventh is another, each
    // in the colour that the variant of the Wall gives it.
    const wall = columnBoxes(shown, {
      edge: edgeOf(at(2, 1), 'north'),
      tile: null,
      piece: 'wall',
      columns: across(2, 3, 6),
    });
    expect(wall.map(reachOf)).toEqual([
      [2 * T + 2, 2 * T + 4, T - 1, T + 1, 0, WALL_TOP],
      [2 * T + 6, 2 * T + 7, T - 1, T + 1, 0, WALL_TOP],
    ]);
    expect(wall.map((box) => box.colour)).toEqual([PLASTER, PLASTER]);
    // An Edge piece on a west Edge runs from north to south: the Voxel columns before and at its north end.
    const west = columnBoxes(shown, {
      edge: edgeOf(at(1, 2), 'west'),
      tile: null,
      piece: 'half_wall',
      columns: across(-1, 0),
    });
    expect(west.map(reachOf)).toEqual([[T - 1, T + 1, 2 * T - 1, 2 * T + 1, 0, HALF_WALL_TOP]]);
    expect(west[0]!.colour).toBe(STONE);
    // A Voxel column of a Wall with window holds its sill, its pane, which is seen through, and its lintel.
    const window = columnBoxes(shown, {
      edge: edgeOf(at(4, 2), 'north'),
      tile: null,
      piece: 'wall_with_window',
      columns: across(7),
    });
    expect(window.map((box) => [...reachOf(box).slice(4), box.seeThrough])).toEqual([
      [0, HALF_WALL_TOP, false],
      [HALF_WALL_TOP, LINTEL_FROM, true],
      [LINTEL_FROM, WALL_TOP, false],
    ]);
    // The Voxel columns of an Open Door are those of the kind it is once opened, with the variant of the Door.
    const doorway = columnBoxes(shown, {
      edge: edgeOf(at(6, 2), 'north'),
      tile: null,
      piece: 'doorway',
      columns: across(-1, 7),
    });
    expect(doorway.map(reachOf)).toEqual([
      [6 * T - 1, 6 * T, 2 * T - 1, 2 * T + 1, 0, WALL_TOP],
      [6 * T + 7, 6 * T + 8, 2 * T - 1, 2 * T + 1, LINTEL_FROM, WALL_TOP],
    ]);
    expect(doorway.map((box) => box.colour)).toEqual([PLASTER, PLASTER]);
    // A Tile object: the number of a Voxel column is 15 times its row from the north plus its place from the west.
    const bags = columnBoxes(shown, {
      edge: null,
      tile: at(4, 0),
      piece: 'sandbags',
      columns: [T + 1, T + 2, 2 * T + 1, T * T - 1],
    });
    expect(bags.map(reachOf)).toEqual([
      // The second and the third of the second row are one box.
      [4 * T + 1, 4 * T + 3, 1, 2, 0, SANDBAGS_TOP],
      // The second of the third row.
      [4 * T + 1, 4 * T + 2, 2, 3, 0, SANDBAGS_TOP],
      // The last of the last row.
      [5 * T - 1, 5 * T, T - 1, T, 0, SANDBAGS_TOP],
    ]);
    expect(bags.every((box) => box.colour === SACK)).toBe(true);
    // A Tile object that is turned: its Voxel columns are named as it is before it is turned. The last of the first
    // row of the plank lies at the east end of its north side, which one quarter turn brings to its south-east.
    const turned = columnBoxes(shown, { edge: null, tile: at(7, 0), piece: 'plank', columns: [2 * T - 1] });
    expect(turned.map(reachOf)).toEqual([[8 * T - 1, 8 * T, 2 * T - 1, 2 * T, 0, 4]]);
    // A kind that the Game build has not has no box, and neither have no Voxel columns.
    expect(columnBoxes(shown, { edge: null, tile: at(0, 0), piece: 'no_such_kind', columns: [0] })).toEqual(
      [],
    );
    expect(
      columnBoxes(shown, { edge: edgeOf(at(2, 1), 'north'), tile: null, piece: 'wall', columns: [] }),
    ).toEqual([]);
  });

  it('a ring of the preview is drawn as straight stretches that close it around the Blast point', () => {
    const centre = { x: 5, z: 4 };
    const stretches = ringStretches(centre, 2, 8);
    expect(stretches).toHaveLength(8);
    const ends = stretches.map((stretch) => {
      const along = { x: Math.sin(stretch.turn), z: Math.cos(stretch.turn) };
      return [-1, 1].map((way) => ({
        x: stretch.x + (way * along.x * stretch.length) / 2,
        z: stretch.z + (way * along.z * stretch.length) / 2,
      }));
    });
    ends.forEach(([from, to], index) => {
      // Each end lies on the ring, and a stretch ends where the next one starts.
      for (const end of [from!, to!]) {
        expect(Math.hypot(end.x - centre.x, end.z - centre.z)).toBeCloseTo(2, 9);
      }
      const next = ends[(index + 1) % ends.length]!;
      const gap = Math.min(
        ...[from!, to!].flatMap((end) => next.map((other) => Math.hypot(end.x - other!.x, end.z - other!.z))),
      );
      expect(gap).toBeCloseTo(0, 9);
    });
    expect(ringStretches(centre, 3.5)).toHaveLength(RING_STRETCHES);
    expect(ringStretches(centre, 0)).toEqual([]);
  });
});
