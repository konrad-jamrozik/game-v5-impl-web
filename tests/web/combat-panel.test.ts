/**
 * Tests of CSIM2: the Combat button of Layout, and of the Combat panel its Setup, what its lines and buttons read in
 * the Tactical rounds and at its end, and what the Map view draws of Combatants on the Map view and of the Tactical
 * rounds, on the module that decides them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  FACINGS,
  SHOOTING_ACCURACY_MAX,
  SIDE_NAMES,
  TACTICAL_HEALTH_MAX,
  TACTICAL_SPEED_MAX,
  facingStep,
  rotatedFacing,
  type CombatMap,
  type TacticalAction,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalLogEntry,
  type TacticalOptions,
  type TacticalOutlook,
  type TacticalShotOption,
  type TacticalShotRecord,
  type TacticalWeapon,
  type TilePosition,
} from '../../src/engine/index.ts';
import {
  COMBAT_KEY,
  CONE_ARC_STEPS,
  CONE_HALF_ANGLE,
  CONE_LENGTH,
  COVER_BAR_HEIGHTS,
  END_PHASE_KEY,
  FIGURE,
  INVALID_MAP_LINE,
  OPENING_COMBATANTS,
  OPENING_NUMBERS,
  OPENING_SEED,
  REACH_LEVELS,
  REPLAY_STEPS,
  SETUP_FIELDS,
  SHOT_KEYS,
  armorLine,
  combatButtonLabel,
  combatOverlay,
  combatantOn,
  combatantsBySide,
  conditionLine,
  coneWedge,
  coverBars,
  facingLine,
  facingToThe,
  facingTurn,
  figureParts,
  healthLine,
  lastShot,
  logLine,
  logLines,
  moveLine,
  moveTo,
  openingSetup,
  outcomeLine,
  outlookLines,
  pathSegments,
  phaseLine,
  pickedTarget,
  primaryClick,
  reachTints,
  replayMoved,
  replayPositionLine,
  rotateLabel,
  rowAdded,
  rowChanged,
  rowName,
  rowRemoved,
  secondaryClick,
  setupOf,
  shotLabel,
  shotRows,
  sideShotsLine,
  sightingLine,
  thousandthsText,
  tileUnder,
  timeUnitsLine,
} from '../../src/web/combat-v2/combat-model.ts';
import { EDIT_MAP_KEY, LEGEND_KEY, WALLS_KEY } from '../../src/web/combat-simulator-v2.ts';
import { ok, startEngine } from '../helpers/engine.ts';

const at = (x: number, y: number): TilePosition => ({ x, y });

/** Fixture Tactical weapons, as the select of a row lists them. */
const RIFLE: TacticalWeapon = {
  id: 'test_rifle',
  name: 'Test rifle',
  damage: 10,
  leastDamage: 8,
  greatestDamage: 12,
  standardShot: { costShare: 25, accuracy: 75, range: 20 },
  aimedShot: { costShare: 60, accuracy: 125, range: 20 },
};
const WEAPONS: readonly TacticalWeapon[] = [RIFLE, { ...RIFLE, id: 'test_carbine', name: 'Test carbine' }];

/** A row with the values the setup opens with. */
const openingRow = (name: string, weapon = RIFLE.id) => ({
  name,
  maxHealth: '30',
  armor: '0',
  speed: '60',
  accuracy: '60',
  weapon,
});

/** A Combatant of the Agents' side with the values a test names, on a Tile, with a Facing. */
const combatantWith = (values: Partial<TacticalCombatant>): TacticalCombatant => ({
  id: 'agents-1',
  side: 'agents',
  name: 'Agent 1',
  speed: 60,
  maxTimeUnits: 5500,
  timeUnits: 5500,
  tile: at(3, 4),
  facing: 'north',
  maxHealth: 30,
  health: 30,
  armor: 0,
  currentArmor: 0,
  accuracy: 60,
  weapon: RIFLE,
  incapacitated: false,
  ...values,
});

/** A Tactical combat of the Game build on its first Combat map, as the Combat panel starts one, with its tools. */
async function tacticalCombat() {
  const { engine } = await startEngine();
  const tools = engine.session.combatSimulator;
  const map: CombatMap = ok(tools.getCombatMaps())[0]!;
  const weapons = ok(tools.getTacticalWeapons());
  const placing = ok(tools.startTacticalCombat(setupOf(map, openingSetup(weapons), OPENING_SEED)));
  return {
    tools,
    map,
    weapons,
    placing,
    fighting: ok(tools.applyTacticalAction(placing, { kind: 'begin' })),
  };
}

/** A state of the Tactical rounds with the Combatants, the Tactical log, and the end a test names. */
const stateWith = (
  fighting: TacticalCombatState,
  values: Partial<TacticalCombatState>,
): TacticalCombatState => ({ ...fighting, ...values });

const entryOf = (
  action: TacticalAction,
  values: Partial<Omit<TacticalLogEntry, 'action'>> = {},
): TacticalLogEntry => ({ action, round: 1, phase: 'agents', cost: 0, shot: null, ...values });

const shotRecord = (values: Partial<TacticalShotRecord>): TacticalShotRecord => ({
  hitChance: 266,
  hitRoll: 176,
  hit: true,
  damage: 13,
  armorRemoved: 4,
  healthRemoved: 9,
  left: 'ableToFight',
  ...values,
});

const shotOption = (values: Partial<TacticalShotOption>): TacticalShotOption => ({
  target: 'enemies-2',
  shotType: 'standard',
  cost: 1380,
  affordable: true,
  hitChance: 266,
  distance: 14,
  cover: 'half',
  unseenAttacker: true,
  leastDamage: 8,
  greatestDamage: 12,
  ...values,
});

describe('CSIM2: Layout, Combat', () => {
  it('reads what pressing it does, and its key is the key of no other button of the screen', () => {
    expect(combatButtonLabel(false)).toBe('Set up combat');
    expect(combatButtonLabel(true)).toBe('Close combat');
    expect(COMBAT_KEY).toBe('C');
    expect(SHOT_KEYS).toEqual({ standard: 'S', aimed: 'A' });
    expect(
      new Set([
        COMBAT_KEY,
        END_PHASE_KEY,
        WALLS_KEY,
        LEGEND_KEY,
        EDIT_MAP_KEY,
        'Q',
        'E',
        ...Object.values(SHOT_KEYS),
      ]).size,
    ).toBe(9);
  });
});

