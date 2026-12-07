/**
 * Tests of CSIM2 with Explosives, on the modules that decide them without a browser: the Explosives of the Setup, the
 * lines of a Release, a Blast, a burn, and a Bomb with their colours, and what the Map view draws of a Piece whose
 * Voxel columns are broken, of an Explosive from its Release on, of a Burning Tile and the scorch it leaves, of a
 * Combatant that a Blast or a burn harms, and of a figure over its Release.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  EXPLOSIVES_CARRIED_MAX,
  TICK,
  TILE_VOXELS,
  TIME_UNIT,
  edgeOf,
  layoutOf,
  type BrokenPiece,
  type Explosive,
  type TacticalCombatState,
  type TacticalLogEntry,
  type TacticalOrderRequest,
  type TilePosition,
} from '../../src/engine/index.ts';
import { harmFlash, type ScorchedTile } from '../../src/web/combat-v2/blast-effects.ts';
import {
  NO_READINGS,
  OPENING_EXPLOSIVES,
  OPENING_SEED,
  RELEASE_SETTLE,
  blastEffectsOf,
  blastHarmsAt,
  brokenColumnCount,
  combatViewAt,
  doingLine,
  explosiveCount,
  explosiveCountOfText,
  explosiveText,
  flamesOf,
  keptExplosives,
  logLine,
  logLines,
  openingTeams,
  orderLine,
  scorchedTiles,
  shownMapOf,
  tacticalSetupOf,
  withExplosiveCount,
} from '../../src/web/combat-v2/combat-model.ts';
import {
  SOOT,
  STUB_HEIGHT,
  VOXEL,
  heightOfVoxels,
  indoorTiles,
  mapBoxes,
  mapShown,
  pieceCatalogOfTools,
  sootBoxes,
  type Box,
  type SootBox,
} from '../../src/web/combat-v2/map-model.ts';
import { MAP_PALETTE } from '../../src/web/combat-v2/palette.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  HALF_WALL_TOP,
  PIECES,
  SANDBAGS_TOP,
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_MATERIALS,
  TEST_ROCKET,
  WALL_TOP,
  after,
  at,
  begunByHand,
  combatant,
  field,
  open,
  ordered,
  scene,
  withObject,
  withPiece,
} from '../helpers/tactical-combat.ts';

/** The colours of two Fixture PieceMaterials: that of the Fixture Edge pieces, and that of the Fixture Sandbags. */
const STONE = TEST_MATERIALS.find((material) => material.id === 'test_stone')!.color;
const SACK = TEST_MATERIALS.find((material) => material.id === 'test_sack')!.color;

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
    const teams = openingTeams(content, layoutOf(map, pieceCatalogOfTools(tools)));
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
  const line = (entry: TacticalLogEntry): string => logLine(state, PIECES, entry);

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
    const lines = logLines({ ...state, log, time: 600 }, PIECES);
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
    const lines = logLines(end, PIECES);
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
  const T = TILE_VOXELS;
  /** A Combat map 6 by 4 with a Wall on the north Edge of (3, 2), a Half-wall on the west Edge of (2, 3), and Sandbags on (5, 1). */
  const map = withObject(
    withPiece(withPiece(open(6, 4), at(2, 1), 'north', 'wall'), at(1, 2), 'west', 'half_wall'),
    at(4, 0),
  );
  const wall = edgeOf(at(2, 1), 'north');
  const halfWall = edgeOf(at(1, 2), 'west');
  const sandbags = at(4, 0);
  const boxesOf = (broken: readonly BrokenPiece[]): Box[] =>
    mapBoxes(mapShown(map, PIECES, [], broken), { cutWalls: false, view: VIEW });
  /** Where a box lies, in Voxels: from west to east, from north to south, and from the ground up. */
  const reachOf = (box: Pick<Box, 'x' | 'y' | 'z' | 'sizeX' | 'sizeY' | 'sizeZ'>): number[] =>
    [
      box.x - box.sizeX / 2,
      box.x + box.sizeX / 2,
      box.z - box.sizeZ / 2,
      box.z + box.sizeZ / 2,
      box.y - box.sizeY / 2,
      box.y + box.sizeY / 2,
    ].map((metres) => Math.round((metres / VOXEL) * 1e6) / 1e6);
  /** The boxes of the Wall, which lie on its line, of the Half-wall, and of the Sandbags. */
  const ofWall = (boxes: readonly Box[]): number[][] =>
    boxes.map(reachOf).filter(([, , north, south]) => north === T - 1 && south === T + 1);
  const ofHalfWall = (boxes: readonly Box[]): number[][] =>
    boxes.map(reachOf).filter(([west, east]) => west === T - 1 && east === T + 1);
  const ofSandbags = (boxes: readonly Box[]): Box[] => boxes.filter((box) => box.colour === SACK);
  /** How many Voxels some boxes hold. */
  const voxelsIn = (boxes: readonly Box[]): number =>
    Math.round(boxes.reduce((sum, box) => sum + box.sizeX * box.sizeY * box.sizeZ, 0) / VOXEL ** 3);
  /**
   * The numbers of the Voxel columns of a kind of Edge piece at some places along its Edge, in both of its rows: the
   * place 0 is the first Voxel of its Edge, and -1 the one before it.
   */
  const across = (...along: number[]): number[] => along.flatMap((l) => [l + 1, T + 2 + l + 1]);
  /** The numbers of the Voxel columns of the Fixture Sandbags at some places of their Tile, each west to east and north to south. */
  const onTile = (...places: (readonly [number, number])[]): number[] => places.map(([l, w]) => w * T + l);

  it('a Voxel column of an Edge piece has its number in the frame of its kind: 17 along its Edge and 2 across it', () => {
    const form = PIECES.form('wall');
    expect(form.columns).toHaveLength((T + 2) * 2);
    expect(across(-1, 0, T)).toEqual([0, T + 2, 1, T + 3, T + 1, 2 * T + 3]);
    expect(form.columns).toEqual(expect.arrayContaining(across(-1, 0, 7, T)));
    expect(PIECES.form('sandbags').columns).toEqual(expect.arrayContaining(onTile([0, 0], [T - 1, T - 1])));
    expect(onTile([T - 1, T - 1])).toEqual([T * T - 1]);
  });

  it('draws a Piece whole while none of its Voxel columns is broken', () => {
    expect(boxesOf([])).toEqual(mapBoxes(mapShown(map, PIECES), { cutWalls: false, view: VIEW }));
    expect(ofWall(boxesOf([]))).toEqual([[2 * T - 1, 3 * T + 1, T - 1, T + 1, 0, WALL_TOP]]);
    expect(ofHalfWall(boxesOf([]))).toEqual([[T - 1, T + 1, 2 * T - 1, 3 * T + 1, 0, HALF_WALL_TOP]]);
    expect(ofSandbags(boxesOf([])).map(reachOf)).toEqual([[4 * T, 5 * T, 0, T, 0, SANDBAGS_TOP]]);
  });

  it('draws an Edge piece only where its Voxel columns stand, so that a gap is seen to be a gap', () => {
    // Three Voxel columns of the Wall are broken in both of its rows: the Wall is drawn on either side of them.
    const gap = boxesOf([{ edge: wall, columns: across(5, 6, 7) }]);
    expect(ofWall(gap)).toEqual([
      [2 * T - 1, 2 * T + 5, T - 1, T + 1, 0, WALL_TOP],
      [2 * T + 8, 3 * T + 1, T - 1, T + 1, 0, WALL_TOP],
    ]);
    // No other Piece is drawn otherwise.
    expect(ofHalfWall(gap)).toEqual(ofHalfWall(boxesOf([])));
    expect(ofSandbags(gap)).toEqual(ofSandbags(boxesOf([])));
    // Broken in its north row alone, the Wall stands there in its south row: half as thick.
    const half = boxesOf([{ edge: wall, columns: across(5, 6, 7).filter((column) => column < T + 2) }]);
    expect(ofWall(half)).toHaveLength(0);
    const thin = half.map(reachOf).filter(([west, east]) => west === 2 * T - 1 && east === 3 * T + 1);
    expect(thin).toEqual([[2 * T - 1, 3 * T + 1, T, T + 1, 0, WALL_TOP]]);
    expect(voxelsIn(half.filter((box) => box.colour === STONE && box.z < 1.5))).toBe(
      (2 * (T + 2) - 3) * WALL_TOP,
    );
  });

  it('an Edge piece ends where the Voxel columns at its end are broken', () => {
    // The Voxel columns of the Wall from before its west end to the third of its Edge, and the last two of the
    // Half-wall, at and past its south end.
    const ends = boxesOf([
      { edge: wall, columns: across(-1, 0, 1, 2) },
      { edge: halfWall, columns: across(T - 1, T) },
    ]);
    expect(ofWall(ends)).toEqual([[2 * T + 3, 3 * T + 1, T - 1, T + 1, 0, WALL_TOP]]);
    // The Half-wall runs from north to south: it is drawn from before its north end to its last Voxel column but one.
    expect(ofHalfWall(ends)).toEqual([[T - 1, T + 1, 2 * T - 1, 3 * T - 1, 0, HALF_WALL_TOP]]);
  });

  it('draws a Tile object only where its Voxel columns stand', () => {
    // Three Voxel columns at the west side of the Sandbags are broken: those of the seventh, eighth, and ninth row.
    const broken = onTile([0, 6], [0, 7], [0, 8]);
    const boxes = ofSandbags(boxesOf([{ tile: sandbags, columns: broken }]));
    // Together they hold what the Sandbags hold whole, less the three Voxel columns.
    expect(voxelsIn(boxes)).toBe((T * T - 3) * SANDBAGS_TOP);
    const covers = (x: number, z: number): boolean =>
      boxes
        .map(reachOf)
        .some(([west, east, north, south]) => x >= west! && x < east! && z >= north! && z < south!);
    for (const row of [6, 7, 8]) {
      expect(covers(4 * T, row)).toBe(false);
      expect(covers(4 * T + 1, row)).toBe(true);
    }
    expect(covers(4 * T, 5)).toBe(true);
    expect(covers(4 * T, 9)).toBe(true);
    // A few boxes, whatever number of Voxel columns stand: the rows north of the gap, those beside it, and those south.
    expect(boxes).toHaveLength(3);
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
      indoorTiles(shownMapOf(state, PIECES)).filter((indoors) => indoors).length;
    const wallsOf = (state: TacticalCombatState): number =>
      mapBoxes(shownMapOf(state, PIECES), { cutWalls: false, view: VIEW }).length;
    expect(brokenColumnCount(standing)).toBe(0);
    expect([indoorsOf(standing), wallsOf(standing)]).toEqual([1, 4]);
    // A Wall with a gap stands, so the room is indoors, and the Wall is drawn in two parts.
    const gapped: TacticalCombatState = { ...standing, broken: [{ edge: east, columns: across(6, 7) }] };
    expect(brokenColumnCount(gapped)).toBe(4);
    expect([indoorsOf(gapped), wallsOf(gapped)]).toEqual([1, 5]);
    // A Wall of which no Voxel column stands is on the Combat map no more: the room is open to the rim.
    const all = PIECES.form('wall').columns;
    const fallen: TacticalCombatState = { ...standing, broken: [{ edge: east, columns: all }] };
    expect(brokenColumnCount(fallen)).toBe(all.length);
    expect(indoorsOf(fallen)).toBe(0);
    // The three Walls that stand, two of which now have the Voxels of the corners they shared with the fourth.
    const left = mapBoxes(shownMapOf(fallen, PIECES), { cutWalls: false, view: VIEW });
    expect(
      left.some((box) => Math.abs(box.x - 6) < box.sizeX / 2 && Math.abs(box.z - 4.5) < box.sizeZ / 2),
    ).toBe(false);
    expect(voxelsIn(left)).toBe((3 * 2 * (T + 2) - 2 * 4) * WALL_TOP);
  });

  const sootOf = (broken: readonly BrokenPiece[]): SootBox[] =>
    sootBoxes(mapShown(map, PIECES, [], broken), { cutWalls: false, view: VIEW });

  it('a Piece of which every Voxel column stands, or none, has no soot', () => {
    expect(sootOf([])).toEqual([]);
    expect(sootBoxes(mapShown(map, PIECES), { cutWalls: false, view: VIEW })).toEqual([]);
    expect(sootOf([{ edge: wall, columns: PIECES.form('wall').columns }])).toEqual([]);
    expect(sootOf([{ tile: sandbags, columns: PIECES.form('sandbags').columns }])).toEqual([]);
    // Where no Piece stands, nothing is darkened.
    expect(sootOf([{ edge: edgeOf(at(0, 0), 'north'), columns: across(3) }])).toEqual([]);
  });

  it('an Edge piece ends in a ragged edge darkened by soot on each side of a gap, and the gap stays a gap', () => {
    // Three Voxel columns of the Wall are broken in both of its rows: what stands ends 5 Voxels along its Edge and
    // starts again 8 Voxels along it.
    const soot = sootOf([{ edge: wall, columns: across(5, 6, 7) }]);
    const high = heightOfVoxels(WALL_TOP);
    const teeth = Math.round(high / SOOT.tooth);
    // Each of the two rows of the Wall has an end on each side of the gap.
    expect(soot).toHaveLength(4 * teeth);
    const west = soot.filter((box) => box.x < 2.4);
    const east = soot.filter((box) => box.x > 2.4);
    expect([west.length, east.length]).toEqual([2 * teeth, 2 * teeth]);
    const ends = { west: (2 * T + 5) * VOXEL, east: (2 * T + 8) * VOXEL };
    // The teeth of both sides never close the gap.
    expect(SOOT.reach).toBeLessThan(VOXEL / 2);
    for (const box of west) {
      // Each tooth reaches into the gap by less than half a Voxel column, and lies over the end of what stands.
      const reach = box.x + box.sizeX / 2 - ends.west;
      const over = ends.west - (box.x - box.sizeX / 2);
      expect(reach).toBeGreaterThan(0);
      expect(reach).toBeLessThanOrEqual(SOOT.reach + 1e-9);
      expect(over).toBeGreaterThan(0);
      expect(over).toBeLessThanOrEqual(SOOT.over + 1e-9);
    }
    for (const box of east) {
      const reach = ends.east - (box.x - box.sizeX / 2);
      expect(reach).toBeGreaterThan(0);
      expect(reach).toBeLessThanOrEqual(SOOT.reach + 1e-9);
      expect(box.x + box.sizeX / 2 - ends.east).toBeGreaterThan(0);
    }
    // The teeth of an end of a row stand one above the other, from the floor to the top of the Wall.
    for (const side of [west, east]) {
      for (const row of [T - 1, T]) {
        const stacked = side
          .filter((box) => Math.abs(box.z - (row + 0.5) * VOXEL) < 1e-9)
          .toSorted((a, b) => a.y - b.y);
        expect(stacked).toHaveLength(teeth);
        expect(stacked[0]!.y - stacked[0]!.sizeY / 2).toBeCloseTo(0, 9);
        expect(stacked.at(-1)!.y + stacked.at(-1)!.sizeY / 2).toBeCloseTo(high, 9);
        stacked.slice(1).forEach((box, index) => {
          expect(box.y - box.sizeY / 2).toBeCloseTo(stacked[index]!.y + stacked[index]!.sizeY / 2, 9);
        });
        // Ragged: the teeth do not all reach as far.
        expect(new Set(stacked.map((box) => box.sizeX.toFixed(4))).size).toBeGreaterThan(3);
        // The soot stands out from the Wall, so that it is drawn over it.
        for (const box of stacked) {
          expect(box.sizeZ).toBeCloseTo(VOXEL + SOOT.proud, 9);
        }
      }
    }
    // Voxel columns broken at an end of the Wall leave one ragged edge, and the same gap is always drawn the same.
    expect(sootOf([{ edge: wall, columns: across(-1, 0, 1, 2) }])).toHaveLength(2 * teeth);
    expect(sootOf([{ edge: wall, columns: across(5, 6, 7) }])).toEqual(soot);
  });

  it('a Tile object is dark on each side of a standing Voxel column that faces a broken one', () => {
    // Three Voxel columns at the west side of the Sandbags are broken: those of the seventh, eighth, and ninth row.
    const soot = sootOf([{ tile: sandbags, columns: onTile([0, 6], [0, 7], [0, 8]) }]);
    // Five sides face them: of the Voxel column east of each, of the one north of them, and of the one south of them.
    const teeth = Math.max(1, Math.round(heightOfVoxels(SANDBAGS_TOP) / SOOT.tooth));
    expect(soot).toHaveLength(5 * teeth);
    // Each side is dark from the floor to the top of the Sandbags.
    expect(soot.reduce((sum, box) => sum + box.sizeY, 0)).toBeCloseTo(5 * heightOfVoxels(SANDBAGS_TOP), 9);
    for (const box of soot) {
      expect(box.y - box.sizeY / 2).toBeGreaterThanOrEqual(-1e-9);
      expect(box.y + box.sizeY / 2).toBeLessThanOrEqual(heightOfVoxels(SANDBAGS_TOP) + 1e-9);
    }
    // All of it lies at the gap: within 2 Voxel columns of the west side of the Tile of the Sandbags, beside the three
    // rows or in the row before them or after them.
    for (const box of soot) {
      const [west, east, north, south] = reachOf(box);
      expect(west).toBeGreaterThan(4 * T - 1);
      expect(east).toBeLessThan(4 * T + 3);
      expect(north).toBeGreaterThan(4);
      expect(south).toBeLessThan(11);
    }
  });

  it('the soot on an Edge piece that is cut down is no higher than its stub', () => {
    // A room of one Tile whose south Wall has a gap, seen from the south-east with walls cut down.
    let room = open(5, 5);
    for (const side of ['north', 'east', 'south', 'west'] as const) {
      room = withPiece(room, at(2, 2), side, 'wall');
    }
    const broken: BrokenPiece[] = [{ edge: edgeOf(at(2, 2), 'south'), columns: across(5, 6, 7) }];
    const shown = mapShown(room, PIECES, [], broken);
    const cut = sootBoxes(shown, { cutWalls: true, view: VIEW });
    expect(cut.length).toBeGreaterThan(0);
    for (const box of cut) {
      expect(box.y + box.sizeY / 2).toBeLessThanOrEqual(STUB_HEIGHT + 1e-9);
    }
    const standing = sootBoxes(shown, { cutWalls: false, view: VIEW });
    expect(Math.max(...standing.map((box) => box.y + box.sizeY / 2))).toBeCloseTo(
      heightOfVoxels(WALL_TOP),
      9,
    );
  });
});

