/**
 * Tests of CSIM2: the Combat button of Layout, and of the Combat panel its Setup, what its lines and buttons read, and
 * what the Map view draws of Combatants on the Map view and of the Tactical rounds, on the module that decides them
 * without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  FACINGS,
  SIDE_NAMES,
  TACTICAL_SPEED_MAX,
  facingStep,
  type CombatMap,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalOptions,
  type TacticalOutlook,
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
  OPENING_TACTICAL_SPEED,
  REACH_LEVELS,
  combatButtonLabel,
  combatOverlay,
  combatantOn,
  combatantsBySide,
  coneWedge,
  coverBars,
  facingLine,
  facingToThe,
  facingTurn,
  figureParts,
  moveLine,
  moveTo,
  openingSetup,
  outlookLines,
  pathSegments,
  phaseLine,
  reachTints,
  rotateLabel,
  rowAdded,
  rowChanged,
  rowName,
  rowRemoved,
  setupOf,
  sightingLine,
  tileUnder,
  timeUnitsLine,
} from '../../src/web/combat-v2/combat-model.ts';
import { EDIT_MAP_KEY, WALLS_KEY } from '../../src/web/combat-simulator-v2.ts';
import { ok, startEngine } from '../helpers/engine.ts';

const at = (x: number, y: number): TilePosition => ({ x, y });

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
  ...values,
});

/** A Tactical combat of the Game build on its first Combat map, as the Combat panel starts one, with its tools. */
async function tacticalCombat() {
  const { engine } = await startEngine();
  const tools = engine.session.combatSimulator;
  const map: CombatMap = ok(tools.getCombatMaps())[0]!;
  const placing = ok(tools.startTacticalCombat(setupOf(map, openingSetup())));
  return { tools, map, placing, fighting: ok(tools.applyTacticalAction(placing, { kind: 'begin' })) };
}

describe('CSIM2: Layout, Combat', () => {
  it('reads what pressing it does, and its key is the key of no other button of the screen', () => {
    expect(combatButtonLabel(false)).toBe('Set up combat');
    expect(combatButtonLabel(true)).toBe('Close combat');
    expect(COMBAT_KEY).toBe('C');
    expect(new Set([COMBAT_KEY, END_PHASE_KEY, WALLS_KEY, EDIT_MAP_KEY, 'Q', 'E']).size).toBe(6);
  });
});

describe('CSIM2: Combat panel, Setup', () => {
  it('opens with 4 Combatants on each side, each with a Tactical speed of 60', () => {
    const rows = openingSetup();
    expect(OPENING_COMBATANTS).toBe(4);
    expect(OPENING_TACTICAL_SPEED).toBe(60);
    for (const side of ['agents', 'enemies'] as const) {
      expect(rows[side]).toHaveLength(4);
      expect(rows[side].every((row) => row.speed === '60')).toBe(true);
    }
    expect(rows.agents.map((row) => row.name)).toEqual(['Agent 1', 'Agent 2', 'Agent 3', 'Agent 4']);
    expect(rows.enemies[3]!.name).toBe('Enemy 4');
  });

  it('Add appends a row named after its side and its place, with the Tactical speed of the row above it', () => {
    expect(rowName('agents', 5)).toBe('Agent 5');
    const changed = rowChanged(openingSetup(), 'agents', 3, { speed: '85' });
    const added = rowAdded(changed, 'agents');
    expect(added.agents).toHaveLength(5);
    expect(added.agents[4]).toEqual({ name: 'Agent 5', speed: '85' });
    // The other side is left as it was.
    expect(added.enemies).toEqual(changed.enemies);
    expect(rowAdded(added, 'enemies').enemies[4]).toEqual({ name: 'Enemy 5', speed: '60' });
  });

  it('Remove removes its row, and the only row of a side stays', () => {
    const rows = openingSetup();
    const fewer = rowRemoved(rows, 'enemies', 1);
    expect(fewer.enemies.map((row) => row.name)).toEqual(['Enemy 1', 'Enemy 3', 'Enemy 4']);
    let one = rows;
    for (let count = 0; count < 6; count += 1) {
      one = rowRemoved(one, 'agents', 0);
    }
    expect(one.agents).toEqual([{ name: 'Agent 4', speed: '60' }]);
  });

  it('a field changes its row alone', () => {
    const rows = rowChanged(openingSetup(), 'agents', 1, { name: 'Sable' });
    expect(rows.agents[1]).toEqual({ name: 'Sable', speed: '60' });
    expect(rows.agents[0]!.name).toBe('Agent 1');
  });

  it('Place starts a Tactical combat of the rows on the Combat map shown', async () => {
    const { tools, map, placing } = await tacticalCombat();
    const rows = rowChanged(openingSetup(), 'agents', 0, { name: '  Sable ', speed: ' 75 ' });
    const setup = setupOf(map, rows);
    expect(setup.map).toBe(map);
    expect(setup.agents[0]).toEqual({ name: 'Sable', speed: 75 });
    expect(setup.enemies).toHaveLength(4);
    expect(placing.stage).toBe('placement');
    expect(placing.combatants.map((combatant) => combatant.name)).toEqual([
      ...openingSetup().agents.map((row) => row.name),
      ...openingSetup().enemies.map((row) => row.name),
    ]);
    expect(ok(tools.startTacticalCombat(setup)).combatants[0]).toMatchObject({ name: 'Sable', speed: 75 });
  });

  it('a row the rules do not allow is rejected by the operation, with a message', async () => {
    const { tools, map } = await tacticalCombat();
    const rejected = (change: { name?: string; speed?: string }) => {
      const result = tools.startTacticalCombat(
        setupOf(map, rowChanged(openingSetup(), 'enemies', 2, change)),
      );
      return result.ok ? null : result.error.message;
    };
    // What is no whole number, a number past the greatest Tactical speed, and no name.
    for (const speed of ['', 'fast', '1.5', '-1', String(TACTICAL_SPEED_MAX + 1)]) {
      expect(rejected({ speed })).toContain(`Combatant 3 of the ${SIDE_NAMES.enemies}`);
    }
    expect(rejected({ name: '  ' })).toContain('needs a name');
    expect(rejected({ speed: String(TACTICAL_SPEED_MAX) })).toBeNull();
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
    expect(sightingLine('Enemy 2', { combatant: 'enemies-2', cover: 'half', inItsCone: false })).toBe(
      'Enemy 2: Half cover, outside its Cone',
    );
    expect(sightingLine('Enemy 2', { combatant: 'enemies-2', cover: 'full', inItsCone: true })).toBe(
      'Enemy 2: Full cover',
    );
    expect(sightingLine('Enemy 1', { combatant: 'enemies-1', cover: 'none', inItsCone: true })).toBe(
      'Enemy 1: no cover',
    );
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
    expect(outlookLines(placing, outlook)).toEqual([
      'Enemy 3: Half cover',
      'Enemy 1: no cover, outside its Cone',
    ]);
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
    expect(none).toMatchObject({ ring: null, reach: [], path: [], sight: [], cone: null, cover: [] });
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
