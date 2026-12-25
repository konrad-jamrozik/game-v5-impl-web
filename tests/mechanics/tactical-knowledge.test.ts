/**
 * Tests of TAI where a side does not know everything: that nothing it does not know changes what its Tactical AI
 * decides, how it searches, and how much what it knows only in part, what is held down, and what is stunned count for.
 *
 * Every number the Tactical AI decides with is a Retunable value, so the tests set them as Fixture values and derive
 * each expected value from the rule. Nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { FACINGS } from '../../src/engine/mechanics/combat-v2/geometry.ts';
import { tileIndex } from '../../src/engine/mechanics/combat-v2/ground.ts';
import {
  allTiles,
  otherSide,
  tileObjectAt,
  type CombatMap,
  type Side,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/combat-v2/shots.ts';
import { fightingOrder } from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import { tacticalShots, type TacticalContent } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import {
  opponentsOf,
  pictureOf,
  simOf,
  type Sim,
  type Unit,
} from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  TacticalAiRules,
  TacticalCombatState,
  TacticalCombatant,
  TacticalContact,
  TacticalOrderRequest,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { ratingOf } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
import { orderOfJob } from '../../src/engine/mechanics/combat-v2/plan-side.ts';
import { command } from '../../src/engine/mechanics/combat-v2/tactician.ts';
import {
  AI,
  CONTENT,
  DETECTION,
  RULES,
  SEED,
  STRAIN,
  TEST_FRAG,
  TEST_RIFLE,
  after,
  applied,
  at,
  begun,
  combatant,
  combatants,
  face,
  field,
  firesOf,
  fixedShots,
  gameMapOfPieces,
  goTo,
  layout,
  ordered,
  scene,
  shootAt,
  startedWith,
  walled,
  withPiece,
  withValues,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';

const SIDES: readonly Side[] = ['agents', 'enemies'];

const MISSES = fixedShots(false);

/** The content of the tests, with the strain of the worked examples and other values of the Tactical AI. */
const contentWith = (ai: Partial<TacticalAiRules> = {}): TacticalContent => ({
  ...CONTENT,
  strain: STRAIN,
  ai: { ...AI, ...ai },
});

const HIDING = { plainView: false } as const;

/** A fight that is not in Plain view in which no Tactical AI decides. */
const byHand = (
  map: CombatMap,
  agents: readonly Placed[],
  enemies: readonly Placed[],
  content = contentWith(),
): TacticalCombatState => {
  const state = applied(scene(map, agents, enemies, SEED, content, HIDING), { kind: 'begin' }, content);
  return SIDES.reduce(
    (now, side) => applied(now, { kind: 'setTacticalAi', side, on: false }, content),
    state,
  );
};

const ownOf = (sim: Sim, side: Side): Unit[] => sim.units.filter((unit) => unit.able && unit.c.side === side);

/** The Strike, the Shoot, or the Use explosive that the Tactical AI would give a Combatant where it stands, by what its side knows. */
function orderFor(state: TacticalCombatState, id: string, content: TacticalContent) {
  const sim = simOf(state, content);
  const unit = sim.byId.get(id)!;
  return fightingOrder(pictureOf(sim, unit.c.side), unit, opponentsOf(sim, unit.c.side));
}

/** A state whose Tactical AI decides by other values. */
const withAi = (state: TacticalCombatState, values: Partial<TacticalAiRules>): TacticalCombatState => ({
  ...state,
  ai: { ...state.ai, ...values },
});

/** Values with which no Detection roll at more than 3 Tiles succeeds. */
const BLIND = { ...DETECTION, certainDistance: 1, distanceFade: 100 };

/** A Contact as a side keeps it once it has lost sight of a Combatant. */
const contactAt = (item: TacticalCombatant, values: Partial<TacticalContact> = {}): TacticalContact => ({
  tile: item.tile,
  facing: item.facing,
  kneeling: item.kneeling,
  lean: item.lean,
  ducking: false,
  healthHundredths: item.healthHundredths,
  currentArmor: item.currentArmor,
  at: 0,
  by: 'saw',
  lookedBy: [],
  ...values,
});

/** A state in which the other side sees a Combatant. */
const spotted = (state: TacticalCombatState, id: string) =>
  withValues(state, id, { spotted: true, spottedBefore: true, contact: null });

