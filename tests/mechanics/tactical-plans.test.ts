/**
 * Tests of TAI, Layers of command, in a Simultaneous Tactical combat: the Stances that say where, the Fire teams of a side
 * and where they go, the ways of its Combatants, how a Fire team searches, and a whole fight. Nothing of who wins is
 * expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { CombatMap, TilePosition } from '../../src/engine/mechanics/tactical-combat/map.ts';
import { TICK } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import { advanceTacticalCombat } from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type {
  TacticalCombatState,
  TacticalInput,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import {
  AI,
  CONTENT,
  SEED,
  STRAIN,
  after,
  applied,
  at,
  begun,
  combatant,
  field,
  fixedShots,
  rejected,
  scene,
  withArea,
  withPiece,
  type Asked,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';

/** A fight whose Agents have Plans and whose Enemies do nothing, since their Tactical AI is off. */
const planned = (
  map: CombatMap,
  agents: readonly Placed[],
  enemies: readonly Placed[],
  asked: Asked = {},
): TacticalCombatState =>
  applied(begun(scene(map, agents, enemies, SEED, CONTENT, asked)), {
    kind: 'setTacticalAi',
    side: 'enemies',
    on: false,
  });

/** The state after `ticks` Ticks, in which no shot hits, so that the fight goes on. */
const ticked = (state: TacticalCombatState, ticks: number): TacticalCombatState =>
  after(state, ticks * TICK, fixedShots(false));

const apart = (a: TilePosition, b: TilePosition): number => Math.hypot(a.x - b.x, a.y - b.y);

/** A Combat map in which nothing is seen from a Tile: a Wall or a Door stands on every side of it. */
const walledIn = (map: CombatMap, tile: TilePosition): CombatMap =>
  (['north', 'east', 'south', 'west'] as const).reduce(
    (all, side) => withPiece(all, tile, side, side === 'south' ? 'door' : 'wall'),
    map,
  );

describe('TAI: Stances that say where', () => {
  /** Two Agents in the west, and an Enemy in the middle that looks at them and that nothing brings down. */
  const from = at(4, 12);
  const enemy = at(17, 12);
  const start = planned(
    field(34, 24),
    [{ tile: from }, { tile: at(4, 14) }],
    [{ tile: enemy, setup: { invincible: true }, values: { facing: 'west' } }],
  );
  const told = (input: object): TacticalCombatState =>
    applied(start, { kind: 'setStance', ...input } as TacticalInput);

  it.each([
    ['left', -1],
    ['right', 1],
  ] as const)(
    'Flank: one that is told to flank %s goes round to that side of the opponents, as seen from where it stood',
    (flank, sign) => {
      const { tile, stance } = combatant(ticked(told({ combatant: A1, stance: 'flank', flank }), 900), A1);
      expect(stance).toBe('flank');
      expect(sign * (tile.y - enemy.y)).toBeGreaterThanOrEqual(enemy.x - tile.x);
    },
  );

  it('Hold position and Fall back: one that is told a Tile goes there and stays', () => {
    for (const [stance, tile] of [
      ['holdPosition', at(8, 5)],
      ['fallBack', at(1, 20)],
    ] as const) {
      const there = combatant(ticked(told({ combatant: A1, stance, tile }), 900), A1);
      expect(apart(there.tile, tile)).toBeLessThanOrEqual(AI.holdRadius);
      expect(there.stanceChoice).toBe(stance);
    }
  });

  it('Advance: one that is told a Tile goes there, and its Stance is then left to the Tactical AI again', () => {
    const tile = at(12, 18);
    let state = told({ combatant: A1, stance: 'advance', tile });
    for (let passed = 0; passed < 900 && combatant(state, A1).stanceChoice !== null; passed += 1) {
      state = ticked(state, 1);
    }
    expect(combatant(state, A1).stanceChoice).toBeNull();
    expect(apart(combatant(state, A1).tile, tile)).toBeLessThanOrEqual(AI.holdRadius);
  });

  it('one input tells several Combatants, and each of them settles a way there at once', () => {
    const tile = at(8, 5);
    const state = ticked(told({ combatants: [A1, A2], stance: 'holdPosition', tile }), 1);
    for (const id of [A1, A2]) {
      const to = combatant(state, id).ai.play!.way.at(-1)!;
      expect(apart(at(to % state.map.width, Math.floor(to / state.map.width)), tile)).toBeLessThanOrEqual(
        AI.holdRadius,
      );
    }
    for (const [input, reason] of [
      [{ combatant: A1, stance: 'flank', tile }, 'malformed_input'],
      [{ combatant: A1, stance: 'holdPosition', flank: 'left' }, 'malformed_input'],
      [{ combatant: A1, stance: 'holdPosition', tile: at(34, 0) }, 'malformed_input'],
      [{ combatants: [A1, 'agents-9'], stance: 'holdPosition' }, 'unknown_combatant'],
    ] as const) {
      expect(rejected(start, { kind: 'setStance', ...input })).toBe(reason);
    }
  });
});

