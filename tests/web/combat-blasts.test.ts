/**
 * Tests of CSIM2 with Explosives, on the modules that decide them without a browser: the Explosives of the Setup, the
 * lines of a Release, a Blast, a burn, and a Bomb with their colours, and what the Map view draws of a Piece whose
 * Voxel columns are broken, of a Burning Tile, and of an Explosive under way.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  EDGE_COLUMNS,
  EXPLOSIVES_CARRIED_MAX,
  TICK,
  TILE_SIZE_METRES,
  edgeOf,
  withTileObject,
  type BrokenPiece,
  type Explosive,
  type TacticalCombatState,
  type TacticalLogEntry,
  type TacticalOrderRequest,
  type TilePosition,
} from '../../src/engine/index.ts';
import {
  NO_READINGS,
  OPENING_EXPLOSIVES,
  OPENING_SEED,
  brokenColumnCount,
  combatViewAt,
  doingLine,
  explosiveCount,
  explosiveCountOfText,
  explosiveText,
  keptExplosives,
  logLine,
  logLines,
  openingTeams,
  orderLine,
  shownMapOf,
  tacticalSetupOf,
  withExplosiveCount,
} from '../../src/web/combat-v2/combat-model.ts';
import { EXPLOSIVE_MARK_SIZE, explosiveMark } from '../../src/web/combat-v2/combat-view.ts';
import {
  EDGE_THICKNESS,
  HALF_WALL_HEIGHT,
  SANDBAGS_HEIGHT,
  SANDBAGS_WIDTH,
  WALL_HEIGHT,
  indoorTiles,
  mapBoxes,
  standingStretches,
  type Box,
} from '../../src/web/combat-v2/map-model.ts';
import { MAP_PALETTE } from '../../src/web/combat-v2/palette.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_ROCKET,
  after,
  at,
  begunByHand,
  combatant,
  field,
  ordered,
  scene,
  withPiece,
} from '../helpers/tactical-combat.ts';

type Entry<Kind extends TacticalLogEntry['kind']> = Extract<TacticalLogEntry, { kind: Kind }>;
type BlastEntry = Entry<'blast'>;
type Harm = BlastEntry['harmed'][number];

/** The Explosives of the examples of CSIM2, Log lines, each with the values of a Fixture Explosive. */
const NAMED: readonly Explosive[] = [
  { ...TEST_FRAG, id: 'frag_grenade', name: 'Frag grenade' },
  { ...TEST_INCENDIARY, id: 'incendiary_grenade', name: 'Incendiary grenade' },
  { ...TEST_ROCKET, id: 'rocket', name: 'Rocket' },
  { ...TEST_CHARGE, id: 'c4_charge', name: 'C4 charge' },
];

/** A Bomb with an Explosive at a Tile. */
const bomb = (explosive: string, tile: TilePosition): TacticalOrderRequest => ({
  kind: 'bomb',
  explosive,
  tile,
});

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

/** The state at the first Tick from a state on at which a Combatant makes a Release. */
function releasing(state: TacticalCombatState, id: string): TacticalCombatState {
  let now = state;
  for (let tick = 0; tick < 200; tick += 1) {
    if (combatant(now, id).action?.kind === 'release') {
      return now;
    }
    now = after(now, TICK);
  }
  throw new Error(`${id} never makes a Release.`);
}

/** What a Blast or a burn took of a Combatant, with the values of the examples unless `values` say otherwise. */
const harm = (id: string, values: Partial<Harm> = {}): Harm => ({
  combatant: id,
  damage: 23,
  armorRemoved: 4,
  healthRemovedHundredths: 1900,
  left: 'ableToFight',
  fell: false,
  ...values,
});

/** A Piece of which a Blast broke Voxel columns. */
const piece = (x: number, fell: boolean): BlastEntry['pieces'][number] => ({
  edge: edgeOf(at(x, 6), 'north'),
  tile: null,
  piece: 'wall',
  columns: fell ? [0, 1, 2, 3, 4, 5, 6] : [0, 1],
  fell,
});

/** The Blast of a Frag grenade of Agent 1 over (12, 7), which did nothing unless `values` say otherwise. */
const blast = (time: number, values: Partial<BlastEntry> = {}): BlastEntry => ({
  time,
  kind: 'blast',
  explosive: 'frag_grenade',
  by: 'agents-1',
  point: { x: 80.5, y: 45.5, z: 0 },
  tile: at(11, 6),
  pieces: [],
  harmed: [],
  tilesSetBurning: 0,
  ...values,
});