describe('TCOMBAT and TAI: a Combatant of which a side has no Contact changes nothing that it decides', () => {
  /** The same state, in which everything that a side does not know of the Combatants of the other is something else. */
  function disguised(state: TacticalCombatState, side: Side, turn: number, all = false): TacticalCombatState {
    const free = allTiles(state.map).filter(
      (tile) =>
        tileObjectAt(layout(state.map), tile) === null &&
        !state.combatants.some((item) => item.tile.x === tile.x && item.tile.y === tile.y),
    );
    return {
      ...state,
      combatants: state.combatants.map((item, place) =>
        item.side === side || item.condition !== 'ableToFight' || (item.spotted && !all)
          ? item
          : {
              ...item,
              tile: free[(turn * 31 + place * 57) % free.length]!,
              facing: FACINGS[(FACINGS.indexOf(item.facing) + 3) % 8]!,
              kneeling: !item.kneeling,
              lean: null,
              healthHundredths: Math.max(1500, item.healthHundredths - 900),
              currentArmor: 0,
              carry: item.carry === 'raised' ? 'lowered' : 'raised',
              settled: null,
              action: null,
              order: null,
              explosives: {},
              overlookedBy: [],
              energyHundredths: 0,
              winded: true,
              suppressionHundredths: 9000,
              ducking: true,
              moraleHundredths: 100,
              stunHundredths: 700,
              lastStep: null,
              stance: 'fallBack',
              task: 'fallingBack',
            },
      ),
      tacticians: {
        ...state.tacticians,
        [otherSide(side)]: { ...state.tacticians[otherSide(side)], lost: at(0, 0) },
      },
    };
  }

  /** Everything that the Tactical AI and the Tactician of a side come to by a state, and what its player is told. */
  function comesTo(state: TacticalCombatState, side: Side, content: TacticalContent) {
    const sim = simOf(state, content);
    const picture = pictureOf(sim, side);
    const own = ownOf(sim, side);
    const foes = opponentsOf(sim, side);
    const fights = own.map((unit) => fightingOrder(picture, unit, foes));
    const shots = own.map((unit) => tacticalShots(content, state, unit.c.id, unit.c.tile));
    const rating = ratingOf(picture, otherSide(side));
    command(sim);
    return {
      fights,
      jobs: own.map((unit) => orderOfJob(picture, unit)),
      shots,
      rating,
      tactician: sim.tacticians[side],
      tasks: own.map((unit) => [unit.c.task, unit.c.fireTeam, unit.c.ai]),
    };
  }

  const content = contentWith({
    unspottedWeight: 40,
    suppressionValue: 3,
    stunWeight: 50,
    leastExplosiveTokens: 2,
  });
  const fighters = (count: number) => combatants(count, { explosives: { [TEST_FRAG.id]: 1 } });

  /** States of a fight that both Tactical AIs play, at times that lie some way apart. */
  function statesOf(map: CombatMap, seed: string): TacticalCombatState[] {
    const states: TacticalCombatState[] = [];
    let state = begun(startedWith(map, fighters(4), fighters(4), seed, content, HIDING), content);
    for (let count = 0; count < 12 && state.stage === 'fight'; count += 1) {
      states.push(state);
      state = after(state, 133, undefined, content);
    }
    return states;
  }

  it('neither its decisions nor what its Tactician settles, whatever it is, has, and does', () => {
    let hiddenOnes = 0;
    let decisions = 0;
    let differs = 0;
    for (const [map, seed] of [
      [gameMapOfPieces(), 'knowledge-1'],
      [walled(5), 'knowledge-2'],
    ] as const) {
      statesOf(map, seed).forEach((state, turn) => {
        for (const side of SIDES) {
          const others = state.combatants.filter(
            (item) => item.side !== side && item.condition === 'ableToFight',
          );
          hiddenOnes += others.filter((item) => !item.spotted).length;
          const real = comesTo(state, side, content);
          decisions += real.jobs.length;
          expect(comesTo(disguised(state, side, turn), side, content)).toEqual(real);
          // The same change of those it knows of is one that its Tactical AI does answer.
          const seenToo = comesTo(disguised(state, side, turn, true), side, content);
          differs += JSON.stringify(seenToo) === JSON.stringify(real) ? 0 : 1;
        }
      });
    }
    expect(hiddenOnes).toBeGreaterThan(20);
    expect(decisions).toBeGreaterThan(60);
    expect(differs).toBeGreaterThan(3);
  });

  it('and neither do the Tactical orders that a Tick gives', () => {
    let given = 0;
    statesOf(gameMapOfPieces(), 'knowledge-3').forEach((state, turn) => {
      for (const side of SIDES) {
        const ordersOf = (from: TacticalCombatState) =>
          after(from, TICK, MISSES, content)
            .combatants.filter((item) => item.side === side)
            .map((item) => item.order);
        const real = ordersOf(state);
        given += real.filter((order) => order !== null).length;
        expect(ordersOf(disguised(state, side, turn))).toEqual(real);
      }
    });
    expect(given).toBeGreaterThan(1);
  });
});

