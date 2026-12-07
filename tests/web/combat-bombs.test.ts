/**
 * Tests of CSIM2, Fight, Selected Combatant, and Orders by pointer, on the modules that decide them without a
 * browser: the row of buttons of the Explosives a Combatant carries, the mark of an Explosive for a Bomb by pointer,
 * the Order input of a Bomb, and the preview of a Blast with its readout.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  EDGE_COLUMNS,
  TILE_SIZE_METRES,
  edgeOf,
  withTileObject,
  type Explosive,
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
import {
  EDGE_THICKNESS,
  SANDBAGS_HEIGHT,
  SANDBAGS_WIDTH,
  WALL_HEIGHT,
  WINDOW_HEAD,
  WINDOW_SILL,
  columnBoxes,
} from '../../src/web/combat-v2/map-model.ts';
import {
  CONTENT,
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_ROCKET,
  after,
  applied,
  at,
  begunByHand,
  combatant,
  field,
  scene,
  withPiece,
} from '../helpers/tactical-combat.ts';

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
      expect(blastPreviewOf(state, explosive.id, blast)).toBeNull();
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
    const preview = blastPreviewOf(state, TEST_FRAG.id, blast)!;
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
        columns: [0, 1, 2, 3, 4, 5, 6],
        falls: true,
      },
    ]);
    expect(preview.columns).toHaveLength(1);
    const [box] = preview.columns as [BlastPreview['columns'][number]];
    expect(box.x).toBeCloseTo(8.5, 9);
    expect(box.z).toBeCloseTo(2, 9);
    expect(box.y).toBeCloseTo(WALL_HEIGHT / 2, 9);
    expect(box.sizeX).toBeGreaterThan(TILE_SIZE_METRES - EDGE_THICKNESS);
    expect(box.sizeX).toBeLessThan(TILE_SIZE_METRES);
    expect(box.sizeY).toBeGreaterThan(WALL_HEIGHT);
    expect(box.sizeZ).toBeGreaterThan(EDGE_THICKNESS);
    expect([box.turn, box.pitch]).toEqual([0, 0]);
    // The Explosive that leaves flames: each Tile that would burn, as the rules return them.
    const flames = blastOf(state, 'agents-1', TEST_INCENDIARY, at(8, 4));
    if (!flames.allowed) {
      throw new Error(flames.message);
    }
    const burning = blastPreviewOf(state, TEST_INCENDIARY.id, flames)!;
    expect(burning.burning).toEqual(flames.burning);
    expect(burning.burning.length).toBeGreaterThan(0);
    expect(burning.breachRadius).toBe(0.75);
    expect(burning.blastRadius).toBe(1.5);
    // The Map view draws it from the readings, and nothing of it without them.
    const viewOf = (blastPreview: BlastPreview | null) =>
      combatViewAt({
        state,
        time: state.time,
        selected: 'agents-1',
        shotOf: () => null,
        readings: { ...NO_READINGS, blast: blastPreview },
      }).blastPreview;
    expect(viewOf(preview)).toBe(preview);
    expect(viewOf(null)).toBeNull();
    expect(combatViewOf([]).blastPreview).toBeNull();
  });

  it('the boxes of Voxel columns: those of an Edge piece along its Edge, and those of a Tile object row by row', () => {
    const column = TILE_SIZE_METRES / EDGE_COLUMNS;
    // The third and the fourth Voxel column of a Wall on a north Edge are one box, and the last one another.
    const wall = columnBoxes({
      edge: edgeOf(at(2, 1), 'north'),
      tile: null,
      piece: 'wall',
      columns: [2, 3, 6],
    });
    expect(wall).toHaveLength(2);
    expect(wall[0]!.x - wall[0]!.sizeX / 2).toBeCloseTo(2 + 2 * column, 9);
    expect(wall[0]!.x + wall[0]!.sizeX / 2).toBeCloseTo(2 + 4 * column, 9);
    expect(wall[0]).toMatchObject({ colour: 'wall', z: 1, sizeY: WALL_HEIGHT, sizeZ: EDGE_THICKNESS });
    // The Voxel column at an end of the Edge stops where the corner post stands.
    expect(wall[1]!.x - wall[1]!.sizeX / 2).toBeCloseTo(2 + 6 * column, 9);
    expect(wall[1]!.x + wall[1]!.sizeX / 2).toBeCloseTo(3 - EDGE_THICKNESS / 2, 9);
    // An Edge piece on a west Edge runs from north to south.
    const [west] = columnBoxes({
      edge: edgeOf(at(1, 2), 'west'),
      tile: null,
      piece: 'halfWall',
      columns: [0],
    });
    expect(west!.x).toBe(1);
    expect(west!.z - west!.sizeZ / 2).toBeCloseTo(2 + EDGE_THICKNESS / 2, 9);
    expect(west!.z + west!.sizeZ / 2).toBeCloseTo(2 + column, 9);
    // A Voxel column of a Wall with window holds the Wall under its opening and the Wall over it.
    const window = columnBoxes({
      edge: edgeOf(at(2, 1), 'north'),
      tile: null,
      piece: 'wallWithWindow',
      columns: [3],
    });
    expect(window.map((box) => [box.y - box.sizeY / 2, box.y + box.sizeY / 2])).toEqual([
      [0, WINDOW_SILL],
      [WINDOW_HEAD, WALL_HEIGHT],
    ]);
    // A Tile object: the Voxel column is 7 times its row from the north and its place from the west.
    const map = withTileObject(field(), at(4, 0), 'sandbags');
    expect(map.width).toBe(12);
    const bags = columnBoxes({ edge: null, tile: at(4, 0), piece: 'sandbags', columns: [8, 9, 15, 48] });
    expect(bags).toHaveLength(3);
    const rim = (TILE_SIZE_METRES - SANDBAGS_WIDTH) / 2;
    // The second and the third of the second row are one box.
    expect(bags[0]!.x - bags[0]!.sizeX / 2).toBeCloseTo(4 + column, 9);
    expect(bags[0]!.x + bags[0]!.sizeX / 2).toBeCloseTo(4 + 3 * column, 9);
    expect(bags[0]!.z - bags[0]!.sizeZ / 2).toBeCloseTo(column, 9);
    expect(bags[0]!.z + bags[0]!.sizeZ / 2).toBeCloseTo(2 * column, 9);
    expect(bags[0]).toMatchObject({ colour: 'sandbags', sizeY: SANDBAGS_HEIGHT });
    // The second of the third row.
    expect(bags[1]!.z - bags[1]!.sizeZ / 2).toBeCloseTo(2 * column, 9);
    // The last of the last row reaches no farther out than the Sandbags are drawn.
    expect(bags[2]!.x + bags[2]!.sizeX / 2).toBeCloseTo(5 - rim, 9);
    expect(bags[2]!.z + bags[2]!.sizeZ / 2).toBeCloseTo(1 - rim, 9);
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
