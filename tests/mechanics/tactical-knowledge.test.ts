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
import { cautionOf, decide, reactionOf } from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  exposures,
  tacticalShots,
  tacticians,
  tileScores,
  type TacticalContent,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { pictureOf, simOf, type Sim, type Unit } from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  TacticalAiRules,
  TacticalCombatState,
  TacticalCombatant,
  TacticalContact,
  TacticalOrderRequest,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { ratingOf } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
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

/** What the Tactical AI would decide for a Combatant, by what its side knows. */
function decisionOf(state: TacticalCombatState, id: string, content: TacticalContent) {
  const sim = simOf(state, content);
  const unit = sim.byId.get(id)!;
  return decide(pictureOf(sim, unit.c.side), unit);
}

function reactionFor(state: TacticalCombatState, id: string, content: TacticalContent) {
  const sim = simOf(state, content);
  const unit = sim.byId.get(id)!;
  return reactionOf(pictureOf(sim, unit.c.side), unit);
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

/** A state in which the other side has seen a Combatant and sees it no more, or sees it. */
const known = (state: TacticalCombatState, id: string, values: Partial<TacticalContact> = {}) =>
  withValues(state, id, { spottedBefore: true, contact: contactAt(combatant(state, id), values) });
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
              raised: !item.raised,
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
        [otherSide(side)]: { ...state.tacticians[otherSide(side)], pathfinder: null, lost: at(0, 0) },
      },
    };
  }

  /** Everything that the Tactical AI and the Tactician of a side come to by a state, and what its player is told. */
  function comesTo(state: TacticalCombatState, side: Side, content: TacticalContent) {
    const sim = simOf(state, content);
    const picture = pictureOf(sim, side);
    const own = ownOf(sim, side);
    const decided = own.map((unit) => decide(picture, unit));
    const reactions = own.map((unit) => reactionOf(picture, unit));
    const shots = own.map((unit) => tacticalShots(content, state, unit.c.id, unit.c.tile));
    const rating = ratingOf(picture, otherSide(side));
    command(sim);
    return {
      decided,
      reactions,
      shots,
      rating,
      tactician: sim.tacticians[side],
      tasks: own.map((unit) => [unit.c.task, unit.c.fireTeam, unit.c.boundFrom, unit.c.ai]),
    };
  }

  const content = contentWith({
    boundingOverwatchDistance: 12,
    unspottedWeight: 40,
    duckingThreat: 30,
    suppressedCaution: 100,
    suppressionValue: 3,
    stunWeight: 50,
    foresightWeight: 50,
    seenStepWeight: 50,
    shelterBonus: 10,
    fieldOfFireWeight: 20,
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

  it('neither its decisions, its Reactions, nor what its Tactician settles, whatever it is, has, and does', () => {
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
          decisions += real.decided.length;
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
        const traced = (from: TacticalCombatState) =>
          (after({ ...from, trace: [], traceDue: {} }, TICK, MISSES, content).trace ?? []).filter(
            (entry) => entry.kind === 'decision' && entry.side === side,
          );
        const real = traced(state);
        given += real.length;
        expect(traced(disguised(state, side, turn))).toEqual(real);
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
    expect(tacticians(content, state)).toMatchObject([
      { side: 'agents', search: at(10, 1), nearest: null },
      {},
    ]);
    // Once the Combatant looks at that Tile, the next one is another that it has not had in sight.
    const looking = after(
      withValues(state, A1, { tile: at(7, 1), facing: 'east', taskTile: at(7, 1) }),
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

  it('the opponent it stands for does nothing: no Exposure, no Tactical order that names it, and nothing to shoot at', () => {
    const state = begun(
      scene(
        field(),
        [{ tile: at(5, 1), values: { facing: 'east', kneeling: true, raised: true } }],
        [{ tile: at(11, 7) }],
        SEED,
        content,
        {
          ...HIDING,
          detectionParameters: BLIND,
        },
      ),
      content,
    );
    expect(searchOf(state)).not.toBeNull();
    const scores = tileScores(content, state, A1);
    expect('tiles' in scores && scores.tiles.every((tile) => tile.exposure === 0)).toBe(true);
    expect('tiles' in scores && scores.tiles.some((tile) => tile.offence > 0)).toBe(true);
    expect(exposures(content, state)).toMatchObject([{ combatant: A1, exposure: 0 }, {}]);
    expect(reactionFor(state, A1, content)).toBeNull();
    const { order } = decisionOf(state, A1, content);
    expect(order === null || order.kind === 'goTo' || order.kind === 'face').toBe(true);
  });

  it('a Fire team looks every way: the first toward the Search Tile, the second 45° to the right, the third 45° to the left, the fourth behind', () => {
    // Four of one Fire team that hold the Tiles they stand on, and Walls with a Doorway in row 1 that hide the Search
    // Tile due east of them from them.
    const holding = contentWith({ holdRadius: 0 });
    const state = begun(
      scene(
        walled(5),
        [1, 2, 3, 4].map((x) => ({ tile: at(x, 4) })),
        [{ tile: at(11, 7) }],
        SEED,
        holding,
        HIDING,
      ),
      holding,
    );
    const stay = applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' }, holding);
    const { search } = stay.tacticians.agents;
    const kept: TacticalCombatState = {
      ...stay,
      combatants: stay.combatants.map((item) => ({ ...item, fireTeam: 0 })),
      tacticians: {
        ...stay.tacticians,
        agents: { ...stay.tacticians.agents, search: { ...search!, tile: at(10, 4) } },
      },
    };
    const facings = ['agents-1', 'agents-2', 'agents-3', 'agents-4'].map((id) => {
      const { order } = decisionOf(kept, id, holding);
      return order?.kind === 'face' ? order.facing : null;
    });
    expect(facings).toEqual(['east', 'southEast', 'northEast', 'west']);
  });
});

describe('TAI: how much what a side knows only in part counts for', () => {
  const READY = { kneeling: false, raised: true } as const;

  it('unspotted_weight: the Offence against an opponent that is not Spotted counts that share of the Damage rate', () => {
    const content = contentWith({ unspottedWeight: 40 });
    const state = byHand(
      field(),
      [{ tile: at(1, 3), values: { facing: 'east' } }],
      [{ tile: at(9, 3) }],
      content,
    );
    const offence = (of: TacticalCombatState): number => {
      const scores = tileScores(content, of, A1);
      if (!('tiles' in scores)) {
        throw new Error('No Tile scores.');
      }
      return scores.tiles.find((tile) => tile.tile.x === 1 && tile.tile.y === 3)!.offence;
    };
    const full = offence(spotted(state, E1));
    expect(full).toBeGreaterThan(0);
    expect(offence(known(state, E1))).toBe(Math.floor((full * 40) / 100));
  });

  it('ducking_threat: the Damage rates of an opponent that its Contact shows Ducking count that share in an Exposure', () => {
    const content = contentWith({ duckingThreat: 30 });
    const state = spotted(
      byHand(
        field(),
        [{ tile: at(1, 3) }],
        [{ tile: at(9, 3), values: { facing: 'west', ...READY } }],
        content,
      ),
      E1,
    );
    const exposureOf = (of: TacticalCombatState): number => {
      const all = exposures(content, of);
      if (!Array.isArray(all)) {
        throw new Error('No Exposures.');
      }
      return (all as { combatant: string; exposure: number }[]).find((item) => item.combatant === A1)!
        .exposure;
    };
    const full = exposureOf(state);
    expect(full).toBeGreaterThan(0);
    const down = withValues(state, E1, { ducking: true, suppressionHundredths: 6000 });
    expect(exposureOf(down)).toBe(Math.floor((full * 30) / 100));
  });

  it('suppressed_caution, the worked example: a Caution of 0.91 is one of 1.27 with a Suppression of 40', () => {
    const state = byHand(field(), [{ tile: at(1, 3) }], [{ tile: at(9, 3) }]);
    const sim = simOf(withValues(state, A1, { healthHundredths: 2400 }), contentWith());
    const unit = sim.byId.get(A1)!;
    const ai = { ...AI, caution: 100, woundedCaution: 150, suppressedCaution: 100, advanceCaution: 70 };
    expect(cautionOf(ai, unit)).toBe(91);
    unit.c.suppressionHundredths = 4000;
    expect(cautionOf(ai, unit)).toBe(127);
  });

  it('suppression_value: a shot that its Hit chance does not make worth it may be worth the Suppression it brings', () => {
    // One of the others of its side stands right before the target, where it is likelier hit than the target is.
    const state = spotted(
      byHand(
        field(),
        [
          { tile: at(1, 3), values: { facing: 'east', kneeling: true, raised: true } },
          { tile: at(8, 3), values: { facing: 'east' } },
        ],
        [{ tile: at(9, 3), values: { facing: 'west' } }],
      ),
      E1,
    );
    const content = contentWith();
    expect(reactionFor(state, A1, content)?.kind).not.toBe('shoot');
    expect(reactionFor(withAi(state, { suppressionValue: 1000 }), A1, content)).toMatchObject({
      kind: 'shoot',
      target: E1,
    });
    const alone = withValues(state, A2, { tile: at(1, 4) });
    expect(reactionFor(alone, A1, content)).toMatchObject({ kind: 'shoot', target: E1 });
  });

  it('a Reaction shoots at the nearest opponent that is Spotted before a nearer one that is not', () => {
    const content = contentWith();
    const state = byHand(
      field(),
      [{ tile: at(1, 3), values: { facing: 'east', raised: true } }],
      [
        { tile: at(6, 2), values: { facing: 'west' } },
        { tile: at(9, 5), values: { facing: 'west' } },
      ],
      content,
    );
    const both = known(spotted(state, 'enemies-2'), E1);
    expect(reactionFor(both, A1, content)).toMatchObject({ kind: 'shoot', target: 'enemies-2' });
    expect(reactionFor(spotted(both, E1), A1, content)).toMatchObject({ kind: 'shoot', target: E1 });
    expect(reactionFor(known(state, E1), A1, content)).toMatchObject({ kind: 'shoot', target: E1 });
  });
});

describe('TAI: Strike, stun_weight, and the Attribute factor of the reflexes', () => {
  const besides: readonly [readonly Placed[], readonly Placed[]] = [
    [{ tile: at(5, 3), values: { facing: 'east', kneeling: true, raised: true } }],
    [{ tile: at(6, 3), values: { facing: 'west' } }],
  ];

  it('a Combatant beside an opponent strikes where that is worth more than every shot, and always while it is Ducking', () => {
    const content = contentWith();
    const state = spotted(byHand(field(), besides[0], besides[1], content), E1);
    // A shot at one beside it nearly always hits: it is worth more than a Blow with a Strike chance of 0.5.
    expect(reactionFor(state, A1, content)).toMatchObject({ kind: 'shoot' });
    const ducking = withValues(state, A1, { ducking: true, suppressionHundredths: 6000 });
    expect(reactionFor(ducking, A1, content)).toEqual({ kind: 'strike', target: E1 });
    const holding = withAi(withValues(ducking, A1, { task: 'holding', taskTile: at(5, 3) }), {
      holdRadius: 0,
    });
    expect(decisionOf(holding, A1, content).order).toEqual({ kind: 'strike', target: E1 });
    // From behind it hits for certain, and with a stun_weight of 1 its Stun of 20 counts in full: 6 health in each Time
    // Unit, where a Burst that hits with every shot is worth 5.26.
    const behind = withAi(withValues(state, E1, { facing: 'east' }), { stunWeight: 100 });
    expect(reactionFor(behind, A1, content)).toEqual({ kind: 'strike', target: E1 });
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
            values: { facing: 'east', kneeling: true, raised: true },
          },
        ],
        [{ tile: at(6, 3), values: { facing: 'west' } }],
        content,
      ),
      E1,
    );
    const holding = withAi(withValues(state, A1, { task: 'holding', taskTile: at(0, 3) }), { holdRadius: 0 });
    expect(decisionOf(holding, A1, content).order).toMatchObject({ kind: 'shoot' });
    // A Stun of 30 at a stun_weight of 10 is worth 300 health.
    expect(decisionOf(withAi(holding, { stunWeight: 1000 }), A1, content).order).toMatchObject({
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
      const { order } = decisionOf(
        withValues(spotted(state, E1), A1, { task: 'holding', taskTile: at(1, 3) }),
        A1,
        content,
      );
      return order?.kind === 'bomb' ? order.tile : null;
    };
    expect(thrownAt(at(11, 7))).toEqual(at(6, 3));
    const beside = thrownAt(at(6, 7));
    expect(beside === null || beside.y < 3).toBe(true);
  });

  it('a Reaction falls due after reaction_delay divided by the Attribute factor of the reflexes, rounded up', () => {
    const due = (reflexes: number): number => {
      const state = byHand(
        field(),
        [{ tile: at(1, 3), setup: { attributes: { reflexes } }, values: { facing: 'east', kneeling: true } }],
        [{ tile: at(9, 3), values: { facing: 'west', raised: true } }],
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
      values: { facing: 'southWest', raised: true, kneeling: true },
    }));
    const defenders: Placed[] = rows.map((y) => ({
      tile: at(20, y),
      setup: { effectiveArmor: 100_000 },
      values: { facing: 'west', kneeling: true, raised: true },
    }));
    const LEAD = 300;
    const PART = 5;
    const lostBy = (covered: boolean, previousShotSuppression: number, seed: string): number => {
      const content: TacticalContent = { ...contentWith(), strain: { ...STRAIN, previousShotSuppression } };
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
    const sum = (covered: boolean, pressing = STRAIN.previousShotSuppression): number =>
      ['cover-1', 'cover-2'].reduce((all, seed) => all + lostBy(covered, pressing, seed), 0);
    const covered = sum(true);
    expect(sum(false)).toBeGreaterThan(2 * covered + 2000);
    expect(sum(true, 0)).toBeGreaterThan(2 * covered + 2000);
  });
});