describe('TAI: Search', () => {
  const content = contentWith();
  const searchOf = (state: TacticalCombatState, side: Side = 'agents') => state.tacticians[side].search;

  it('starts at the Tile of the Starting area of the other side nearest to its middle, and goes on to the nearest Tile not yet in sight', () => {
    // The Walls hide the Enemies' Starting area, and the only way to it is the Doorway in row 1.
    const state = begun(
      scene(walled(5), [{ tile: at(1, 3) }], [{ tile: at(11, 7) }], SEED, content, {
        ...HIDING,
        detectionParameters: BLIND,
      }),
      content,
    );
    // The middle of columns 10 and 11 of rows 0 to 3: of the four Tiles around it the northernmost and westernmost.
    expect(searchOf(state)).toMatchObject({ from: at(10, 1), tile: at(10, 1) });
    // Once the Combatant looks at that Tile, the next one is another that it has not had in sight.
    const looking = after(
      ordered(withValues(state, A1, { tile: at(7, 1), facing: 'east' }), A1, face('east', true)),
      TIME_UNIT,
      MISSES,
      content,
    );
    const next = searchOf(looking)!;
    expect(next.from).toEqual(at(10, 1));
    expect(next.tile).not.toEqual(at(10, 1));
    const seen = (tile: { x: number; y: number }): boolean => {
      const index = tileIndex(simOf(looking, content).ground, tile);
      return ((Number.parseInt(next.seen[index >> 2]!, 16) >> (3 - (index & 3))) & 1) === 1;
    };
    expect(seen(at(10, 1))).toBe(true);
    expect(seen(next.tile)).toBe(false);
  });

  it('starts at the Tile of the Contact that ended last, and ends with a Contact or with the Tactical AI turned off', () => {
    const state = begun(
      scene(
        field(),
        [{ tile: at(1, 3) }],
        [{ tile: at(11, 7), values: { facing: 'south' } }],
        SEED,
        content,
        {
          ...HIDING,
          detectionParameters: { ...BLIND, contactTime: 100 },
        },
      ),
      content,
    );
    const heard = after(
      withValues(state, E1, {
        spottedBefore: true,
        contact: contactAt(combatant(state, E1), { tile: at(8, 5) }),
      }),
      TICK,
      MISSES,
      content,
    );
    expect(searchOf(heard)).toBeNull();
    const lost = after(heard, 100 - TICK, MISSES, content);
    expect(combatant(lost, E1).contact).toBeNull();
    expect(searchOf(lost)).toMatchObject({ from: at(8, 5), tile: at(8, 5) });
    const off = applied(lost, { kind: 'setTacticalAi', side: 'agents', on: false }, content);
    expect(searchOf(off)).toBeNull();
  });
});

describe('TAI: how much what a side knows only in part counts for', () => {
  it('suppression_value: a shot that its Hit chance does not make worth it may be worth the Suppression it brings', () => {
    // One of the others of its side stands right before the target, where it is likelier hit than the target is.
    const state = spotted(
      byHand(
        field(),
        [
          { tile: at(1, 3), values: { facing: 'east', kneeling: true, carry: 'raised' } },
          { tile: at(8, 3), values: { facing: 'east' } },
        ],
        [{ tile: at(9, 3), values: { facing: 'west' } }],
      ),
      E1,
    );
    const content = contentWith();
    expect(orderFor(state, A1, content)?.kind).not.toBe('shoot');
    expect(orderFor(withAi(state, { suppressionValue: 1000 }), A1, content)).toMatchObject({
      kind: 'shoot',
      target: E1,
    });
    const alone = withValues(state, A2, { tile: at(1, 4) });
    expect(orderFor(alone, A1, content)).toMatchObject({ kind: 'shoot', target: E1 });
  });
});