describe('CSIM2: Combat panel, Setup', () => {
  it('opens with 4 Combatants on each side, each with the opening values and the first Tactical weapon', () => {
    const rows = openingSetup(WEAPONS);
    expect(OPENING_COMBATANTS).toBe(4);
    expect(OPENING_NUMBERS).toEqual({ maxHealth: 30, armor: 0, speed: 60, accuracy: 60 });
    for (const side of ['agents', 'enemies'] as const) {
      expect(rows[side]).toHaveLength(4);
      expect(rows[side]).toEqual(rows[side].map((row) => openingRow(row.name)));
    }
    expect(rows.agents.map((row) => row.name)).toEqual(['Agent 1', 'Agent 2', 'Agent 3', 'Agent 4']);
    expect(rows.enemies[3]!.name).toBe('Enemy 4');
    // The Seed field opens holding "1".
    expect(OPENING_SEED).toBe('1');
  });

  it('heads each field of a number by its term, a short head with its term in full', () => {
    expect(SETUP_FIELDS.map((field) => [field.head, field.term])).toEqual([
      ['Max', 'Effective max health'],
      ['Armor', 'Effective armor'],
      ['Tactical speed', 'Tactical speed'],
      ['Shooting accuracy', 'Shooting accuracy'],
    ]);
    // Each field takes the values the rules permit.
    expect(SETUP_FIELDS.map((field) => [field.key, field.min, field.max])).toEqual([
      ['maxHealth', 1, TACTICAL_HEALTH_MAX],
      ['armor', 0, TACTICAL_HEALTH_MAX],
      ['speed', 0, TACTICAL_SPEED_MAX],
      ['accuracy', 0, SHOOTING_ACCURACY_MAX],
    ]);
  });

  it('Add appends a row named after its side and its place, with the values of the row above it', () => {
    expect(rowName('agents', 5)).toBe('Agent 5');
    const above = { maxHealth: '45', armor: '6', speed: '85', accuracy: '70', weapon: 'test_carbine' };
    const changed = rowChanged(openingSetup(WEAPONS), 'agents', 3, above);
    const added = rowAdded(changed, 'agents', WEAPONS);
    expect(added.agents).toHaveLength(5);
    expect(added.agents[4]).toEqual({ name: 'Agent 5', ...above });
    // The other side is left as it was.
    expect(added.enemies).toEqual(changed.enemies);
    expect(rowAdded(added, 'enemies', WEAPONS).enemies[4]).toEqual(openingRow('Enemy 5'));
  });

  it('Remove removes its row, and the only row of a side stays', () => {
    const rows = openingSetup(WEAPONS);
    const fewer = rowRemoved(rows, 'enemies', 1);
    expect(fewer.enemies.map((row) => row.name)).toEqual(['Enemy 1', 'Enemy 3', 'Enemy 4']);
    let one = rows;
    for (let count = 0; count < 6; count += 1) {
      one = rowRemoved(one, 'agents', 0);
    }
    expect(one.agents).toEqual([openingRow('Agent 4')]);
  });

  it('a field changes its row alone', () => {
    const rows = rowChanged(openingSetup(WEAPONS), 'agents', 1, { name: 'Sable' });
    expect(rows.agents[1]).toEqual(openingRow('Sable'));
    expect(rows.agents[0]!.name).toBe('Agent 1');
  });

  it('Place starts a Tactical combat of the rows on the Combat map shown, with the seed', async () => {
    const { tools, map, weapons, placing } = await tacticalCombat();
    const second = weapons[1]!;
    const rows = rowChanged(openingSetup(weapons), 'agents', 0, {
      name: '  Sable ',
      speed: ' 75 ',
      maxHealth: '42',
      armor: '5',
      accuracy: '80',
      weapon: second.id,
    });
    const setup = setupOf(map, rows, 'Red Dawn 7');
    expect(setup.map).toBe(map);
    expect(setup.seed).toBe('Red Dawn 7');
    expect(setup.agents[0]).toEqual({
      name: 'Sable',
      speed: 75,
      maxHealth: 42,
      armor: 5,
      accuracy: 80,
      weapon: second.id,
    });
    expect(setup.enemies).toHaveLength(4);
    expect(placing.stage).toBe('placement');
    expect(placing.seed).toBe(OPENING_SEED);
    expect(placing.combatants.map((combatant) => combatant.name)).toEqual([
      ...openingSetup(weapons).agents.map((row) => row.name),
      ...openingSetup(weapons).enemies.map((row) => row.name),
    ]);
    // Each Combatant of the setup the panel opens with has the first Tactical weapon.
    expect(placing.combatants.every((combatant) => combatant.weapon.id === weapons[0]!.id)).toBe(true);
    expect(ok(tools.startTacticalCombat(setup)).combatants[0]).toMatchObject({
      name: 'Sable',
      speed: 75,
      maxHealth: 42,
      health: 42,
      armor: 5,
      currentArmor: 5,
      accuracy: 80,
      weapon: second,
    });
  });

  it('a row the rules do not allow is rejected by the operation, with a message', async () => {
    const { tools, map, weapons } = await tacticalCombat();
    const rejected = (change: Partial<ReturnType<typeof openingRow>>, seed = OPENING_SEED) => {
      const result = tools.startTacticalCombat(
        setupOf(map, rowChanged(openingSetup(weapons), 'enemies', 2, change), seed),
      );
      return result.ok ? null : result.error.message;
    };
    // What is no whole number, a number past the greatest Tactical speed, and no name.
    for (const speed of ['', 'fast', '1.5', '-1', String(TACTICAL_SPEED_MAX + 1)]) {
      expect(rejected({ speed })).toContain(`Combatant 3 of the ${SIDE_NAMES.enemies}`);
    }
    expect(rejected({ name: '  ' })).toContain('needs a name');
    expect(rejected({ speed: String(TACTICAL_SPEED_MAX) })).toBeNull();
    // Each other number of a row, and the seed.
    expect(rejected({ maxHealth: '0' })).toContain('effective max health');
    expect(rejected({ armor: 'thick' })).toContain('effective armor');
    expect(rejected({ accuracy: String(SHOOTING_ACCURACY_MAX + 1) })).toContain('Shooting accuracy');
    expect(rejected({ weapon: 'no_such_weapon' })).toContain('Tactical weapon');
    expect(rejected({}, '')).toContain('seed');
    expect(rejected({}, 'Red Dawn 7')).toBeNull();
  });

  it('names why no Tactical combat is fought on a Combat map that is not valid', () => {
    expect(INVALID_MAP_LINE).toBe('This Combat map is not valid, so no Tactical combat is fought on it.');
  });
});

