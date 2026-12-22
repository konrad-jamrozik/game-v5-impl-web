/**
 * Tests of TAI, Tactical AI versions and Plans, and of TCOMBAT, Earlier rules: the version of the Tactical AI that a side
 * has, the ways of a Plan and what those of a Fire team wait for, how a side spreads out, the Stances that say where, and
 * a whole fight with Plans. Nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { CombatMap, TilePosition } from '../../src/engine/mechanics/combat-v2/map.ts';
import { TICK } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  advanceTacticalCombat,
  startTacticalCombat,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import type {
  TacticalCombatState,
  TacticalCombatant,
  TacticalInput,
  TacticalJob,
  TacticalPlan,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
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
  bothHave,
  combatant,
  combatants,
  field,
  fixedShots,
  rejected,
  scene,
  withPiece,
  type Asked,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';

/** A fight whose Agents have Plans and whose Enemies do nothing, since their Tactical AI is off. */
const planned = (
  map: CombatMap,
  agents: readonly Placed[],
  enemies: readonly Placed[],
  asked: Asked = {},
): TacticalCombatState =>
  applied(begun(scene(map, agents, enemies, SEED, CONTENT, { aiVersions: bothHave('planning'), ...asked })), {
    kind: 'setTacticalAi',
    side: 'enemies',
    on: false,
  });

/** The state after `ticks` Ticks, in which no shot hits, so that the fight goes on. */
const ticked = (state: TacticalCombatState, ticks: number): TacticalCombatState =>
  after(state, ticks * TICK, fixedShots(false));

const jobOf = (state: TacticalCombatState, id: string): TacticalJob =>
  state.tacticians.agents.plans.flatMap((plan) => plan.jobs).find((job) => job.combatant === id)!;

const apart = (a: TilePosition, b: TilePosition): number => Math.hypot(a.x - b.x, a.y - b.y);

/** A Combat map in which nothing is seen from a Tile: a Wall or a Door stands on every side of it. */
const walledIn = (map: CombatMap, tile: TilePosition): CombatMap =>
  (['north', 'east', 'south', 'west'] as const).reduce(
    (all, side) => withPiece(all, tile, side, side === 'south' ? 'door' : 'wall'),
    map,
  );