/** The Release of an Explosive by Agent 1 at (12, 7). */
const release = (time: number, explosive: string): Entry<'release'> => ({
  time,
  kind: 'release',
  combatant: 'agents-1',
  explosive,
  tile: at(11, 6),
  from: { x: 17.5, y: 17.5, z: 17.5 },
  point: { x: 80.5, y: 45.5, z: 0 },
  bursts: time + 100,
});

describe('CSIM2: Setup, Explosives', () => {
  it('the field of an Explosive whose delivery is thrown opens at 1, and every other at 0', () => {
    expect(
      NAMED.map((explosive) => [explosive.delivery, explosiveCount(OPENING_EXPLOSIVES, 'agents', explosive)]),
    ).toEqual([
      ['thrown', 1],
      ['thrown', 1],
      ['launched', 0],
      ['set', 0],
    ]);
  });

  it('a field holds what it was set to, for its side alone', () => {
    const [frag, , rocket] = NAMED as [Explosive, Explosive, Explosive];
    const set = withExplosiveCount(
      withExplosiveCount(OPENING_EXPLOSIVES, 'agents', frag.id, 0),
      'enemies',
      rocket.id,
      3,
    );
    expect(set).toEqual({ agents: { frag_grenade: 0 }, enemies: { rocket: 3 } });
    expect(explosiveCount(set, 'agents', frag)).toBe(0);
    expect(explosiveCount(set, 'enemies', frag)).toBe(1);
    expect(explosiveCount(set, 'enemies', rocket)).toBe(3);
    expect(explosiveCount(set, 'agents', rocket)).toBe(0);
    // The fields that were never set are not held, so that each opens as it does.
    expect(OPENING_EXPLOSIVES).toEqual({ agents: {}, enemies: {} });
  });

  it('a field holds a whole number from 0 to 9: the last digit typed, and 0 where its text has none', () => {
    expect(EXPLOSIVES_CARRIED_MAX).toBe(9);
    expect(['', '0', '7', '9', '13', '90', 'x', '2.5'].map(explosiveCountOfText)).toEqual([
      0, 0, 7, 9, 3, 0, 0, 5,
    ]);
    // A count that is none, e.g. one kept by another Game build, opens as the field does.
    const [frag] = NAMED as [Explosive];
    for (const count of [10, -1, 1.5, '2', null]) {
      const kept = keptExplosives({ agents: { frag_grenade: count }, enemies: { frag_grenade: 4 } });
      expect(kept).toEqual({ agents: {}, enemies: { frag_grenade: 4 } });
      expect(explosiveCount(kept, 'agents', frag)).toBe(1);
    }
    expect(keptExplosives(undefined)).toEqual(OPENING_EXPLOSIVES);
    expect(keptExplosives({ agents: [1] })).toEqual(OPENING_EXPLOSIVES);
  });

  it('Place: each Combatant of a side carries what the fields of its side hold, of the Explosives of the Game build', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const content = ok(tools.getContent());
    const explosives = ok(tools.getExplosives());
    const map = ok(tools.getCombatMaps())[0]!;
    const teams = openingTeams(content, map);
    // As the fields open: one of each thrown Explosive, and none of any other.
    const opening = Object.fromEntries(
      explosives.filter((explosive) => explosive.delivery === 'thrown').map((explosive) => [explosive.id, 1]),
    );
    expect(Object.keys(opening).length).toBeGreaterThan(0);
    expect(Object.keys(opening).length).toBeLessThan(explosives.length);
    const opened = tacticalSetupOf(content, map, teams, OPENING_SEED, explosives, OPENING_EXPLOSIVES);
    for (const row of [...opened.agents, ...opened.enemies]) {
      expect(row.explosives).toEqual(opening);
    }
    // The Agents carry 2 of the last Explosive and none of the first, and the Enemies carry none at all.
    const [first, last] = [explosives[0]!, explosives.at(-1)!];
    let carried = withExplosiveCount(
      withExplosiveCount(OPENING_EXPLOSIVES, 'agents', first.id, 0),
      'agents',
      last.id,
      2,
    );
    for (const explosive of explosives) {
      carried = withExplosiveCount(carried, 'enemies', explosive.id, 0);
    }
    const setup = tacticalSetupOf(content, map, teams, OPENING_SEED, explosives, carried);
    const agentsCarry = { ...opening, [last.id]: 2 };
    delete agentsCarry[first.id];
    for (const row of setup.agents) {
      expect(row.explosives).toEqual(agentsCarry);
    }
    for (const row of setup.enemies) {
      expect(row.explosives).toEqual({});
    }
    const placing = ok(tools.startTacticalCombat(setup));
    expect(placing.combatants.map((item) => item.explosives)).toEqual([
      ...setup.agents.map(() => agentsCarry),
      ...setup.enemies.map(() => ({})),
    ]);
    // Without the Explosives of the Game build, no Combatant carries any.
    expect(tacticalSetupOf(content, map, teams, OPENING_SEED).agents[0]!.explosives).toEqual({});
  });
});