describe('TAI: Strike, stun_weight, and the Attribute factor of the reflexes', () => {
  const besides: readonly [readonly Placed[], readonly Placed[]] = [
    [{ tile: at(5, 3), values: { facing: 'east', kneeling: true, carry: 'raised' } }],
    [{ tile: at(6, 3), values: { facing: 'west' } }],
  ];

  it('a Combatant beside an opponent strikes where that is worth more than every shot, and always while it is Ducking', () => {
    const content = contentWith();
    const state = spotted(byHand(field(), besides[0], besides[1], content), E1);
    // A shot at one beside it nearly always hits: it is worth more than a Blow with a Strike chance of 0.5.
    expect(orderFor(state, A1, content)).toMatchObject({ kind: 'shoot' });
    const ducking = withValues(state, A1, { ducking: true, suppressionHundredths: 6000 });
    expect(orderFor(ducking, A1, content)).toEqual({ kind: 'strike', target: E1 });
    const holding = withAi(withValues(ducking, A1, { task: 'holding' }), {
      holdRadius: 0,
    });
    expect(orderFor(holding, A1, content)).toEqual({ kind: 'strike', target: E1 });
    // From behind it hits for certain, and with a stun_weight of 1 its Stun of 20 counts in full: 6 health in each Time
    // Unit, where a Burst that hits with every shot is worth 5.26.
    const behind = withAi(withValues(state, E1, { facing: 'east' }), { stunWeight: 100 });
    expect(orderFor(behind, A1, content)).toEqual({ kind: 'strike', target: E1 });
  });

  it('stun_weight: a Blast that only stuns is worth what its Stun counts for', () => {
    const flash = { ...TEST_FRAG, id: 'test_stun', damage: 0, stun: 30, breachRadius: 0 };
    const content: TacticalContent = { ...contentWith({ leastExplosiveTokens: 1 }), explosives: [flash] };
    const state = spotted(
      byHand(
        field(),
        [
          {
            tile: at(0, 3),
            setup: { explosives: { test_stun: 1 } },
            values: { facing: 'east', kneeling: true, carry: 'raised' },
          },
        ],
        [{ tile: at(6, 3), values: { facing: 'west' } }],
        content,
      ),
      E1,
    );
    const holding = withAi(withValues(state, A1, { task: 'holding' }), { holdRadius: 0 });
    expect(orderFor(holding, A1, content)).toMatchObject({ kind: 'shoot' });
    // A Stun of 30 at a stun_weight of 10 is worth 300 health.
    expect(orderFor(withAi(holding, { stunWeight: 1000 }), A1, content)).toMatchObject({
      kind: 'bomb',
      explosive: 'test_stun',
    });
  });

  it('a throw that could come down near one of its side is not weighed', () => {
    const content: TacticalContent = {
      ...contentWith({ leastExplosiveTokens: 1, holdRadius: 0 }),
      rules: { ...RULES, throwScatter: 20 },
    };
    // Its Blast reaches 3.5 Tiles, and a throw of 5 Tiles strays up to 1 Tile, so no Tile less than 4.5 Tiles from the
    // other Agent is thrown at: not that of the Enemy, 4 Tiles from it, nor one beside it nearer to the other Agent.
    const thrownAt = (tile: { x: number; y: number }) => {
      const state = byHand(
        field(),
        [
          {
            tile: at(1, 3),
            setup: { explosives: { [TEST_FRAG.id]: 1 } },
            values: { facing: 'east', kneeling: true },
          },
          { tile },
        ],
        [
          {
            tile: at(6, 3),
            setup: { attributes: { health: 900 } },
            values: { facing: 'west' },
          },
        ],
        content,
      );
      const order = orderFor(spotted(state, E1), A1, content);
      return order?.kind === 'bomb' ? order.tile : null;
    };
    expect(thrownAt(at(11, 7))).toEqual(at(6, 3));
    const beside = thrownAt(at(6, 7));
    expect(beside === null || beside.y < 3).toBe(true);
  });

  it('a decision falls due after reaction_delay divided by the Attribute factor of the reflexes, rounded up', () => {
    const due = (reflexes: number): number => {
      const state = byHand(
        field(),
        [{ tile: at(1, 3), setup: { attributes: { reflexes } }, values: { facing: 'east', kneeling: true } }],
        [{ tile: at(9, 3), values: { facing: 'west', carry: 'raised' } }],
      );
      const mine = applied(
        spotted(state, E1),
        { kind: 'setTacticalAi', side: 'agents', on: true },
        contentWith(),
      );
      const aiming = ordered(
        withValues(spotted(mine, A1), A1, { ai: { decided: 0, decideAt: null, reactAt: null } }),
        E1,
        shootAt(A1),
      );
      const fired = after(aiming, TEST_RIFLE.aimHalfTime + TICK, MISSES, contentWith());
      expect(firesOf(fired)).toHaveLength(1);
      return combatant(fired, A1).ai.reactAt! - fired.time;
    };
    // Its shooter is in front of it, so the delay is reaction_delay: 20, 20 / 1.5, and 20 / 0.5.
    expect(due(100)).toBe(AI.reactionDelay);
    expect(due(225)).toBe(Math.ceil(AI.reactionDelay / 1.5));
    expect(due(25)).toBe(2 * AI.reactionDelay);
  });
});