describe('CSIM2: Combat panel, Tactical rounds', () => {
  it('Phase line: the Tactical round and the side', async () => {
    const { tools, placing, fighting } = await tacticalCombat();
    expect(phaseLine(placing)).toBe('Placement');
    expect(phaseLine(fighting)).toBe("Tactical round 1 · Agents' side");
    const enemies = ok(tools.applyTacticalAction(fighting, { kind: 'endPhase' }));
    expect(phaseLine(enemies)).toBe("Tactical round 1 · Enemies' side");
    expect(phaseLine(ok(tools.applyTacticalAction(enemies, { kind: 'endPhase' })))).toBe(
      "Tactical round 2 · Agents' side",
    );
  });

  it('Combatants: every Combatant, the Agents first, with its Time Units over its Maximum Time Units', async () => {
    const { placing } = await tacticalCombat();
    const sides = combatantsBySide(placing);
    expect(sides.map((entry) => entry.side)).toEqual(['agents', 'enemies']);
    expect(sides.flatMap((entry) => entry.combatants)).toEqual(placing.combatants);
    // The example of the specification.
    expect(timeUnitsLine(combatantWith({ timeUnits: 4130, maxTimeUnits: 5500 }))).toBe('41.3 / 55.0 TU');
    expect(timeUnitsLine(combatantWith({ timeUnits: 0, maxTimeUnits: 4000 }))).toBe('0.0 / 40.0 TU');
  });

  it('Combatants: current health over effective max health, the current armor while any, and the fallen', () => {
    // The examples of the specification.
    expect(healthLine(combatantWith({ health: 24, maxHealth: 30 }))).toBe('24 / 30');
    expect(armorLine(combatantWith({ armor: 8, currentArmor: 5 }))).toBe('+5');
    expect(armorLine(combatantWith({ armor: 8, currentArmor: 0 }))).toBeNull();
    // A Combatant that is not Able to fight reads what it is in place of its Time Units.
    expect(conditionLine(combatantWith({}))).toBeNull();
    expect(conditionLine(combatantWith({ health: 0 }))).toBe('Dead');
    expect(conditionLine(combatantWith({ health: 2, incapacitated: true }))).toBe('Incapacitated');
  });

  it('Selected Combatant: its Facing, and the two buttons that read the cost of their Rotation', () => {
    expect(facingLine('northEast')).toBe('Facing north-east');
    expect(rotateLabel('left', 100)).toBe('Rotate left (1.0 TU)');
    expect(rotateLabel('right', 250)).toBe('Rotate right (2.5 TU)');
    // In Placement a Combatant is turned at no cost.
    expect(rotateLabel('left', null)).toBe('Rotate left');
    // Seen from above with north at the top: left of north is north-west, and right of it north-east.
    expect(facingToThe('left', 'north')).toBe('northWest');
    expect(facingToThe('right', 'north')).toBe('northEast');
    expect(facingToThe('right', 'northWest')).toBe('north');
    for (const facing of FACINGS) {
      expect(facingToThe('left', facingToThe('right', facing))).toBe(facing);
    }
  });

  it('Readouts: the Path with its cost and what it leaves, and each Combatant in Line of sight', () => {
    const move = { tile: at(5, 5), path: [at(5, 5)], cost: 1370, timeUnitsLeft: 4130 };
    expect(moveLine(move)).toBe('Move: 13.7 TU, 41.3 TU left');
    expect(sightingLine('Enemy 2', { combatant: 'enemies-2', cover: 'half', inItsCone: false }, [])).toBe(
      'Enemy 2: Half cover, outside its Cone',
    );
    expect(sightingLine('Enemy 2', { combatant: 'enemies-2', cover: 'full', inItsCone: true }, [])).toBe(
      'Enemy 2: Full cover',
    );
    expect(sightingLine('Enemy 1', { combatant: 'enemies-1', cover: 'none', inItsCone: true }, [])).toBe(
      'Enemy 1: no cover',
    );
    // The example of the specification: the Hit chance of each shot at it from the Tile.
    const shots = [
      shotOption({ hitChance: 266 }),
      shotOption({ shotType: 'aimed', hitChance: 410 }),
      shotOption({ target: 'enemies-1', hitChance: 999 }),
    ];
    expect(sightingLine('Enemy 2', { combatant: 'enemies-2', cover: 'half', inItsCone: false }, shots)).toBe(
      'Enemy 2: Half cover, outside its Cone · Standard 26.6% · Aimed 41.0%',
    );
    expect(thousandthsText(1)).toBe('0.1%');
    expect(thousandthsText(999)).toBe('99.9%');
    expect(thousandthsText(500)).toBe('50.0%');
  });

  it('Readouts: the outlook names each Combatant by the name the setup gave it', async () => {
    const { placing } = await tacticalCombat();
    const outlook: TacticalOutlook = {
      cover: { north: 'none', east: 'none', south: 'none', west: 'none' },
      sighted: [
        { combatant: 'enemies-3', cover: 'half', inItsCone: true },
        { combatant: 'enemies-1', cover: 'none', inItsCone: false },
      ],
    };
    expect(outlookLines(placing, outlook, [shotOption({ target: 'enemies-1', hitChance: 540 })])).toEqual([
      'Enemy 3: Half cover',
      'Enemy 1: no cover, outside its Cone · Standard 54.0%',
    ]);
  });
});

describe('CSIM2: Combat panel, Shot rows', () => {
  it('lists each target in the order of the other side, with its Target line and its shots', async () => {
    const { fighting } = await tacticalCombat();
    const shots = [
      shotOption({}),
      shotOption({ shotType: 'aimed', hitChance: 410, cost: 3300 }),
      shotOption({ target: 'enemies-4', distance: 1, cover: 'none', unseenAttacker: false }),
    ];
    const rows = shotRows(fighting, shots);
    // The example of the specification, and a target one Tile away that sees the selected Combatant.
    expect(rows.map((row) => [row.target, row.line])).toEqual([
      ['enemies-2', 'Enemy 2 · 14 Tiles · Half cover · unseen'],
      ['enemies-4', 'Enemy 4 · 1 Tile · no cover'],
    ]);
    expect(rows[0]!.shots).toEqual(shots.slice(0, 2));
    expect(rows[1]!.shots).toEqual(shots.slice(2));
    expect(shotRows(fighting, [])).toEqual([]);
  });

  it('a Shot button reads the Shot type, the Hit chance, and the cost', () => {
    // The example of the specification.
    expect(shotLabel(shotOption({}))).toBe('Standard 26.6% · 13.8 TU');
    expect(shotLabel(shotOption({ shotType: 'aimed', hitChance: 410, cost: 3300 }))).toBe(
      'Aimed 41.0% · 33.0 TU',
    );
  });

  it('the only target is picked, and among several the one picked by hand', async () => {
    const { fighting } = await tacticalCombat();
    const one = shotRows(fighting, [shotOption({})]);
    const two = shotRows(fighting, [shotOption({}), shotOption({ target: 'enemies-4' })]);
    expect(pickedTarget(one, null)).toBe('enemies-2');
    expect(pickedTarget(two, null)).toBeNull();
    expect(pickedTarget(two, 'enemies-4')).toBe('enemies-4');
    // A target the shots no longer name is not picked.
    expect(pickedTarget(two, 'enemies-1')).toBeNull();
    expect(pickedTarget(one, 'enemies-1')).toBe('enemies-2');
    expect(pickedTarget([], 'enemies-2')).toBeNull();
  });
});