describe('CSIM2: Log lines, Explosives', () => {
  const state: TacticalCombatState = { ...fight(), explosives: NAMED };
  const line = (entry: TacticalLogEntry): string => logLine(state, entry);

  it('reads a Release by the delivery of its Explosive, with the Tile the Explosive was sent to', () => {
    expect(line(release(300, 'frag_grenade'))).toBe('300 · Agent 1 throws a Frag grenade at (12, 7)');
    expect(line(release(300, 'rocket'))).toBe('300 · Agent 1 launches a Rocket at (12, 7)');
    expect(line(release(300, 'c4_charge'))).toBe('300 · Agent 1 sets a C4 charge at (12, 7)');
    // A name that starts with a vowel takes "an".
    expect(line(release(300, 'incendiary_grenade'))).toBe(
      '300 · Agent 1 throws an Incendiary grenade at (12, 7)',
    );
    expect(explosiveText(state, 'incendiary_grenade')).toBe('an Incendiary grenade');
  });

  it('reads a Blast with the Pieces it broke, each Combatant it harmed, and the Tiles it set burning, as the worked example does', () => {
    const head = '400 · Frag grenade of Agent 1 bursts at (12, 7)';
    const pieces = [piece(3, true), piece(4, true), piece(5, true), piece(6, false), piece(7, false)];
    const harmed = [
      harm('enemies-2'),
      harm('agents-3', { armorRemoved: 0, healthRemovedHundredths: 600, left: 'incapacitated', fell: true }),
    ];
    expect(line(blast(400, { pieces, harmed, tilesSetBurning: 9 }))).toBe(
      `${head}: 3 Pieces fall, 2 more break; Soldier 2: armor −4, health −19; Agent 3: health −6, Agent 3 is Incapacitated; 9 Tiles burn`,
    );
    // Each part only where the Blast did it.
    expect(line(blast(400))).toBe(`${head}: no harm`);
    expect(line(blast(400, { pieces }))).toBe(`${head}: 3 Pieces fall, 2 more break`);
    expect(line(blast(400, { harmed: [harm('enemies-2')] }))).toBe(
      `${head}: Soldier 2: armor −4, health −19`,
    );
    expect(line(blast(400, { tilesSetBurning: 9 }))).toBe(`${head}: 9 Tiles burn`);
    // One of a kind reads as one.
    expect(line(blast(400, { pieces: [piece(3, true)], tilesSetBurning: 1 }))).toBe(
      `${head}: 1 Piece falls; 1 Tile burns`,
    );
    expect(line(blast(400, { pieces: [piece(3, true), piece(4, false)] }))).toBe(
      `${head}: 1 Piece falls, 1 more breaks`,
    );
    expect(line(blast(400, { pieces: [piece(3, false)] }))).toBe(`${head}: 1 Piece breaks`);
    expect(line(blast(400, { pieces: [piece(3, false), piece(4, false)] }))).toBe(`${head}: 2 Pieces break`);
    // Health that is not whole reads as it is, and a Combatant left dead is named as a Fire names it.
    expect(
      line(
        blast(400, {
          harmed: [
            harm('enemies-1', { armorRemoved: 0, healthRemovedHundredths: 850, left: 'dead', fell: true }),
          ],
        }),
      ),
    ).toBe(`${head}: Soldier 1: health −8.5, Soldier 1 is dead`);
    // The Tile is the one over which the Blast point lies, and the Explosive is named by its name.
    expect(line(blast(1400, { explosive: 'rocket', by: 'enemies-2', tile: at(0, 0) }))).toBe(
      '1,400 · Rocket of Soldier 2 bursts at (1, 1): no harm',
    );
  });

  it('reads a burn with what it took, and it ends as a Fire does where it leaves the Combatant dead or Incapacitated', () => {
    const burn = (values: Partial<Harm> = {}): TacticalLogEntry => ({
      time: 450,
      kind: 'burn',
      ...harm('enemies-2', { damage: 4, armorRemoved: 2, healthRemovedHundredths: 200, ...values }),
    });
    expect(line(burn())).toBe('450 · Soldier 2 burns: armor −2, health −2');
    expect(line(burn({ armorRemoved: 0, healthRemovedHundredths: 400 }))).toBe(
      '450 · Soldier 2 burns: health −4',
    );
    expect(line(burn({ left: 'dead', fell: true }))).toBe(
      '450 · Soldier 2 burns: armor −2, health −2, Soldier 2 is dead',
    );
    expect(line(burn({ left: 'incapacitated', fell: true }))).toBe(
      '450 · Soldier 2 burns: armor −2, health −2, Soldier 2 is Incapacitated',
    );
  });

  it('reads the Order input of a Bomb with its Tile and its Explosive', () => {
    const input = (order: TacticalOrderRequest): string =>
      line({ time: 120, kind: 'input', input: { kind: 'order', combatant: 'agents-1', order } });
    expect(input(bomb('frag_grenade', at(11, 6)))).toBe(
      '120 · Agent 1 is ordered: Bomb (12, 7) with a Frag grenade',
    );
    expect(input(bomb('c4_charge', at(2, 2)))).toBe('120 · Agent 1 is ordered: Bomb (3, 3) with a C4 charge');
  });

  it("gives a line the colour of what it tells, as seen from the Agents' side, and the Combatants it names", () => {
    const burn = (id: string): TacticalLogEntry => ({ time: 450, kind: 'burn', ...harm(id) });
    const log: TacticalLogEntry[] = [
      {
        time: 120,
        kind: 'input',
        input: { kind: 'order', combatant: 'agents-1', order: bomb('frag_grenade', at(11, 6)) },
      },
      release(300, 'frag_grenade'),
      blast(400),
      blast(400, { pieces: [piece(3, true)], tilesSetBurning: 9 }),
      blast(400, { harmed: [harm('enemies-2')] }),
      blast(400, { harmed: [harm('enemies-2'), harm('agents-3')] }),
      blast(400, { by: 'enemies-1', harmed: [harm('enemies-2')] }),
      burn('enemies-2'),
      burn('agents-3'),
    ];
    const lines = logLines({ ...state, log, time: 600 });
    expect(lines.map((item) => item.tone)).toEqual([
      // An Order input and a Release: Text.
      'plain',
      'plain',
      // A Blast that harmed no Combatant, whatever it broke or set burning: Text secondary.
      'muted',
      'muted',
      // A Blast that harmed only Enemies: Positive, whoever sent the Explosive.
      'positive',
      // A Blast that harmed an Agent: Danger, also where it harmed an Enemy as well.
      'danger',
      'positive',
      // A burn has the colour of whom it harmed.
      'positive',
      'danger',
    ]);
    expect(lines.map((item) => item.combatants)).toEqual([
      ['agents-1'],
      ['agents-1'],
      ['agents-1'],
      ['agents-1'],
      ['agents-1', 'enemies-2'],
      ['agents-1', 'enemies-2', 'agents-3'],
      ['enemies-1', 'enemies-2'],
      ['enemies-2'],
      ['agents-3'],
    ]);
  });

  it('reads what a Combatant does over its Release, and the Bomb it has', () => {
    const started = fight();
    const sent = ordered(started, 'agents-1', bomb(TEST_FRAG.id, at(8, 2)));
    expect(orderLine(sent, combatant(sent, 'agents-1'))).toBe(`Bomb (9, 3) with a ${TEST_FRAG.name} by hand`);
    const doing = (explosive: Explosive, tile: TilePosition): string => {
      const now = releasing(ordered(started, 'agents-1', bomb(explosive.id, tile)), 'agents-1');
      return doingLine(now, combatant(now, 'agents-1'));
    };
    expect(doing(TEST_FRAG, at(8, 2))).toBe(`Throws a ${TEST_FRAG.name}`);
    expect(doing(TEST_ROCKET, at(8, 2))).toBe(`Launches a ${TEST_ROCKET.name}`);
    expect(doing(TEST_CHARGE, at(2, 2))).toBe(`Sets a ${TEST_CHARGE.name}`);
  });

  it('the Tactical log of a fight reads its Release, its Blast, and its burns in their order', () => {
    // Agent 1 throws the Explosive that leaves flames at the Tile of Soldier 2, 6 Tiles east and a Tile south of it.
    const sent = ordered(fight(), 'agents-1', bomb(TEST_INCENDIARY.id, at(8, 3)));
    const end = after(sent, 200);
    // The lines from the Order input on, which follows the inputs that begin the fight by hand.
    const lines = logLines(end);
    const from = lines.findIndex((item) => item.text.includes('is ordered'));
    const texts = lines.slice(from).map((item) => item.text);
    const name = TEST_INCENDIARY.name;
    expect(texts[0]).toBe(`0 · Agent 1 is ordered: Bomb (9, 4) with a ${name}`);
    expect(texts[1]).toBe(`${TEST_INCENDIARY.releaseTime} · Agent 1 throws a ${name} at (9, 4)`);
    expect(texts[2]).toMatch(
      new RegExp(`^\\d+ · ${name} of Agent 1 bursts at \\(9, 4\\): Soldier 2: health −12; 21 Tiles burn$`),
    );
    expect(texts[3]).toMatch(/^\d+ · Soldier 2 burns: health −4$/);
    expect(lines.slice(from, from + 4).map((item) => item.tone)).toEqual([
      'plain',
      'plain',
      'positive',
      'positive',
    ]);
  });
});