describe('TAI: Tactical AI versions', () => {
  const setup = { map: field(), agents: combatants(1), enemies: combatants(1), seed: SEED };
  const started = (extra: object): TacticalCombatState => {
    const state = startTacticalCombat({ ...CONTENT, strain: STRAIN }, { ...setup, ...extra });
    if (isRejection(state)) {
      throw new Error(state.message);
    }
    return state;
  };

  it('a side has Plans unless the setup names Tile scores for it, and the Earlier rules hold where neither side has them', () => {
    expect(started({})).toMatchObject({ earlierRules: false, aiVersions: bothHave('planning') });
    expect(started({ aiVersions: { enemies: 'tileScores' } })).toMatchObject({
      earlierRules: false,
      aiVersions: { agents: 'planning', enemies: 'tileScores' },
    });
    expect(started({ aiVersions: bothHave('tileScores') })).toMatchObject({ earlierRules: true });
    expect(isRejection(startTacticalCombat(CONTENT, { ...setup, aiVersions: { agents: 'none' } }))).toBe(
      true,
    );
  });

  it('TCOMBAT, Earlier rules: Suppression has its previous values', () => {
    const strainParameters = { ...STRAIN, previousShotSuppression: 7, previousSuppressionFade: 9 };
    const { shotSuppression, suppressionFade } = STRAIN;
    expect(started({ strainParameters }).strain).toMatchObject({ shotSuppression, suppressionFade });
    expect(started({ strainParameters, earlierRules: true }).strain).toMatchObject({
      shotSuppression: 7,
      suppressionFade: 9,
    });
  });
});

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

  it('one input tells several Combatants, and the Tactician makes a Plan around it at once', () => {
    const tile = at(8, 5);
    const state = told({ combatants: [A1, A2], stance: 'holdPosition', tile });
    for (const id of [A1, A2]) {
      expect(apart(jobOf(state, id).tile, tile)).toBeLessThanOrEqual(AI.holdRadius);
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
    /** How many Tiles of the way lie behind the Wall. */
    const behind = (on: CombatMap): number => {
      const state = planned(on, [{ tile: at(2, 6) }], [{ tile: enemy, values: { facing: 'north' } }]);
      const tile = at(27, 9);
      const told = applied(state, { kind: 'setStance', combatant: A1, stance: 'fallBack', tile });
      return jobOf(told, A1).way.filter(
        (place) => place % map.width >= 4 && place % map.width <= 25 && place < 5 * map.width,
      ).length;
    };
    expect(behind(map)).toBeGreaterThan(18);
    expect(behind(walledIn(map, enemy))).toBe(0);
  });

  it('Timing: those of a Fire team that wait for one another go on once the last of them is there', () => {
    const map = walledIn(field(30, 14), at(20, 7));
    const state = planned(map, [{ tile: at(3, 4) }, { tile: at(3, 10) }], [{ tile: at(20, 7) }]);
    const job = (id: string, y: number, to: number, waits: number): TacticalJob => ({
      combatant: id,
      tile: at(to, y),
      kneeling: true,
      lean: null,
      facing: null,
      way: Array.from({ length: to - 2 }, (_, step) => y * map.width + 3 + step),
      waits,
      after: 0,
      health: 3000,
      ducking: false,
    });
    const plan: TacticalPlan = {
      fireTeam: 0,
      kind: 'attack',
      timing: 'together',
      goal: null,
      made: 0,
      looked: 0,
      due: 100_000,
      value: 0,
      went: null,
      since: 0,
      engaged: 0,
      against: [{ combatant: E1, tile: 7 * map.width + 20, comes: false, health: 3000 }],
      jobs: [job(A1, 4, 6, 0), job(A2, 10, 7, 2)],
    };
    const { agents, enemies } = state.tacticians;
    let now: TacticalCombatState = {
      ...state,
      tacticians: { agents: { ...agents, plans: [plan] }, enemies },
    };
    while (combatant(now, A2).tile.x < 5) {
      expect(combatant(now, A1).tile).toEqual(at(3, 4));
      now = ticked(now, 1);
    }
    const there = ticked(now, 400);
    expect(combatant(there, A1).tile).toEqual(at(6, 4));
    expect(combatant(there, A2).tile).toEqual(at(7, 10));
  });

  it('Search with Plans: nobody goes through a Doorway before one of the Fire team has looked in past its edge', () => {
    // A Wall across the whole field with one Doorway, and far behind it an Enemy that nobody can see.
    const last = 14;
    let map = walledIn(field(34, 14), at(30, 7));
    for (let y = 0; y < map.height; y += 1) {
      map = withPiece(map, at(last, y), 'east', y === 7 ? 'doorway' : 'wall');
    }
    const agents = [at(6, 6), at(6, 8), at(5, 6), at(5, 8)].map((tile) => ({ tile }));
    let state = planned(map, agents, [{ tile: at(30, 7) }], { plainView: false });
    const some = (test: (agent: TacticalCombatant) => boolean): boolean =>
      state.combatants.some((each) => each.side === 'agents' && test(each));
    let isLookedIn = false;
    while (state.time < 4000 && !some(({ tile }) => tile.x > last)) {
      isLookedIn ||= some(({ tile, lean }) => lean !== null && tile.x === last && Math.abs(tile.y - 7) === 1);
      state = ticked(state, 1);
    }
    expect(some(({ tile }) => tile.x > last)).toBe(true);
    expect(isLookedIn).toBe(true);
  });

  it('Search with Plans: one half covers the other, but where whoever may be there sees nobody yet, all go on', () => {
    const agents = [at(2, 4), at(2, 7), at(3, 5), at(3, 8)].map((tile) => ({ tile }));
    /** How many of the Agents go on in their first Plan, in a search for an Enemy that nobody sees, so far away. */
    const goingOn = (width: number): number => {
      const enemy = at(width - 3, 6);
      const map = walledIn(field(width, 12), enemy);
      const state = ticked(planned(map, agents, [{ tile: enemy }], { plainView: false }), 10);
      const jobs = state.tacticians.agents.plans.flatMap((plan) => plan.jobs);
      expect(jobs).toHaveLength(agents.length);
      return jobs.filter((job) => job.way.length > 1).length;
    };
    expect(goingOn(30)).toBeLessThan(agents.length);
    expect(goingOn(64)).toBe(agents.length);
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
      aiVersions: bothHave('planning'),
      aiParameters: { ...AI, planTeamSize: 2 },
    });
    // As if somebody had made a Fire before the first Plans were made, since the Agents are bold until then.
    const start = begun({ ...setup, shots: 1 });
    const { fireTeam } = combatant(start, A1);
    expect(start.tacticians.agents.plans.find((plan) => plan.fireTeam === fireTeam)?.kind).toBe('moveUp');
    expect(combatant(ticked(start, 1200), A1).tile.x).toBeGreaterThan(12);
  });

  it('Places: those of a Fire team stand further apart the farther plan_spacing reaches', () => {
    const agents = [at(6, 11), at(6, 12), at(7, 11), at(7, 12)].map((tile) => ({ tile }));
    const enemy = { tile: at(30, 12), setup: { invincible: true }, values: { facing: 'west' } } as const;
    /** The least distance between two of the Tiles of their Jobs. */
    const nearest = (planSpacing: number): number => {
      const { tacticians } = planned(field(36, 24), agents, [enemy], {
        aiParameters: { ...AI, planSpacing },
      });
      const tiles = tacticians.agents.plans.flatMap(({ jobs }) => jobs.map(({ tile }) => tile));
      return Math.min(
        ...tiles.flatMap((one, place) => tiles.slice(0, place).map((other) => apart(one, other))),
      );
    };
    expect(nearest(8)).toBeGreaterThan(nearest(0));
  });

  /** A fight with Plans on both sides, two Combatants behind cover each, after so many Ticks in which no shot hits. */
  const faced = (map: CombatMap, agents: readonly TilePosition[], enemies: readonly TilePosition[]) => {
    const placed = (tiles: readonly TilePosition[]): Placed[] => tiles.map((tile) => ({ tile }));
    const start = begun(
      scene(map, placed(agents), placed(enemies), SEED, CONTENT, {
        aiVersions: bothHave('planning'),
        aiParameters: { ...AI, planPatience: 400 },
      }),
    );
    return (ticks: number): TacticalCombatState => ticked(start, ticks);
  };

  it('Keeping to a Plan: two sides that watch each other from behind cover do not wait for each other for good', () => {
    let map = field(20, 34);
    for (let x = 4; x <= 15; x += 1) {
      for (const y of [8, 17, 26]) {
        map = withPiece(map, at(x, y), 'north', 'half_wall');
      }
    }
    const [agents, enemies] = [
      [at(6, 26), at(12, 26)],
      [at(7, 7), at(13, 7)],
    ] as const;
    const { combatants: later } = faced(map, agents, enemies)(2000);
    const went = later.map(({ tile }, place) => apart(tile, [...agents, ...enemies][place]!));
    expect(Math.max(...went)).toBeGreaterThan(5);
  });

  it('Forecast: until somebody has made a Fire the Agents wait for nobody, while the Enemies do', () => {
    // Two sides alike, each behind a row of Half walls, that see each other.
    let map = field(20, 29);
    for (let x = 3; x <= 16; x += 1) {
      map = withPiece(map, at(x, 4), 'south', 'half_wall');
      map = withPiece(map, at(x, 24), 'north', 'half_wall');
    }
    const placed = (tiles: readonly TilePosition[]): Placed[] => tiles.map((tile) => ({ tile }));
    const setup = scene(map, placed([at(5, 24), at(8, 24)]), placed([at(6, 4), at(9, 4)]), SEED, CONTENT, {
      aiVersions: bothHave('planning'),
    });
    /** How many go somewhere else by the first Plans of a side. */
    const going = (plans: readonly TacticalPlan[]): number =>
      plans.flatMap((plan) => plan.jobs).filter((job) => job.way.length > 1).length;
    const fresh = begun(setup);
    // The same fight, as if somebody had made a Fire before the first Plans were made.
    const fired = begun({ ...setup, shots: 1 });
    expect(going(fresh.tacticians.agents.plans)).toBe(2);
    expect(going(fresh.tacticians.enemies.plans)).toBe(0);
    expect(going(fired.tacticians.agents.plans)).toBe(0);
  });

  it('Places and Search: a Door with a Combatant right before it and another right behind it opens in the end', () => {
    let map = field(16, 16);
    for (let x = 0; x < map.width; x += 1) {
      map = withPiece(map, at(x, 8), 'north', x === 8 ? 'door' : 'wall');
    }
    const state = faced(map, [at(8, 8), at(4, 10)], [at(8, 7), at(12, 5)])(2000);
    expect(state.openDoors).toHaveLength(1);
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
        { aiVersions: bothHave('planning'), plainView: false, trace: true },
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
    expect((whole.trace ?? []).filter((entry) => entry.kind === 'plan').length).toBeGreaterThan(1);
    let parts = start;
    while (parts.stage !== 'ended') {
      parts = advanced(JSON.parse(JSON.stringify(parts)) as TacticalCombatState, 137);
    }
    expect(parts).toEqual(whole);
  });
});