describe('CSIM2: Combat panel, Log lines', () => {
  const SHOOT: TacticalAction = {
    kind: 'shoot',
    combatant: 'agents-1',
    target: 'enemies-2',
    shotType: 'standard',
  };

  it('reads each Tactical action as its line', async () => {
    const { fighting } = await tacticalCombat();
    const line = (entry: TacticalLogEntry) => logLine(fighting, entry);
    // Begin and End phase read the Tactical phase that starts, as the Phase line reads it.
    expect(line(entryOf({ kind: 'begin' }, { round: 0, phase: null }))).toBe(
      "Tactical round 1 · Agents' side",
    );
    expect(line(entryOf({ kind: 'endPhase' }, { round: 1, phase: 'agents' }))).toBe(
      "Tactical round 1 · Enemies' side",
    );
    expect(line(entryOf({ kind: 'endPhase' }, { round: 1, phase: 'enemies' }))).toBe(
      "Tactical round 2 · Agents' side",
    );
    // The examples of the specification.
    const path = [at(1, 0), at(2, 0), at(3, 0), at(4, 1), at(5, 2)];
    expect(line(entryOf({ kind: 'move', combatant: 'agents-1', path }, { cost: 2340 }))).toBe(
      'Agent 1 moves 5 Tiles (23.4 TU)',
    );
    expect(line(entryOf({ kind: 'move', combatant: 'agents-1', path: [at(1, 0)] }, { cost: 400 }))).toBe(
      'Agent 1 moves 1 Tile (4.0 TU)',
    );
    expect(line(entryOf({ kind: 'rotate', combatant: 'agents-1', facing: 'north' }, { cost: 200 }))).toBe(
      'Agent 1 faces north (2.0 TU)',
    );
    expect(line(entryOf({ kind: 'retreat' }))).toBe('The Agents retreat.');
    expect(line(entryOf({ kind: 'place', combatant: 'agents-1', tile: at(0, 0), facing: 'east' }))).toBe(
      'Agent 1 is placed',
    );
  });

  it('reads a shot with its Hit chance, its margin, and what it took', async () => {
    const { fighting } = await tacticalCombat();
    const line = (shot: Partial<TacticalShotRecord>, action = SHOOT) =>
      logLine(fighting, entryOf(action, { cost: 1380, shot: shotRecord(shot) }));
    // The examples of the specification: a Hit chance of 26.6% and a Hit roll of 17.6% is a hit by 9.0%.
    expect(line({})).toBe(
      'Agent 1 → Enemy 2: Standard shot (13.8 TU), 26.6%, Hit (by 9.0%): armor −4, health −9',
    );
    // A Hit roll of 31.8% misses by 5.2%.
    expect(line({ hit: false, hitRoll: 318, damage: null, armorRemoved: 0, healthRemoved: 0 })).toBe(
      'Agent 1 → Enemy 2: Standard shot (13.8 TU), 26.6%, Miss (by 5.2%)',
    );
    expect(line({ left: 'dead' })).toMatch(/health −9, Enemy 2 is dead$/);
    expect(line({ left: 'incapacitated' })).toMatch(/health −9, Enemy 2 is Incapacitated$/);
    // A hit on a target without armor takes health alone.
    expect(line({ armorRemoved: 0, healthRemoved: 13 })).toMatch(/Hit \(by 9\.0%\): health −13$/);
    expect(line({}, { ...SHOOT, shotType: 'aimed' })).toContain('Aimed shot (13.8 TU)');
  });

  it('lists the Tactical log from the Begin action on in the Tactical rounds, and all of it at the end', async () => {
    const { fighting } = await tacticalCombat();
    const log = [
      entryOf(
        { kind: 'place', combatant: 'agents-2', tile: at(0, 0), facing: 'east' },
        { round: 0, phase: null },
      ),
      entryOf({ kind: 'begin' }, { round: 0, phase: null }),
      entryOf({ kind: 'rotate', combatant: 'agents-1', facing: 'south' }, { cost: 100 }),
      entryOf({ kind: 'endPhase' }),
    ];
    const state = stateWith(fighting, { log });
    // The latest last, each with the number of its Tactical action in the Tactical log.
    expect(logLines(state, 'begin')).toEqual([
      { number: 2, text: "Tactical round 1 · Agents' side" },
      { number: 3, text: 'Agent 1 faces south (1.0 TU)' },
      { number: 4, text: "Tactical round 1 · Enemies' side" },
    ]);
    expect(logLines(state, 'start').map((item) => item.number)).toEqual([1, 2, 3, 4]);
    expect(logLines(state, 'start')[0]!.text).toBe('Agent 2 is placed');
    expect(logLines(stateWith(fighting, { log: log.slice(0, 1) }), 'begin')).toEqual([]);
  });
});

describe('CSIM2: Combat panel, End and replay', () => {
  it('Outcome line: the Combat outcome and its Tactical round, and the shots and hits of each side', async () => {
    const { fighting } = await tacticalCombat();
    const shoot = (phase: 'agents' | 'enemies', hit: boolean): TacticalLogEntry =>
      entryOf(
        { kind: 'shoot', combatant: `${phase}-1`, target: 'enemies-2', shotType: 'standard' },
        { phase, shot: shotRecord({ hit }) },
      );
    const state = stateWith(fighting, {
      stage: 'ended',
      outcome: 'Won',
      round: 6,
      log: [
        entryOf({ kind: 'begin' }, { round: 0, phase: null }),
        shoot('agents', true),
        shoot('agents', false),
        shoot('agents', true),
        shoot('enemies', false),
        entryOf({ kind: 'endPhase' }),
      ],
    });
    expect(outcomeLine(state)).toBe('Won in Tactical round 6');
    expect(sideShotsLine(state, 'agents')).toBe("Agents' side: 3 shots, 2 hits");
    expect(sideShotsLine(state, 'enemies')).toBe("Enemies' side: 1 shot, 0 hits");
    expect(outcomeLine(stateWith(state, { outcome: 'Retreated', round: 1 }))).toBe(
      'Retreated in Tactical round 1',
    );
    const one = stateWith(state, { log: [shoot('agents', true)] });
    expect(sideShotsLine(one, 'agents')).toBe("Agents' side: 1 shot, 1 hit");
  });

  it('Replay: the position line, and where each of the four buttons moves it', () => {
    // The example of the specification, and the start.
    expect(replayPositionLine(41, 57)).toBe('Tactical action 41 of 57');
    expect(replayPositionLine(0, 57)).toBe('Start');
    expect(REPLAY_STEPS.map((item) => item.label)).toEqual(['First', 'Back', 'Forward', 'Last']);
    expect(REPLAY_STEPS.map((item) => replayMoved(41, 57, item.step))).toEqual([0, 40, 42, 57]);
    // It moves neither before the start nor past the last Tactical action.
    expect(replayMoved(0, 57, 'back')).toBe(0);
    expect(replayMoved(57, 57, 'forward')).toBe(57);
  });
});