describe('CSIM2: Drawing of the Pieces, broken Voxel columns', () => {
  const VIEW = { x: -1, z: -1 } as const;
  /** A field 6 by 4 with a Wall on the north Edge of (3, 2), a Half-wall on the west Edge of (2, 3), and Sandbags on (5, 1). */
  const map = withTileObject(
    withPiece(withPiece(field(6), at(2, 1), 'north', 'wall'), at(1, 2), 'west', 'halfWall'),
    at(4, 0),
    'sandbags',
  );
  const wall = edgeOf(at(2, 1), 'north');
  const halfWall = edgeOf(at(1, 2), 'west');
  const isPost = (box: Box): boolean =>
    Number.isInteger(box.x) &&
    Number.isInteger(box.z) &&
    box.sizeX === EDGE_THICKNESS &&
    box.sizeZ === EDGE_THICKNESS;
  const boxesOf = (broken: readonly BrokenPiece[]): Box[] =>
    mapBoxes(map, { cutWalls: false, view: VIEW, broken });
  /** The boxes of one colour that are no corner post, each by the stretch it covers from west to east and its height. */
  const along = (boxes: readonly Box[], colour: string): number[][] =>
    boxes
      .filter((box) => !isPost(box) && box.colour === colour)
      .map((box) => [box.x - box.sizeX / 2, box.x + box.sizeX / 2, box.y + box.sizeY / 2]);
  const postsOf = (boxes: readonly Box[]): string[] =>
    boxes
      .filter(isPost)
      .map((box) => `${box.x},${box.z} ${box.colour}`)
      .sort();
  const close = (actual: number[][], expected: number[][]): void => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((values, place) => {
      values.forEach((value, index) => expect(value).toBeCloseTo(expected[place]![index]!, 9));
    });
  };
  const column = TILE_SIZE_METRES / EDGE_COLUMNS;
  const post = EDGE_THICKNESS / 2;

  it('the stretches over which the Voxel columns of a row of 7 stand', () => {
    const seventh = (count: number): number => count / EDGE_COLUMNS;
    expect(standingStretches([])).toEqual([{ from: 0, to: 1 }]);
    expect(standingStretches([3])).toEqual([
      { from: 0, to: seventh(3) },
      { from: seventh(4), to: 1 },
    ]);
    expect(standingStretches([0, 1, 2])).toEqual([{ from: seventh(3), to: 1 }]);
    expect(standingStretches([0, 6])).toEqual([{ from: seventh(1), to: seventh(6) }]);
    expect(standingStretches([1, 3, 5])).toHaveLength(4);
    expect(standingStretches([0, 1, 2, 3, 4, 5, 6])).toEqual([]);
  });

  it('draws a Piece whole while none of its Voxel columns is broken', () => {
    expect(boxesOf([])).toEqual(mapBoxes(map, { cutWalls: false, view: VIEW }));
    close(along(boxesOf([]), 'wall'), [[2 + post, 3 - post, WALL_HEIGHT]]);
    expect(postsOf(boxesOf([]))).toEqual(['1,2 halfWall', '1,3 halfWall', '2,1 wall', '3,1 wall'].sort());
  });

  it('draws an Edge piece only where its Voxel columns stand, so that a gap is seen to be a gap', () => {
    // The fourth Voxel column of the Wall is broken: the Wall is drawn on either side of it.
    const gap = boxesOf([{ edge: wall, columns: [3] }]);
    close(along(gap, 'wall'), [
      [2 + post, 2 + 3 * column, WALL_HEIGHT],
      [2 + 4 * column, 3 - post, WALL_HEIGHT],
    ]);
    // Its corner posts stand, as the Voxel columns at its ends do, and no other Piece is drawn otherwise.
    expect(postsOf(gap)).toEqual(postsOf(boxesOf([])));
    expect(along(gap, 'halfWall')).toEqual(along(boxesOf([]), 'halfWall'));
    expect(along(gap, 'sandbags')).toEqual(along(boxesOf([]), 'sandbags'));
  });

  it('a corner post stands at an end of an Edge piece only where the Voxel column at that end stands', () => {
    // The first three Voxel columns of the Wall, from its west end, and the last of the Half-wall, at its south end.
    const ends = boxesOf([
      { edge: wall, columns: [0, 1, 2] },
      { edge: halfWall, columns: [6] },
    ]);
    close(along(ends, 'wall'), [[2 + 3 * column, 3 - post, WALL_HEIGHT]]);
    expect(postsOf(ends)).toEqual(['1,2 halfWall', '3,1 wall']);
    // The Half-wall runs from north to south: it is drawn from its north post to its last Voxel column.
    const [low] = ends.filter((box) => !isPost(box) && box.colour === 'halfWall');
    expect(low!.z - low!.sizeZ / 2).toBeCloseTo(2 + post, 9);
    expect(low!.z + low!.sizeZ / 2).toBeCloseTo(2 + 6 * column, 9);
    expect(low!.y + low!.sizeY / 2).toBeCloseTo(HALF_WALL_HEIGHT, 9);
  });

  it('draws a Tile object row by row, each row over the Voxel columns of it that stand', () => {
    // Three Voxel columns of the west side of the Sandbags are broken: those of the third, fourth, and fifth row.
    const broken = [2, 3, 4].map((row) => row * EDGE_COLUMNS);
    const boxes = boxesOf([{ tile: at(4, 0), columns: broken }]).filter((box) => box.colour === 'sandbags');
    expect(boxes).toHaveLength(EDGE_COLUMNS);
    const rim = (TILE_SIZE_METRES - SANDBAGS_WIDTH) / 2;
    boxes.forEach((box, row) => {
      const gapped = row >= 2 && row <= 4;
      expect(box.x - box.sizeX / 2).toBeCloseTo(4 + (gapped ? column : rim), 9);
      expect(box.x + box.sizeX / 2).toBeCloseTo(5 - rim, 9);
      expect(box.y + box.sizeY / 2).toBeCloseTo(SANDBAGS_HEIGHT, 9);
    });
    // Together they cover what the Sandbags cover whole, less the three Voxel columns.
    const area = boxes.reduce((sum, box) => sum + box.sizeX * box.sizeZ, 0);
    expect(area).toBeCloseTo(SANDBAGS_WIDTH ** 2 - 3 * (column - rim) * column, 9);
    expect(boxes[0]!.z - boxes[0]!.sizeZ / 2).toBeCloseTo(rim, 9);
    expect(boxes.at(-1)!.z + boxes.at(-1)!.sizeZ / 2).toBeCloseTo(1 - rim, 9);
  });

  it('a Piece that fell is gone, and what is indoors follows the Pieces as they stand', () => {
    // A room of one Tile, closed in by Walls, in a state that holds which of their Voxel columns are broken.
    let room = field();
    for (const side of ['north', 'east', 'south', 'west'] as const) {
      room = withPiece(room, at(5, 4), side, 'wall');
    }
    const east = edgeOf(at(5, 4), 'east');
    const standing: TacticalCombatState = { ...fight(), map: room };
    const indoorsOf = (state: TacticalCombatState): number =>
      indoorTiles(shownMapOf(state)).filter((indoors) => indoors).length;
    const wallsOf = (state: TacticalCombatState): number =>
      mapBoxes(shownMapOf(state), { cutWalls: false, view: VIEW, broken: state.broken }).filter(
        (box) => !isPost(box),
      ).length;
    expect(brokenColumnCount(standing)).toBe(0);
    expect([indoorsOf(standing), wallsOf(standing)]).toEqual([1, 4]);
    // A Wall with a gap stands, so the room is indoors, and the Wall is drawn in two parts.
    const gapped: TacticalCombatState = { ...standing, broken: [{ edge: east, columns: [2, 3] }] };
    expect(brokenColumnCount(gapped)).toBe(2);
    expect([indoorsOf(gapped), wallsOf(gapped)]).toEqual([1, 5]);
    // A Wall of which no Voxel column stands is on the Combat map no more: the room is open to the rim.
    const fallen: TacticalCombatState = {
      ...standing,
      broken: [{ edge: east, columns: [0, 1, 2, 3, 4, 5, 6] }],
    };
    expect(brokenColumnCount(fallen)).toBe(EDGE_COLUMNS);
    expect([indoorsOf(fallen), wallsOf(fallen)]).toEqual([0, 3]);
  });
});