describe('CSIM2: Blasts on the Map view', () => {
  const viewOf = (state: TacticalCombatState, scorched?: readonly ScorchedTile[]) =>
    combatViewAt({
      state,
      pieces: PIECES,
      time: state.time,
      selected: null,
      shotOf: () => null,
      readings: NO_READINGS,
      ...(scorched === undefined ? {} : { scorched }),
    });
  /** The entry of the Tactical log that holds the Blast of a state. */
  const blastOf = (state: TacticalCombatState): BlastEntry => {
    const entry = state.log.find((item): item is BlastEntry => item.kind === 'blast');
    if (entry === undefined) {
      throw new Error('The Tactical log holds no Blast.');
    }
    return entry;
  };

  it('draws each Explosive from the moment its Release takes effect: under way until it bursts, then its Blast', () => {
    // Agent 1 throws at the Tile in column 9 of row 3, 6 Tiles east of it.
    const sent = ordered(fight(), 'agents-1', bomb(TEST_FRAG.id, at(8, 2)));
    expect(viewOf(after(sent, TEST_FRAG.releaseTime - TICK)).blasts).toEqual([]);
    const released = after(sent, TEST_FRAG.releaseTime);
    const lands = TEST_FRAG.releaseTime + TEST_FRAG.flightTime! * 6;
    const bursts = lands + TEST_FRAG.fuse;
    const [underWay, ...others] = viewOf(released).blasts;
    expect(others).toEqual([]);
    expect(underWay).toMatchObject({
      look: 'frag',
      delivery: 'thrown',
      releasedAt: TEST_FRAG.releaseTime / TIME_UNIT,
      landsAt: lands / TIME_UNIT,
      burstsAt: bursts / TIME_UNIT,
      burst: false,
      // The Blast point of a thrown Explosive is the middle of its Tile, on the ground.
      point: { x: 8.5, y: 0, z: 2.5 },
      // Size: its `breach_radius` and its `blast_radius`, in metres.
      breachRadius: 1.15,
      blastRadius: 3.5,
      chunks: [],
      scorch: [],
      fell: false,
      burns: null,
    });
    // It leaves the Combatant that sent it: from over the Tile of Agent 1, above the floor.
    expect(underWay!.from.x).toBeGreaterThan(2);
    expect(underWay!.from.x).toBeLessThan(3.5);
    expect(underWay!.from.z).toBeGreaterThan(2);
    expect(underWay!.from.z).toBeLessThan(3);
    expect(underWay!.from.y).toBeGreaterThan(0.5);
    // It is under way until the Tactical log holds its Blast, and it is the same Explosive then.
    expect(viewOf(after(sent, bursts - TICK)).blasts).toEqual([underWay]);
    const [burst, ...more] = viewOf(after(sent, bursts)).blasts;
    expect(more).toEqual([]);
    expect(burst).toMatchObject({ ...underWay, burst: true, scorch: burst!.scorch });
    // Scorch: the floor around its Blast point is scorched, about as wide as it breaks.
    expect(burst!.scorch.length).toBeGreaterThan(0);
    expect(burst!.scorch[0]).toMatchObject({ x: 8.5, z: 2.5 });
    expect(burst!.scorch[0]!.radius).toBeGreaterThanOrEqual(1.15);
    // It stays as it is while the Tactical combat goes on, so that its rubble and its scorch stay.
    expect(viewOf(after(sent, bursts + 600)).blasts).toEqual([burst]);
  });

  it('an Explosive that stands as it stood is not made again, so that its chunks are cut once', () => {
    const sent = ordered(fight(), 'agents-1', bomb(TEST_FRAG.id, at(8, 2)));
    const bursts = TEST_FRAG.releaseTime + TEST_FRAG.flightTime! * 6 + TEST_FRAG.fuse;
    const underWay = blastEffectsOf(after(sent, TEST_FRAG.releaseTime), PIECES);
    const later = blastEffectsOf(after(sent, bursts - TICK), PIECES, underWay);
    expect(later[0]).toBe(underWay[0]);
    const burst = blastEffectsOf(after(sent, bursts), PIECES, later);
    expect(burst[0]).not.toBe(underWay[0]);
    expect(blastEffectsOf(after(sent, bursts + 200), PIECES, burst)[0]).toBe(burst[0]);
    // The replay shows an earlier state of the same Tactical log: what was kept of a later one serves it.
    expect(blastEffectsOf(after(sent, bursts - TICK), PIECES, burst)).toEqual(later);
  });

  it('Breaking: the Voxel columns a Blast broke fly as chunks in the colour of their Piece, and it tells whether a Piece fell', () => {
    // A Wall and a Half-wall on the Edges of the Tile the Explosive is thrown at, and Sandbags beside it.
    const map = withObject(
      withPiece(withPiece(field(), at(8, 2), 'north', 'wall'), at(8, 2), 'south', 'half_wall'),
      at(9, 2),
    );
    const sent = ordered(fight(map), 'agents-1', bomb(TEST_FRAG.id, at(8, 2)));
    const burst = after(sent, TEST_FRAG.releaseTime + TEST_FRAG.flightTime! * 6 + TEST_FRAG.fuse);
    const entry = blastOf(burst);
    expect(entry.pieces.length).toBeGreaterThan(0);
    const [effect] = viewOf(burst).blasts;
    // A chunk in the `color` of the PieceMaterial of each Piece of which the Blast broke Voxel columns, and no other.
    const coloursOf = (kind: string): string[] =>
      PIECES.form(kind).voxels.materials.map((material) => PIECES.material(material)!.color);
    expect(new Set(entry.pieces.map((broken) => broken.piece))).toEqual(
      new Set(['wall', 'half_wall', 'sandbags']),
    );
    expect(new Set(effect!.chunks.map((chunk) => chunk.colour))).toEqual(
      new Set(entry.pieces.flatMap((broken) => coloursOf(broken.piece))),
    );
    expect(new Set(effect!.chunks.map((chunk) => chunk.colour))).toEqual(new Set([STONE, SACK]));
    expect(effect!.fell).toBe(entry.pieces.some((broken) => broken.fell));
    // Each chunk stands where a Voxel column stood: on the Tile of the Blast or on one beside it.
    expect(effect!.chunks.length).toBeGreaterThanOrEqual(entry.pieces.length);
    for (const chunk of effect!.chunks) {
      expect(Math.hypot(chunk.from.x - 8.5, chunk.from.z - 2.5)).toBeLessThan(2.5);
    }
    // A Blast that breaks nothing throws no chunk.
    const open = ordered(fight(), 'agents-1', bomb(TEST_FRAG.id, at(8, 2)));
    const [none] = viewOf(
      after(open, TEST_FRAG.releaseTime + TEST_FRAG.flightTime! * 6 + TEST_FRAG.fuse),
    ).blasts;
    expect(none).toMatchObject({ burst: true, chunks: [], fell: false });
  });

  it('Flames: flames stand over each Burning Tile while it burns', () => {
    const sent = ordered(fight(), 'agents-1', bomb(TEST_INCENDIARY.id, at(8, 2)));
    const bursts = TEST_INCENDIARY.releaseTime + TEST_INCENDIARY.flightTime! * 6 + TEST_INCENDIARY.fuse;
    expect(viewOf(after(sent, bursts - TICK)).flames).toEqual([]);
    const burst = after(sent, bursts);
    const flames = viewOf(burst).flames;
    expect(flames).toEqual(flamesOf(burst));
    expect(flames.map((flame) => flame.tile)).toEqual(burst.burning.map((entry) => entry.tile));
    // Every Tile whose centre lies at most 2.4 Tiles from that of the Tile of the Blast: 21 in the open.
    expect(flames).toHaveLength(21);
    const tiles = flames.map((flame) => flame.tile);
    expect(tiles).toContainEqual(at(8, 2));
    expect(tiles).toContainEqual(at(8, 0));
    expect(tiles).not.toContainEqual(at(8, 5));
    // Each burns from the Blast on for the `burn_time` of the Explosive, in Time Units.
    for (const flame of flames) {
      expect(flame.since).toBe(bursts / TIME_UNIT);
      expect(flame.until).toBe((bursts + TEST_INCENDIARY.burnTime!) / TIME_UNIT);
    }
    expect(viewOf(after(burst, TEST_INCENDIARY.burnTime! - TICK)).flames).toHaveLength(21);
    expect(viewOf(after(burst, TEST_INCENDIARY.burnTime!)).flames).toEqual([]);
    // SOUNDS, Flames: the Explosive tells for how long the Tiles it left burning burn.
    expect(viewOf(burst).blasts[0]).toMatchObject({
      look: 'incendiary',
      burns: TEST_INCENDIARY.burnTime! / TIME_UNIT,
    });
    // VIS, Colours: Accent for a Burning Tile, in the legend and in the Blast preview.
    expect(MAP_PALETTE.combat.burning).toBe('#ff7a1a');
  });

  it('Flames: the floor of a Tile that has burned stays scorched', () => {
    const sent = ordered(fight(), 'agents-1', bomb(TEST_INCENDIARY.id, at(8, 2)));
    const bursts = TEST_INCENDIARY.releaseTime + TEST_INCENDIARY.flightTime! * 6 + TEST_INCENDIARY.fuse;
    const before = after(sent, bursts - TICK);
    const burst = after(sent, bursts);
    const ended = after(burst, TEST_INCENDIARY.burnTime!);
    // Nothing is scorched while nothing has burned, and what is kept is kept as it is.
    expect(scorchedTiles(null, before)).toEqual([]);
    const none: readonly ScorchedTile[] = [];
    expect(scorchedTiles(none, before)).toBe(none);
    // Each Burning Tile is scorched from the moment it started to burn.
    const scorched = scorchedTiles(null, burst);
    expect(scorched).toEqual(burst.burning.map(({ tile }) => ({ tile, since: bursts / TIME_UNIT })));
    expect(scorched).toHaveLength(21);
    // A state that adds nothing gives what was kept, and the Tiles stay scorched once none of them burns.
    expect(scorchedTiles(scorched, after(burst, 300))).toBe(scorched);
    expect(ended.burning).toEqual([]);
    expect(scorchedTiles(scorched, ended)).toBe(scorched);
    expect(viewOf(ended, scorched).scorched).toBe(scorched);
    // A Tile that burns again keeps the time from which it was scorched first.
    const again: TacticalCombatState = {
      ...ended,
      burning: [
        { tile: at(8, 2), since: ended.time, until: ended.time + 100 },
        { tile: at(3, 6), since: ended.time, until: ended.time + 100 },
      ],
    };
    const more = scorchedTiles(scorched, again);
    expect(more).toHaveLength(22);
    expect(more.find(({ tile }) => tile.x === 8 && tile.y === 2)!.since).toBe(bursts / TIME_UNIT);
    expect(more.find(({ tile }) => tile.x === 3 && tile.y === 6)!.since).toBe(ended.time / TIME_UNIT);
    // Without what was kept, the floor is scorched under the Tiles that burn.
    expect(viewOf(burst).scorched).toEqual(viewOf(burst).flames);
  });

  it('Harm: the figure of a Combatant that a Blast or a burn harms flashes, as a hit makes it flash', () => {
    // Agent 1 throws the Explosive that leaves flames at the Tile of Soldier 2, which the Blast and then a burn harm.
    const sent = ordered(fight(), 'agents-1', bomb(TEST_INCENDIARY.id, at(8, 3)));
    const bursts = TEST_INCENDIARY.releaseTime + TEST_INCENDIARY.flightTime! * 6 + TEST_INCENDIARY.fuse;
    expect(viewOf(after(sent, bursts - TICK)).harms).toEqual([]);
    const burst = after(sent, bursts);
    const entry = blastOf(burst);
    expect(entry.harmed.map((harmed) => harmed.combatant)).toEqual(['enemies-2']);
    const view = viewOf(burst);
    const health = combatant(burst, 'enemies-2').healthHundredths + entry.harmed[0]!.healthRemovedHundredths;
    expect(view.harms).toEqual([
      {
        combatant: 'enemies-2',
        at: bursts / TIME_UNIT,
        harm: { took: 'health', share: entry.harmed[0]!.healthRemovedHundredths / health },
      },
    ]);
    // It flashes in Health flash at once, and no other figure does.
    const flash = harmFlash(view.harms, view.time, 'enemies-2');
    expect(flash!.took).toBe('health');
    expect(flash!.strength).toBeGreaterThan(0.3);
    expect(harmFlash(view.harms, view.time, 'agents-1')).toBeNull();
    // A burn harms it later, and it flashes again by what the burn took.
    const burnt = after(burst, 200);
    const burn = burnt.log.findLast((item) => item.kind === 'burn');
    expect(burn).toBeDefined();
    const later = blastHarmsAt(burnt, burn!.time);
    expect(later.at(-1)).toMatchObject({ combatant: 'enemies-2', at: burn!.time / TIME_UNIT });
    expect(harmFlash(later, burn!.time / TIME_UNIT, 'enemies-2')).not.toBeNull();
    // What took nothing makes no figure flash.
    const nothing = harm('enemies-2', { armorRemoved: 0, healthRemovedHundredths: 0 });
    expect(blastHarmsAt({ ...burst, log: [blast(bursts, { harmed: [nothing] })] }, bursts)).toEqual([]);
  });

  it('Release: over its Release a figure throws, launches, or sets the Explosive down, and then comes back', () => {
    const poseOf = (state: TacticalCombatState) =>
      viewOf(state).figures.find((figure) => figure.id === 'agents-1')!;
    const started = fight();
    expect(poseOf(started).release ?? null).toBeNull();
    for (const [explosive, tile] of [
      [TEST_FRAG, at(8, 2)],
      [TEST_ROCKET, at(8, 2)],
      [TEST_CHARGE, at(2, 2)],
    ] as const) {
      // The Release starts as the Bomb is given: Agent 1 has the Facing of its target, or sets at its own Tile.
      const sent = ordered(started, 'agents-1', bomb(explosive.id, tile));
      // Half of the Release has passed: the figure is half way through what it does.
      const half = after(sent, explosive.releaseTime / 2);
      expect(poseOf(half).release).toEqual({
        delivery: explosive.delivery,
        look: explosive.blast,
        share: 0.5,
        settled: 0,
      });
      // The Release took effect: it comes back to how it holds itself over 3 Time Units.
      const released = after(sent, explosive.releaseTime);
      expect(poseOf(released).release).toMatchObject({ delivery: explosive.delivery, share: 1, settled: 0 });
      expect(RELEASE_SETTLE).toBe(3);
      expect(poseOf(after(released, TIME_UNIT)).release).toMatchObject({ share: 1, settled: 1 / 3 });
      expect(poseOf(after(released, RELEASE_SETTLE * TIME_UNIT)).release ?? null).toBeNull();
      // A figure that sets an Explosive down goes down for it, and no other does.
      expect(poseOf(half).kneel > 0).toBe(explosive.delivery === 'set');
    }
  });
});