describe('TSTRAIN and TAI: fire that frightens', () => {
  it('the same assault over open ground loses far more health without the fire that covers it, and where that fire does not press on anyone', () => {
    // Three Enemies in armor that no shot gets through kneel behind Half-walls. Three Agents wait out of their sight and
    // then run across the open ground toward them. Three more, whom nothing holds down, may shoot at the Enemies from
    // their flank, where the others do not cross the way of their shots.
    let map = field(24, 16);
    const rows = [6, 8, 10];
    for (const y of rows) {
      map = withPiece(withPiece(map, at(20, y), 'west', 'half_wall'), at(5, y), 'east', 'wall');
    }
    const assault: Placed[] = rows.map((y) => ({
      tile: at(5, y),
      setup: { attributes: { health: 1000 } },
      values: { facing: 'east' },
    }));
    const support: Placed[] = [21, 22, 23].map((x) => ({
      tile: at(x, 1),
      setup: { invincible: true },
      values: { facing: 'southWest', carry: 'raised', kneeling: true },
    }));
    const defenders: Placed[] = rows.map((y) => ({
      tile: at(20, y),
      setup: { effectiveArmor: 100_000 },
      values: { facing: 'west', kneeling: true, carry: 'raised' },
    }));
    const LEAD = 300;
    const PART = 5;
    const lostBy = (covered: boolean, shotSuppression: number, seed: string): number => {
      const content: TacticalContent = { ...contentWith(), strain: { ...STRAIN, shotSuppression } };
      const order = (now: TacticalCombatState, id: string, request: TacticalOrderRequest) =>
        applied(now, { kind: 'order', combatant: id, order: request }, content);
      let state = applied(
        scene(map, [...assault, ...support], defenders, seed, content),
        { kind: 'begin' },
        content,
      );
      state = applied(state, { kind: 'setTacticalAi', side: 'agents', on: false }, content);
      state = applied(state, { kind: 'setStance', side: 'enemies', stance: 'holdPosition' }, content);
      for (let passed = 0; passed < LEAD + 400; passed += PART) {
        rows.forEach((y, place) => {
          if (passed === LEAD) {
            state = order(state, `agents-${place + 1}`, goTo(at(16, y), 'sprint'));
          }
          if (covered && combatant(state, `agents-${place + 4}`).order === null) {
            state = order(state, `agents-${place + 4}`, shootAt(`enemies-${place + 1}`, 'burst'));
          }
        });
        state = after(state, PART, undefined, content);
      }
      return state.combatants.slice(0, 3).reduce((sum, item) => sum + 100_000 - item.healthHundredths, 0);
    };
    const sum = (covered: boolean, pressing = STRAIN.shotSuppression): number =>
      ['cover-1', 'cover-2'].reduce((all, seed) => all + lostBy(covered, pressing, seed), 0);
    const covered = sum(true);
    expect(sum(false)).toBeGreaterThan(2 * covered + 2000);
    expect(sum(true, 0)).toBeGreaterThan(2 * covered + 2000);
  });
});