describe('CSIM2: Blasts on the Map view', () => {
  const viewOf = (state: TacticalCombatState) =>
    combatViewAt({ state, time: state.time, selected: null, shotOf: () => null, readings: NO_READINGS });

  it('marks each Explosive under way at its Blast point, from its Release to its Blast', () => {
    // Agent 1 throws at the Tile in column 9 of row 3, 6 Tiles east of it.
    const sent = ordered(fight(), 'agents-1', bomb(TEST_FRAG.id, at(8, 2)));
    expect(viewOf(after(sent, TEST_FRAG.releaseTime - TICK)).explosives).toEqual([]);
    const released = after(sent, TEST_FRAG.releaseTime);
    // The Blast point of a thrown Explosive is the middle of its Tile, on the ground.
    expect(viewOf(released).explosives).toEqual([{ x: 8.5, y: 0, z: 2.5 }]);
    const flight = TEST_FRAG.flightTime! * 6 + TEST_FRAG.fuse;
    expect(viewOf(after(released, flight - TICK)).explosives).toHaveLength(1);
    expect(viewOf(after(released, flight)).explosives).toEqual([]);
  });

  it('the mark is a small box turned an eighth of a turn, in Warning, that stands on the floor at the least', () => {
    const onTheGround = explosiveMark({ x: 8.5, y: 0, z: 2.5 });
    expect(onTheGround).toEqual({
      x: 8.5,
      y: EXPLOSIVE_MARK_SIZE / 2,
      z: 2.5,
      sizeX: EXPLOSIVE_MARK_SIZE,
      sizeY: EXPLOSIVE_MARK_SIZE,
      sizeZ: EXPLOSIVE_MARK_SIZE,
      turn: Math.PI / 4,
      pitch: 0,
    });
    // A Blast point above the floor, e.g. where a Wall stops a launched Explosive, has the mark at its height.
    expect(explosiveMark({ x: 5, y: 1.2, z: 2.5 }).y).toBe(1.2);
    // VIS, Colours: Warning for the mark, and Accent for the tint of a Burning Tile.
    expect(MAP_PALETTE.combat.warning).toBe('#e3c14b');
    expect(MAP_PALETTE.combat.burning).toBe('#ff7a1a');
  });

  it('tints each Burning Tile while it burns', () => {
    const sent = ordered(fight(), 'agents-1', bomb(TEST_INCENDIARY.id, at(8, 2)));
    const bursts = TEST_INCENDIARY.releaseTime + TEST_INCENDIARY.flightTime! * 6 + TEST_INCENDIARY.fuse;
    expect(viewOf(after(sent, bursts - TICK)).burning).toEqual([]);
    const burst = after(sent, bursts);
    const burning = viewOf(burst).burning;
    expect(burning).toEqual(burst.burning.map((entry) => entry.tile));
    // Every Tile whose centre lies at most 2.4 Tiles from that of the Tile of the Blast: 21 in the open.
    expect(burning).toHaveLength(21);
    expect(burning).toContainEqual(at(8, 2));
    expect(burning).toContainEqual(at(8, 0));
    expect(burning).not.toContainEqual(at(8, 5));
    expect(viewOf(after(burst, TEST_INCENDIARY.burnTime! - TICK)).burning).toHaveLength(21);
    expect(viewOf(after(burst, TEST_INCENDIARY.burnTime!)).burning).toEqual([]);
  });
});