describe('CSIM2: Combat panel, Combatants on the Map view', () => {
  it('the Tile under the pointer is the one whose floor the pointer is over', () => {
    const map = { width: 6, height: 4 };
    expect(tileUnder(map, { x: 0, z: 0 })).toEqual(at(0, 0));
    expect(tileUnder(map, { x: 2.99, z: 1.01 })).toEqual(at(2, 1));
    expect(tileUnder(map, { x: 5.5, z: 3.5 })).toEqual(at(5, 3));
    // Off the Combat map, and with no pointer on the Map view.
    expect(tileUnder(map, { x: 6, z: 1 })).toBeNull();
    expect(tileUnder(map, { x: 1, z: 4 })).toBeNull();
    expect(tileUnder(map, { x: -0.01, z: 1 })).toBeNull();
    expect(tileUnder(map, null)).toBeNull();
  });

  it('finds the Combatant on a Tile, and the Move that ends on one', async () => {
    const { tools, fighting } = await tacticalCombat();
    const first = fighting.combatants[0]!;
    expect(combatantOn(fighting, first.tile)).toEqual(first);
    expect(combatantOn(fighting, null)).toBeNull();
    // A Combatant that is not Able to fight holds its Tile no longer.
    const fallen = stateWith(fighting, {
      combatants: fighting.combatants.map((item) => (item.id === first.id ? { ...item, health: 0 } : item)),
    });
    expect(combatantOn(fallen, first.tile)).toBeNull();
    const options = ok(tools.getTacticalOptions(fighting, first.id));
    const move = options.moves[0]!;
    expect(moveTo(options, move.tile)).toEqual(move);
    expect(combatantOn(fighting, move.tile)).toBeNull();
    // No Move ends where it stands, and none without options.
    expect(moveTo(options, first.tile)).toBeNull();
    expect(moveTo(null, move.tile)).toBeNull();
  });

  it('a figure is a body on its Tile, a head above it, and a bar that points along its Facing', () => {
    for (const facing of FACINGS) {
      const combatant = combatantWith({ tile: at(3, 4), facing, side: 'enemies' });
      const [body, head, bar] = figureParts(combatant);
      expect(body).toMatchObject({ part: 'body', side: 'enemies', x: 3.5, z: 4.5 });
      // The body stands on the floor, and the head on the body.
      expect(body!.y - body!.sizeY / 2).toBeCloseTo(0);
      expect(head).toMatchObject({ part: 'head', x: 3.5, z: 4.5 });
      expect(head!.y - head!.sizeY / 2).toBeCloseTo(FIGURE.body.height);
      // The bar lies ahead of the middle of the Tile, toward the Facing, at the height of the shoulders.
      const step = facingStep(facing);
      const ahead = { x: bar!.x - 3.5, z: bar!.z - 4.5 };
      const distance = Math.hypot(ahead.x, ahead.z);
      expect(ahead.x / distance).toBeCloseTo(step.x / Math.hypot(step.x, step.y));
      expect(ahead.z / distance).toBeCloseTo(step.y / Math.hypot(step.x, step.y));
      expect(bar!.y).toBeLessThan(FIGURE.body.height);
      expect(bar!.y).toBeGreaterThan(FIGURE.body.height / 2);
      // It is longest along its Facing, starts outside the body, and ends inside its Tile when it points straight.
      expect(bar!.sizeZ).toBeGreaterThan(bar!.sizeX);
      expect(distance - bar!.sizeZ / 2).toBeCloseTo(FIGURE.body.depth / 2);
      expect(distance + bar!.sizeZ / 2).toBeLessThan(0.5);
      // Every part is turned with the Facing.
      expect(new Set([body!.turn, head!.turn, bar!.turn])).toEqual(new Set([facingTurn(facing)]));
    }
  });

  it('Aiming: the Combatant that made the last Tactical action, a shot, holds its bar out twice as long', () => {
    const combatant = combatantWith({ tile: at(3, 4), facing: 'east' });
    const [, , bar] = figureParts(combatant);
    const [, , held] = figureParts(combatant, true);
    expect(held!.sizeZ).toBeCloseTo(bar!.sizeZ * 2);
    // It still starts at the front of the body.
    expect(held!.x - 3.5 - held!.sizeZ / 2).toBeCloseTo(FIGURE.body.depth / 2);
    expect(held!.y).toBe(bar!.y);
  });

  it('Fallen: a Combatant that is not Able to fight lies on the floor of its Tile, without a bar', () => {
    for (const values of [{ health: 0 }, { health: 2, incapacitated: true }]) {
      for (const facing of FACINGS) {
        const parts = figureParts(combatantWith({ tile: at(3, 4), facing, ...values }), true);
        expect(parts.map((part) => part.part)).toEqual(['body', 'head']);
        expect(parts.every((part) => part.fallen)).toBe(true);
        for (const part of parts) {
          // It lies on the floor, lower than it is long, and no part of it leaves its Tile.
          expect(part.y - part.sizeY / 2).toBeCloseTo(0);
          expect(part.y + part.sizeY / 2).toBeLessThan(FIGURE.body.height / 2);
          const reach = Math.hypot(part.x - 3.5, part.z - 4.5) + part.sizeZ / 2;
          expect(reach).toBeLessThan(0.71);
        }
      }
    }
    // The figure of a Combatant Able to fight is not drawn as fallen.
    expect(figureParts(combatantWith({})).some((part) => part.fallen)).toBe(false);
  });

  it('Aiming: a line runs from the shooter to its target at the height of the shoulders', async () => {
    const { fighting } = await tacticalCombat();
    const shooter = fighting.combatants[0]!;
    const target = fighting.combatants[5]!;
    const made = (hit: boolean): TacticalCombatState =>
      stateWith(fighting, {
        log: [
          ...fighting.log,
          entryOf(
            { kind: 'shoot', combatant: shooter.id, target: target.id, shotType: 'standard' },
            { shot: shotRecord({ hit }) },
          ),
        ],
      });
    const input = { selected: null, options: null, hover: null, outlookTile: null, outlook: null };
    const hit = combatOverlay({ state: made(true), ...input });
    expect(hit.shot).toMatchObject({ hit: true, height: FIGURE.bar.height });
    expect(hit.shot!.x).toBeCloseTo((shooter.tile.x + target.tile.x) / 2 + 0.5);
    expect(hit.shot!.z).toBeCloseTo((shooter.tile.y + target.tile.y) / 2 + 0.5);
    expect(hit.shot!.length).toBeCloseTo(
      Math.hypot(shooter.tile.x - target.tile.x, shooter.tile.y - target.tile.y),
    );
    expect(lastShot(made(true))!.shooter).toBe(shooter.id);
    // Only the shooter holds its bar out: one bar is twice as long as each other.
    const bars = hit.figures.filter((part) => part.part === 'bar').map((part) => part.sizeZ);
    expect(bars.filter((length) => length > FIGURE.bar.length * 1.5)).toHaveLength(1);
    expect(combatOverlay({ state: made(false), ...input }).shot).toMatchObject({ hit: false });
    // The last Tactical action of a Tactical combat that has just begun is no shot.
    expect(combatOverlay({ state: fighting, ...input }).shot).toBeNull();
    expect(lastShot(fighting)).toBeNull();
  });

  it('turns a solid by its Facing: zero points south, and a quarter turn points east', () => {
    expect(facingTurn('south')).toBeCloseTo(0);
    expect(facingTurn('east')).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(facingTurn('north'))).toBeCloseTo(Math.PI);
    expect(facingTurn('west')).toBeCloseTo(-Math.PI / 2);
    expect(facingTurn('southEast')).toBeCloseTo(Math.PI / 4);
  });
});