describe('TAI: Plans', () => {
  it('Fire teams: about plan_team_size Combatants each, of those that stand close together', () => {
    const west = [at(1, 1), at(2, 5), at(1, 9)];
    const east = [at(26, 2), at(27, 6), at(26, 10)];
    const tiles = [west[0]!, east[0]!, east[1]!, west[1]!, west[2]!, east[2]!];
    const state = planned(
      field(30, 14),
      tiles.map((tile) => ({ tile })),
      [{ tile: at(14, 13) }],
      { aiParameters: { ...AI, planTeamSize: 3 } },
    );
    const teamOf = (tile: TilePosition): number => state.combatants[tiles.indexOf(tile)]!.fireTeam;
    expect(west.map(teamOf)).toEqual([0, 0, 0]);
    expect(east.map(teamOf)).toEqual([1, 1, 1]);
  });

  it('Ways: a way goes round behind a Wall rather than across ground that an opponent watches', () => {
    // A Wall from west to east, behind which an Enemy in the south sees nothing.
    let map = field(30, 18);
    for (let x = 4; x <= 25; x += 1) {
      map = withPiece(map, at(x, 5), 'north', 'wall');
    }
    const enemy = at(15, 12);
    /** On how many Tiles behind the Wall the Agent comes on their way. */
    const behind = (on: CombatMap): number => {
      const state = planned(on, [{ tile: at(2, 6) }], [{ tile: enemy, values: { facing: 'north' } }]);
      const tile = at(27, 9);
      let now = applied(state, { kind: 'setStance', combatant: A1, stance: 'advance', tile });
      const been = new Set<number>();
      while (now.time < 4000 && apart(combatant(now, A1).tile, tile) > AI.holdRadius) {
        now = ticked(now, 10);
        const { x, y } = combatant(now, A1).tile;
        if (x >= 4 && x <= 25 && y < 5) {
          been.add(y * map.width + x);
        }
      }
      expect(apart(combatant(now, A1).tile, tile)).toBeLessThanOrEqual(AI.holdRadius);
      return been.size;
    };
    expect(behind(map)).toBeGreaterThan(18);
    expect(behind(walledIn(map, enemy))).toBe(0);
  });

  it('Goal Tiles: the Fire teams of a side that searches go to different parts of the Combat map', () => {
    const agents = [at(2, 18), at(2, 20), at(2, 22), at(4, 18), at(4, 20), at(4, 22)].map((tile) => ({
      tile,
    }));
    const enemy = at(52, 20);
    const setup = { plainView: false, aiParameters: { ...AI, planTeamSize: 3 } };
    const map = walledIn(field(56, 40), enemy);
    const { plans } = ticked(planned(map, agents, [{ tile: enemy }], setup), 10).tacticians.agents;
    const goals = plans.map(({ goal }) => at(goal! % map.width, Math.floor(goal! / map.width)));
    expect(plans.map(({ kind }) => kind)).toEqual(['search', 'search']);
    expect(apart(goals[0]!, goals[1]!)).toBeGreaterThanOrEqual(AI.planTeamDistance / 2);
  });

  it('Goal Tiles: a Fire team that is not in the fight of its side moves up into it rather than stay', () => {
    // Two Fire teams, of which a Wall hides the second one, in the west, from the Enemy that the first one fights.
    let map = field(72, 36);
    for (let y = 4; y < map.height; y += 1) {
      map = withPiece(map, at(12, y), 'east', 'wall');
    }
    const [west, east] = [
      [at(4, 14), at(4, 16)],
      [at(42, 14), at(42, 16)],
    ];
    const enemy = { tile: at(56, 15), setup: { invincible: true }, values: { facing: 'west' } } as const;
    const agents = [...west, ...east].map((tile) => ({ tile }));
    const setup = scene(map, agents, [enemy], SEED, CONTENT, {
      aiParameters: { ...AI, planTeamSize: 2 },
    });
    // As if somebody had made a Fire before the first Plans were made, since the Agents are bold until then.
    const start = begun({ ...setup, shots: 1 });
    const { fireTeam } = combatant(start, A1);
    expect(start.tacticians.agents.plans.find((plan) => plan.fireTeam === fireTeam)?.kind).toBe('moveUp');
    expect(combatant(ticked(start, 1200), A1).tile.x).toBeGreaterThan(12);
  });

  it('those who have no round left go to an opponent together and strike them', () => {
    // The Enemies' Tactical AI is off, so the only one there stands still and looks away.
    const start = planned(
      field(20, 14),
      [at(3, 5), at(3, 7), at(3, 9)].map((tile) => ({ tile, setup: { rounds: 0 } })),
      [{ tile: at(10, 5), values: { facing: 'east' } }],
    );
    const { log } = after(start, 1500);
    expect(log.some((entry) => entry.kind === 'blow' && entry.striker.startsWith('agents'))).toBe(true);
  });

  it('a closed Door with a Combatant right before it and an opponent right behind it is opened in the end', () => {
    let map = field(16, 16);
    for (let x = 0; x < map.width; x += 1) {
      map = withPiece(map, at(x, 8), 'north', x === 8 ? 'door' : 'wall');
    }
    // No mirror image of each other, or both sides would come to the Door in the same Tick again and again.
    const start = scene(
      map,
      [{ tile: at(8, 8) }, { tile: at(3, 12) }],
      [{ tile: at(8, 7) }, { tile: at(12, 2) }],
    );
    expect(ticked(begun(start), 6000).openDoors).toHaveLength(1);
  });

  it('a fight with Plans on both sides comes to its end, and follows from its state, whole and in parts', () => {
    const content = { ...CONTENT, strain: STRAIN };
    const placed = (tiles: readonly TilePosition[]): Placed[] => tiles.map((tile) => ({ tile }));
    const start = begun(
      scene(
        field(24, 16),
        placed([at(1, 1), at(1, 3), at(2, 5)]),
        placed([at(22, 2), at(21, 9)]),
        SEED,
        content,
        { plainView: false, trace: true },
      ),
      content,
    );
    const advanced = (state: TacticalCombatState, ticks: number): TacticalCombatState => {
      const next = advanceTacticalCombat(content, state, ticks);
      if (isRejection(next)) {
        throw new Error(next.message);
      }
      return next;
    };
    const whole = advanced(start, 12_000);
    expect(whole.stage).toBe('ended');
    // The Decision trace holds when a Fire team had another Plan, e.g. once it found an opponent.
    expect((whole.trace ?? []).length).toBeGreaterThan(1);
    let parts = start;
    while (parts.stage !== 'ended') {
      parts = advanced(JSON.parse(JSON.stringify(parts)) as TacticalCombatState, 137);
    }
    expect(parts).toEqual(whole);
  });

  it('a fight of many Combatants, who each weigh less, follows from its state as well, and one who is told to fall back turns back at once', () => {
    const content = { ...CONTENT, strain: STRAIN };
    let map = field(44, 18);
    for (let place = 0; place < 15; place += 1) {
      map = withArea(map, at(place % 3, Math.floor(place / 3)), 'agents');
      map = withArea(map, at(41 + (place % 3), Math.floor(place / 3)), 'enemies');
    }
    const rows = (west: number): Placed[] =>
      Array.from({ length: 14 }, (_, place) => ({
        tile: at(west + 2 * (place % 3), 2 + 3 * Math.floor(place / 3)),
      }));
    const start = begun(scene(map, rows(1), rows(38), SEED, content, { plainView: false }), content);
    const passed = (state: TacticalCombatState, ticks: number): TacticalCombatState =>
      after(state, ticks * TICK, undefined, content);
    const whole = passed(start, 120);
    const saved = JSON.parse(JSON.stringify(passed(start, 61))) as TacticalCombatState;
    expect(passed(saved, 59)).toEqual(whole);
    const { id, tile } = whole.combatants
      .filter(({ side }) => side === 'agents')
      .reduce((furthest, each) => (each.tile.x > furthest.tile.x ? each : furthest));
    const told = applied(whole, { kind: 'setStance', combatant: id, stance: 'fallBack' }, content);
    const then = after(told, 120 * TICK, fixedShots(false), content);
    expect(combatant(then, id).tile.x).toBeLessThan(tile.x);
  });
});