describe('CSIM2: Combat panel, Tactical rounds on the Map view', () => {
  it('Reach: each Tile a Move can end on is tinted, the stronger the more Time Units the Move leaves', () => {
    const move = (timeUnitsLeft: number, x: number) => ({
      tile: at(x, 0),
      path: [at(x, 0)],
      cost: 4000 - timeUnitsLeft,
      timeUnitsLeft,
    });
    const tints = reachTints([move(3600, 1), move(2400, 2), move(1200, 3), move(0, 4)], 4000);
    expect(tints.map((tint) => tint.tile.x)).toEqual([1, 2, 3, 4]);
    const levels = tints.map((tint) => tint.level);
    // The strengths never grow as the Time Units left fall, and span from the strongest to the faintest.
    expect([...levels].sort((a, b) => b - a)).toEqual(levels);
    expect(levels[0]).toBe(REACH_LEVELS - 1);
    expect(levels.at(-1)).toBe(0);
    // A Move that costs nothing would leave all of them: still one of the strengths.
    expect(reachTints([move(4000, 1)], 4000)[0]!.level).toBe(REACH_LEVELS - 1);
    expect(reachTints([move(0, 1)], 0)[0]!.level).toBe(0);
  });

  it('Path: a line from the centre of each Tile to the centre of the next', () => {
    // A Step east, a diagonal Step to the south-east, and a Step south.
    const lines = pathSegments(at(1, 1), [at(2, 1), at(3, 2), at(3, 3)]);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ x: 2, z: 1.5, length: 1 });
    expect(lines[0]!.turn).toBeCloseTo(Math.PI / 2);
    expect(lines[1]!.length).toBeCloseTo(Math.SQRT2);
    expect(lines[1]).toMatchObject({ x: 3, z: 2 });
    expect(lines[1]!.turn).toBeCloseTo(Math.PI / 4);
    expect(lines[2]).toMatchObject({ x: 3.5, z: 3, length: 1 });
    expect(lines[2]!.turn).toBeCloseTo(0);
  });

  it('Cone: a wedge 120° wide and 8 Tiles long from the centre of the Tile', () => {
    expect(CONE_LENGTH).toBe(8);
    expect(CONE_HALF_ANGLE * 2).toBeCloseTo((120 * Math.PI) / 180);
    for (const facing of FACINGS) {
      const [centre, ...arc] = coneWedge(at(10, 10), facing);
      expect(centre).toEqual({ x: 10.5, z: 10.5 });
      expect(arc).toHaveLength(CONE_ARC_STEPS + 1);
      const step = facingStep(facing);
      const cosines = arc.map((point) => {
        const dx = point.x - 10.5;
        const dz = point.z - 10.5;
        expect(Math.hypot(dx, dz)).toBeCloseTo(CONE_LENGTH);
        // The cosine of the angle between the Facing and the direction of the point.
        return (dx * step.x + dz * step.y) / (CONE_LENGTH * Math.hypot(step.x, step.y));
      });
      // Its two sides lie 60° from the Facing, whose cosine is one half, and every point between lies nearer.
      expect(cosines[0]).toBeCloseTo(0.5);
      expect(cosines.at(-1)).toBeCloseTo(0.5);
      expect(Math.min(...cosines)).toBeGreaterThan(0.5 - 1e-9);
      expect(cosines[CONE_ARC_STEPS / 2]).toBeCloseTo(1);
    }
  });

  it('Outlook: each side of the Tile that has cover is marked by a bar, low for Half cover and high for Full cover', () => {
    const bars = coverBars(at(2, 5), { north: 'half', east: 'full', south: 'none', west: 'none' });
    expect(bars.map((bar) => bar.side)).toEqual(['north', 'east']);
    const [north, east] = bars;
    expect(north!.sizeY).toBe(COVER_BAR_HEIGHTS.half);
    expect(east!.sizeY).toBe(COVER_BAR_HEIGHTS.full);
    expect(COVER_BAR_HEIGHTS.half).toBeLessThan(COVER_BAR_HEIGHTS.full);
    // Each lies along its Edge, inside its Tile: the north one runs from west to east near z = 5.
    expect(north!.sizeX).toBeGreaterThan(north!.sizeZ);
    expect(north!.x).toBeCloseTo(2.5);
    expect(north!.z).toBeGreaterThan(5);
    expect(north!.z).toBeLessThan(5.25);
    expect(east!.sizeZ).toBeGreaterThan(east!.sizeX);
    expect(east!.z).toBeCloseTo(5.5);
    expect(east!.x).toBeLessThan(3);
    expect(east!.x).toBeGreaterThan(2.75);
    expect(coverBars(at(2, 5), { north: 'none', east: 'none', south: 'none', west: 'none' })).toEqual([]);
  });

  it('draws the Combatants during Placement, with a ring under the selected one and nothing of the rounds', async () => {
    const { placing } = await tacticalCombat();
    const none = combatOverlay({
      state: placing,
      selected: null,
      options: null,
      hover: null,
      outlookTile: null,
      outlook: null,
    });
    expect(none.figures).toHaveLength(placing.combatants.length * 3);
    expect(none).toMatchObject({
      ring: null,
      reach: [],
      path: [],
      sight: [],
      cone: null,
      cover: [],
      shot: null,
    });
    const second = placing.combatants[1]!;
    const chosen = combatOverlay({
      state: placing,
      selected: second.id,
      options: null,
      hover: placing.combatants[5]!.tile,
      outlookTile: null,
      outlook: null,
    });
    expect(chosen.ring).toEqual({ x: second.tile.x + 0.5, z: second.tile.y + 0.5 });
    // No Cone is drawn before the Tactical rounds.
    expect(chosen.cone).toBeNull();
  });

  it('draws what the selected Combatant can do in the Tactical rounds, from the two operations', async () => {
    const { tools, fighting } = await tacticalCombat();
    const actor = fighting.combatants[0]!;
    const other = fighting.combatants[5]!;
    const options: TacticalOptions = ok(tools.getTacticalOptions(fighting, actor.id));
    const move = options.moves.at(-1)!;
    // A fixture outlook: cover on one side of the Tile, and one Combatant of the other side in Line of sight.
    const outlook: TacticalOutlook = {
      cover: { north: 'none', east: 'half', south: 'none', west: 'none' },
      sighted: [{ combatant: other.id, cover: 'half', inItsCone: true }],
    };
    const overlay = combatOverlay({
      state: fighting,
      selected: actor.id,
      options,
      hover: move.tile,
      outlookTile: move.tile,
      outlook,
    });
    // Reach: every Tile a Move can end on. Path: the Path to the Tile under the pointer.
    expect(overlay.reach.map((tint) => tint.tile)).toEqual(options.moves.map((item) => item.tile));
    expect(overlay.path).toHaveLength(move.path.length);
    // Outlook: one bar, on the Tile of the outlook, and a line from it to the Combatant in Line of sight.
    expect(overlay.cover.map((bar) => bar.side)).toEqual(['east']);
    expect(overlay.sight).toHaveLength(1);
    const line = overlay.sight[0]!;
    expect(line.x).toBeCloseTo((move.tile.x + other.tile.x) / 2 + 0.5);
    expect(line.z).toBeCloseTo((move.tile.y + other.tile.y) / 2 + 0.5);
    expect(line.length).toBeCloseTo(Math.hypot(move.tile.x - other.tile.x, move.tile.y - other.tile.y));
    // Cone: that of the selected Combatant, from the centre of its Tile.
    expect(overlay.cone![0]).toEqual({ x: actor.tile.x + 0.5, z: actor.tile.y + 0.5 });
    expect(overlay.cone).toEqual(coneWedge(actor.tile, actor.facing));

    // While the pointer is over the Tile of another Combatant, the Cone of that Combatant is drawn instead, and no
    // Path, since no Move ends there.
    const over = combatOverlay({
      state: fighting,
      selected: actor.id,
      options,
      hover: other.tile,
      outlookTile: actor.tile,
      outlook,
    });
    expect(over.cone).toEqual(coneWedge(other.tile, other.facing));
    expect(over.path).toEqual([]);
    // With no Combatant selected, the Cone of the one under the pointer is still drawn, and nothing else.
    const unselected = combatOverlay({
      state: fighting,
      selected: null,
      options: null,
      hover: other.tile,
      outlookTile: null,
      outlook: null,
    });
    expect(unselected.cone).toEqual(coneWedge(other.tile, other.facing));
    expect(unselected).toMatchObject({ ring: null, reach: [], path: [], sight: [], cover: [] });
  });

  it('draws a Tactical combat whose state came back from the operations as a JSON value', async () => {
    const { fighting } = await tacticalCombat();
    const copy = JSON.parse(JSON.stringify(fighting)) as TacticalCombatState;
    const input = { selected: null, options: null, hover: null, outlookTile: null, outlook: null };
    expect(combatOverlay({ state: copy, ...input })).toEqual(combatOverlay({ state: fighting, ...input }));
  });
});

describe('CSIM2: Combat panel, clicks on the Map view', () => {
  /** An Agent on (3, 4) facing north, an Agent east of it, and an Enemy further east, in the Agents' phase. */
  const actor = combatantWith({});
  const friend = combatantWith({ id: 'agents-2', name: 'Agent 2', tile: at(5, 4) });
  const enemy = combatantWith({ id: 'enemies-1', side: 'enemies', name: 'Enemy 1', tile: at(8, 4) });
  const options = (values: Partial<TacticalOptions>): TacticalOptions => ({
    moves: [],
    rotations: [],
    shots: [],
    retreat: false,
    ...values,
  });

  it('Tactical rounds: a click of the primary mouse button selects, picks a target, and makes the Move', async () => {
    const { fighting } = await tacticalCombat();
    const state = stateWith(fighting, { combatants: [actor, friend, enemy], phase: 'agents' });
    // A Combatant of the side whose Tactical phase it is is selected, with or without one selected.
    expect(primaryClick(state, actor, options({}), friend.tile)).toEqual({
      kind: 'select',
      combatant: 'agents-2',
    });
    expect(primaryClick(state, null, null, actor.tile)).toEqual({ kind: 'select', combatant: 'agents-1' });
    // Shot rows: a Combatant of the other side is picked only while a shot of the selected Combatant names it.
    const shots = [shotOption({ target: 'enemies-1' })];
    expect(primaryClick(state, actor, options({ shots }), enemy.tile)).toEqual({
      kind: 'pick',
      target: 'enemies-1',
    });
    expect(primaryClick(state, actor, options({}), enemy.tile)).toBeNull();
    expect(primaryClick(state, null, null, enemy.tile)).toBeNull();
    // Path: on a Tile a Move can end on, the Move with its Path.
    const move = { tile: at(3, 2), path: [at(3, 3), at(3, 2)], cost: 800, timeUnitsLeft: 4700 };
    expect(primaryClick(state, actor, options({ moves: [move] }), at(3, 2))).toEqual({
      kind: 'act',
      action: { kind: 'move', combatant: 'agents-1', path: move.path },
    });
    // Any other Tile, and off the Combat map: nothing.
    expect(primaryClick(state, actor, options({ moves: [move] }), at(3, 1))).toBeNull();
    expect(primaryClick(state, actor, options({ moves: [move] }), null)).toBeNull();
    expect(primaryClick(state, null, null, at(3, 2))).toBeNull();
  });

  it('Placement and the end: a click of the primary mouse button does nothing', async () => {
    const { placing, fighting } = await tacticalCombat();
    const first = placing.combatants[0]!;
    // Placement, Drag: a press drags, so a click is left nothing to do.
    expect(primaryClick(placing, null, null, first.tile)).toBeNull();
    const ended = stateWith(fighting, { stage: 'ended' });
    expect(primaryClick(ended, null, null, ended.combatants[0]!.tile)).toBeNull();
  });

  it('Aiming by click, Shot: on a Combatant of the other side, the Standard shot, or the Aimed shot with Shift', async () => {
    const { fighting } = await tacticalCombat();
    const state = stateWith(fighting, { combatants: [actor, friend, enemy], phase: 'agents' });
    expect(secondaryClick(state, actor, enemy.tile, false)).toEqual({
      kind: 'shoot',
      combatant: 'agents-1',
      target: 'enemies-1',
      shotType: 'standard',
    });
    expect(secondaryClick(state, actor, enemy.tile, true)).toEqual({
      kind: 'shoot',
      combatant: 'agents-1',
      target: 'enemies-1',
      shotType: 'aimed',
    });
    // A Combatant that is not Able to fight holds its Tile no longer, so the click there is a Rotation toward it.
    const fallen = stateWith(state, { combatants: [actor, friend, { ...enemy, health: 0 }] });
    expect(secondaryClick(fallen, actor, enemy.tile, false)).toEqual({
      kind: 'rotate',
      combatant: 'agents-1',
      facing: 'east',
    });
  });

  it('Aiming by click, Rotation: on any other Tile, to the Facing nearest to the direction to that Tile', async () => {
    const { fighting } = await tacticalCombat();
    const state = stateWith(fighting, { combatants: [actor, friend, enemy], phase: 'agents' });
    const rotation = (tile: TilePosition) => secondaryClick(state, actor, tile, false);
    // The actor stands on (3, 4) and faces north. Straight east, straight south, and straight west.
    expect(rotation(at(9, 4))).toEqual({ kind: 'rotate', combatant: 'agents-1', facing: 'east' });
    expect(rotation(at(3, 9))).toEqual({ kind: 'rotate', combatant: 'agents-1', facing: 'south' });
    expect(rotation(at(0, 4))).toEqual({ kind: 'rotate', combatant: 'agents-1', facing: 'west' });
    // 2 east and 2 south is a diagonal; 5 east and 1 south lies nearer to east than to the diagonal.
    expect(rotation(at(5, 6))).toEqual({ kind: 'rotate', combatant: 'agents-1', facing: 'southEast' });
    expect(rotation(at(8, 5))).toEqual({ kind: 'rotate', combatant: 'agents-1', facing: 'east' });
    // A Combatant of its own side is no target: the click there turns toward it. Shift changes no Rotation.
    expect(rotation(friend.tile)).toEqual({ kind: 'rotate', combatant: 'agents-1', facing: 'east' });
    expect(secondaryClick(state, actor, at(9, 4), true)).toEqual(rotation(at(9, 4)));
    // Nothing: toward the Facing it has, on its own Tile, off the Combat map, and with no Combatant selected.
    expect(rotation(at(3, 0))).toBeNull();
    expect(rotation(actor.tile)).toBeNull();
    expect(secondaryClick(state, actor, null, false)).toBeNull();
    expect(secondaryClick(state, null, at(9, 4), false)).toBeNull();
    // Once the Tactical combat has ended, nothing on the Map view acts.
    expect(secondaryClick(stateWith(state, { stage: 'ended' }), actor, at(9, 4), false)).toBeNull();
  });

  it('Aiming by click: the rules make the Rotation the click names, at its cost for each 45°', async () => {
    const { tools, fighting } = await tacticalCombat();
    const who = fighting.combatants.find((item) => item.side === 'agents')!;
    // A Tile 3 Steps along the Facing a quarter turn to the right of the one it has.
    const facing = rotatedFacing(who.facing, 2);
    const step = facingStep(facing);
    const action = secondaryClick(
      fighting,
      who,
      at(who.tile.x + 3 * step.x, who.tile.y + 3 * step.y),
      false,
    )!;
    expect(action).toEqual({ kind: 'rotate', combatant: who.id, facing });
    const after = ok(tools.applyTacticalAction(fighting, action)).combatants.find(
      (item) => item.id === who.id,
    )!;
    expect(after.facing).toBe(facing);
    expect(after.tile).toEqual(who.tile);
    // TCOMBAT, Rotation: the cost for each 45°, and a quarter turn is two of them.
    expect(after.timeUnits).toBe(who.timeUnits - 2 * fighting.rules.rotationCost);
  });

  it('Placement, Face: the Place action where the Combatant stands, with the Facing nearest to the Tile', async () => {
    const { tools, placing } = await tacticalCombat();
    const who = placing.combatants.find((item) => item.side === 'agents')!;
    const facing = rotatedFacing(who.facing, 4);
    const step = facingStep(facing);
    // Any Tile will do, also one outside the Starting area and one that holds a Combatant of the other side.
    const tile = at(who.tile.x + 2 * step.x, who.tile.y + 2 * step.y);
    const action = secondaryClick(placing, who, tile, false)!;
    expect(action).toEqual({ kind: 'place', combatant: who.id, tile: who.tile, facing });
    // No shot is made during Placement: on the Tile of a Combatant of the other side, with Shift or without, the
    // click faces it. The actor stands on (3, 4) facing north, and the Enemy straight east of it.
    const facingIt = { kind: 'place', combatant: 'agents-1', tile: actor.tile, facing: 'east' };
    const crafted = stateWith(placing, { combatants: [actor, friend, enemy] });
    expect(secondaryClick(crafted, actor, enemy.tile, true)).toEqual(facingIt);
    expect(secondaryClick(crafted, actor, enemy.tile, false)).toEqual(facingIt);
    const after = ok(tools.applyTacticalAction(placing, action)).combatants.find(
      (item) => item.id === who.id,
    )!;
    expect(after.facing).toBe(facing);
    expect(after.tile).toEqual(who.tile);
    // Placement costs nothing.
    expect(after.timeUnits).toBe(who.timeUnits);
    // Toward the Facing it has: nothing.
    const ahead = facingStep(who.facing);
    expect(secondaryClick(placing, who, at(who.tile.x + ahead.x, who.tile.y + ahead.y), false)).toBeNull();
  });
});
