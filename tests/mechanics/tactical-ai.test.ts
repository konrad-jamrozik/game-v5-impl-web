/**
 * Tests of TAI: Stance, Damage rate, the Tactical order of a decision, Decisions, Masked opponents, Held Fire, the retreat of the Agents' side, and whole Tactical combats that the
 * Tactical AI plays.
 *
 * Every number the Tactical AI decides with is a Retunable value, so the tests set them as Fixture values, those of
 * the worked examples of the specification, and derive each expected value from the rule. A whole Tactical combat is
 * played only to see that it ends and how its Combatants walk; nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { retreatedCheckHolds } from '../../src/engine/mechanics/combat/combat.ts';
import type { WeaponCarry } from '../../src/engine/mechanics/combat-v2/bodies.ts';
import { estimateOf, openChance, spreadPlace } from '../../src/engine/mechanics/combat-v2/estimate.ts';
import { hitChanceOf } from '../../src/engine/mechanics/combat-v2/fire.ts';
import { postureIndex, tileIndex } from '../../src/engine/mechanics/combat-v2/ground.ts';
import {
  DIRECTIONS,
  allTiles,
  startingAreaAt,
  type CombatMap,
  type Direction,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  PLAIN_SHOT,
  TICK,
  TIME_UNIT,
  aimTime,
  carryOfShot,
  carryTime,
  fireSpreads,
  isFromHip,
  shotTime,
  type ShotType,
  type WeaponHandling,
} from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  damageRate,
  damageRateOf,
  inTheWayOf,
  isMaskedBy,
  fightingOrder,
  type CombatantExposure,
  type ShotPlan,
} from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  exposures,
  tacticalPath,
  type TacticalContent,
  type TacticalPath,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import {
  inFrontOf,
  lineOfFire,
  opponentsOf,
  pictureOf,
  simOf,
  type Sim,
  type Unit,
} from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  Stance,
  TacticalAiRules,
  TacticalCombatState,
  TacticalInput,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { ratingOf } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
import { q, ratio } from '../../src/kernel/index.ts';
import { gdrs } from '../helpers/game.ts';
import {
  AI,
  CONTENT,
  RULES,
  TEST_CARBINE,
  TEST_RIFLE,
  after,
  applied,
  at,
  begun,
  begunByHand,
  combatant,
  combatants,
  field,
  firesOf,
  fixedShots,
  goTo,
  ordered,
  rejected,
  scene,
  shootAt,
  standing,
  started,
  gameMapOfPieces,
  startedWith,
  walled,
  withValues,
  layout,
  withObject,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

const MISSES = fixedShots(false);

/** When the first Snap shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + aimTime(RULES, TEST_RIFLE, 'snapShot') + TICK;

const ENEMIES_BY_HAND = { kind: 'setTacticalAi', side: 'enemies', on: false } as const;

/** The places, among the bodies a Combatant may have, of the one that neither kneels nor leans, and of the Kneeling one with no Lean. */
const UPRIGHT = postureIndex({ kneeling: false, lean: null });
const KNEELING = postureIndex({ kneeling: true, lean: null });

/** The place of the Kneeling body with a Lean. */
const leaning = (lean: Direction): number => postureIndex({ kneeling: true, lean });

/** What a Combatant that kneels with its weapon raised has. */
const READY = { kneeling: true, carry: 'raised' } as const;

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** A fight in which a Set Stance input gave the first Agent a Stance. */
const withStance = (state: TacticalCombatState, stance: Stance, id = A1): TacticalCombatState =>
  applied(state, { kind: 'setStance', combatant: id, stance });

const unitOf = (sim: Sim, id: string): Unit => sim.byId.get(id)!;

/** The Strike, the Shoot, or the Use explosive that the Tactical AI would give a Combatant where it stands. */
function decisionOf(state: TacticalCombatState, id: string, content: TacticalContent = CONTENT) {
  const sim = simOf(state, content);
  const unit = sim.byId.get(id)!;
  return { order: fightingOrder(pictureOf(sim, unit.c.side), unit, opponentsOf(sim, unit.c.side)) };
}

/**
 * A scene as a fight with other values of the Tactical AI than the Fixture values, in which no Tactical AI decides,
 * with the content that holds those values.
 */
function byHandWith(
  placed: TacticalCombatState,
  values: Partial<TacticalAiRules>,
): { readonly state: TacticalCombatState; readonly content: TacticalContent } {
  const content: TacticalContent = { ...CONTENT, ai: { ...AI, ...values } };
  const inputs: TacticalInput[] = [
    { kind: 'begin' },
    { kind: 'setTacticalAi', side: 'agents', on: false },
    { kind: 'setTacticalAi', side: 'enemies', on: false },
  ];
  const state = inputs.reduce((now, input) => applied(now, input, content), { ...placed, ai: content.ai });
  return { state, content };
}

/** The Spread of each Fire of a Shot type, for a shot of a Combatant that starts anew and that nothing disturbs. */
const undisturbed = (unit: Unit, shotType: ShotType, kneeling: boolean): number[] =>
  fireSpreads(RULES, unit.c.handling, shotType, {
    ...PLAIN_SHOT,
    accuracy: unit.factors.shootingAccuracy,
    kneeling,
    settled: null,
    lastStep: null,
  });

/**
 * The Damage rate by its formula, in hundredths, of a Combatant on a Tile with a body against a Combatant on another
 * Tile with a body: the greatest that a Shot type of its Weapon handling gives, by the Estimated Hit chance of each of
 * its Fires, Round down(Open Hit chance × shown share).
 */
function rateOf(sim: Sim, shooter: Unit, from: number, fromBody: number, to: number, toBody: number): number {
  const { table, length, shown } = estimateOf(
    sim.ground,
    from,
    fromBody,
    to,
    toBody,
    'shooter',
    shooter.sightRange,
  );
  const { handling, weaponDamage } = shooter.c;
  return Math.max(
    ...handling.shotTypes.map((shotType) => {
      const hits = undisturbed(shooter, shotType, fromBody >= KNEELING).reduce(
        (sum, spread) => sum + Math.floor((openChance(table, spreadPlace(spread) + length) * shown) / 100),
        0,
      );
      return Math.floor((hits * weaponDamage) / shotTime(RULES, handling, shotType));
    }),
  );
}

describe('TAI: Stance', () => {
  const state = begunByHand(started(field(), 2, 2));
  const stances = (of: TacticalCombatState, ids: readonly string[]): Stance[] =>
    ids.map((id) => combatant(of, id).stance);

  it('Set Stance: gives one Combatant or each Combatant of a side a Stance, or leaves it to the Tactical AI', () => {
    const one = withStance(state, 'holdPosition');
    expect(stances(one, [A1, A2])).toEqual(['holdPosition', 'advance']);
    const side = applied(one, { kind: 'setStance', side: 'enemies', stance: 'fallBack' });
    expect(stances(side, [E1, E2])).toEqual(['fallBack', 'fallBack']);
    expect(stances(applied(side, { kind: 'setStance', side: 'enemies', stance: null }), [E1, E2])).toEqual([
      'advance',
      'advance',
    ]);
    expect(rejected(state, { kind: 'setStance', combatant: A1, stance: 'charge' })).toBe('malformed_input');
    expect(rejected(state, { kind: 'setStance', combatant: 'agents-9', stance: 'fallBack' })).toBe(
      'unknown_combatant',
    );
  });

  it('an Agent has Fall back while the Agents retreat, whatever a Set Stance input gave it', () => {
    const held = applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' });
    const retreating = applied(held, { kind: 'startRetreat' });
    expect(stances(retreating, [A1, A2, E1, E2])).toEqual(['fallBack', 'fallBack', 'advance', 'advance']);
    const fightingOn = applied(retreating, { kind: 'cancelRetreat' });
    expect(stances(fightingOn, [A1, A2])).toEqual(['holdPosition', 'holdPosition']);
  });
});

describe('TAI: Damage rate', () => {
  /**
   * One Shot type as a shooter makes it, each of whose Fires reads the Open Hit chance at its place in `opens`, the
   * first Fire the first place.
   */
  const plan = (shotType: ShotType): ShotPlan => ({
    fromHip: isFromHip(shotType),
    time: shotTime(RULES, TEST_RIFLE, shotType),
    places: Float64Array.from({ length: RULES.shotTypes[shotType].fires }, (_, fire) => fire),
  });
  const opens = Uint16Array.of(450, 300, 200, 0);

  it('the worked example: 1.23 health per Time Unit by a Snap shot, and 2.33 by a Burst', () => {
    // A Snap shot with a Hit chance of 450, an effective weapon damage of 14, an Aim of 30 Ticks, and a recover of
    // 20: Round down to hundredths(0.45 × 14 × 10 / 51). A target that shows whole has a shown share of 1.
    expect(shotTime(RULES, TEST_RIFLE, 'snapShot')).toBe(30 + TICK + 20);
    expect(damageRateOf([plan('snapShot')], 14, opens, 0, 100)).toBe(123);
    // A Burst of three Fires with Hit chances of 450, 300, and 200, at a burst_interval of 3: Round down to
    // hundredths(0.95 × 14 × 10 / 57).
    expect(shotTime(RULES, TEST_RIFLE, 'burst')).toBe(30 + TICK + 2 * RULES.burstInterval + 20);
    expect(damageRateOf([plan('burst')], 14, opens, 0, 100)).toBe(233);
    // It is the greatest that a Shot type gives.
    expect(damageRateOf([plan('snapShot'), plan('burst')], 14, opens, 0, 100)).toBe(233);
    expect(damageRateOf([plan('burst'), plan('snapShot')], 14, opens, 0, 100)).toBe(233);
    // A shown share of 0.50 halves each Hit chance, Round down(450 × 0.50) = 225, before the sum: Round down to
    // hundredths(0.225 × 14 × 10 / 51); and a shown share of 0 leaves none.
    expect(damageRateOf([plan('snapShot')], 14, opens, 0, 50)).toBe(61);
    expect(damageRateOf([plan('burst')], 14, opens, 0, 0)).toBe(0);
  });

  it('time: aim × aim_half_time + 1 + (fires − 1) × burst_interval + recover', () => {
    for (const handling of [TEST_RIFLE, TEST_CARBINE]) {
      for (const shotType of handling.shotTypes) {
        const { aim, fires } = RULES.shotTypes[shotType];
        expect(shotTime(RULES, handling, shotType)).toBe(
          aim * handling.aimHalfTime + TICK + (fires - 1) * RULES.burstInterval + handling.recover,
        );
      }
    }
  });

  /** The Agent with the Test rifle, and the Enemy with the Test carbine and an effective weapon damage of 14. */
  const fight = (map: CombatMap, agent: TilePosition, enemy: TilePosition): Sim =>
    simOf(
      begunByHand(
        scene(
          map,
          [{ tile: agent }],
          [{ tile: enemy, setup: { weapon: TEST_CARBINE.weapon, effectiveWeaponDamage: 14 } }],
        ),
      ),
      CONTENT,
    );

  it('is the greatest that a Shot type of the Weapon handling gives, by the Estimated Hit chance of each of its Fires for a shot that nothing disturbs', () => {
    const sim = fight(field(16), at(1, 3), at(13, 5));
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    for (const [shooter, target] of [
      [agent, enemy],
      [enemy, agent],
    ] as const) {
      for (const from of [UPRIGHT, KNEELING]) {
        for (const to of [UPRIGHT, KNEELING]) {
          const expected = rateOf(sim, shooter, shooter.at, from, target.at, to);
          expect(expected).toBeGreaterThan(0);
          // The Aim narrows the Spread Tick by Tick in a fight, and at once here, so the two may differ in the last
          // digit.
          expect(
            Math.abs(damageRate(sim, shooter, shooter.at, from, target.at, to) - expected),
          ).toBeLessThanOrEqual(1);
        }
      }
    }
    // A Kneeling shooter narrows its Spread faster.
    const rate = (from: number, to: number): number => damageRate(sim, agent, agent.at, from, enemy.at, to);
    expect(rate(KNEELING, UPRIGHT)).toBeGreaterThan(rate(UPRIGHT, UPRIGHT));
    // The effective weapon damage is that of the shooter.
    const twice = simOf(withValues(sim.from, A1, { weaponDamage: 2 * agent.c.weaponDamage }), CONTENT);
    const stronger = unitOf(twice, A1);
    expect(
      Math.abs(
        damageRate(twice, stronger, stronger.at, UPRIGHT, enemy.at, UPRIGHT) - 2 * rate(UPRIGHT, UPRIGHT),
      ),
    ).toBeLessThanOrEqual(1);
  });

  it('Estimated Hit chance: the Open Hit chance cut by the share of the body that the Cover table of the Tile of the target shows toward the shooter', () => {
    // A Kneeling Enemy with Sandbags on the Tile east of it, and a Kneeling Agent 6 Tiles from it, straight east or
    // straight north.
    const target = at(8, 6);
    const rateFrom = (map: CombatMap, tile: TilePosition): number => {
      const sim = simOf(begunByHand(scene(map, [{ tile }], [{ tile: target }])), CONTENT);
      const { ground } = sim;
      return damageRate(
        sim,
        unitOf(sim, A1),
        tileIndex(ground, tile),
        KNEELING,
        tileIndex(ground, target),
        KNEELING,
      );
    };
    const sandbags = withObject(field(16), at(9, 6));
    const east = rateFrom(sandbags, at(14, 6));
    const north = rateFrom(sandbags, at(8, 0));
    // From the side the Sandbags face, they hide the lower part of the body; from the north they hide nothing.
    expect(east).toBeGreaterThan(0);
    expect(east).toBeLessThan(north);
    expect(rateFrom(field(16), at(8, 0))).toBe(north);
    // In the open the body shows whole from either side, so the two are alike.
    expect(rateFrom(field(16), at(14, 6))).toBe(north);
  });

  it('counts the body of no third Combatant, and is 0 where no Tile from which the shooter looks would have the target in sight', () => {
    // The second Agent stands between the first and the Enemy, and hides the Enemy from it.
    const state = begunByHand(started(field(), 2, 1));
    const sim = simOf(state, CONTENT);
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    expect(lineOfFire(sim, agent, enemy).visible).toBe(false);
    const alone = simOf(begunByHand(started(field(), 1, 1)), CONTENT);
    expect(damageRate(sim, agent, agent.at, UPRIGHT, enemy.at, UPRIGHT)).toBe(
      damageRate(alone, unitOf(alone, A1), agent.at, UPRIGHT, enemy.at, UPRIGHT),
    );
    expect(damageRate(sim, agent, agent.at, UPRIGHT, enemy.at, UPRIGHT)).toBeGreaterThan(0);
    // Behind a line of Walls, away from its Doorway, the shooter sees nothing of the target.
    const hidden = fight(walled(6), at(1, 4), at(10, 4));
    const [from, to] = [unitOf(hidden, A1), unitOf(hidden, E1)];
    for (const body of [UPRIGHT, KNEELING, ...DIRECTIONS.map(leaning)]) {
      expect(damageRate(hidden, from, from.at, body, to.at, UPRIGHT)).toBe(0);
      expect(damageRate(hidden, to, to.at, body, from.at, KNEELING)).toBe(0);
    }
  });
});

/**
 * The Agent kneels in the open at (1,3) with its weapon raised, and the Enemy stands in view of it `distance` Tiles
 * east of it. The Tactical AI decides for neither, and the Agent holds its position within a hold_radius of 0, so
 * that a decision has it keep the Tile it stands on.
 */
function keeping(
  distance: number,
  handling: WeaponHandling = TEST_RIFLE,
  agents: readonly TilePosition[] = [],
): { readonly state: TacticalCombatState; readonly content: TacticalContent } {
  const placed = scene(
    field(32),
    [at(1, 3), ...agents].map((tile) => ({ tile, values: { ...READY, handling } })),
    [{ tile: at(1 + distance, 3) }],
  );
  const { state, content } = byHandWith(placed, { holdRadius: 0 });
  return {
    state: applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' }, content),
    content,
  };
}

/**
 * The shot value of each Shot type the Weapon handling of a Combatant offers against a target, without the effective
 * weapon damage and with no own side chance: the sum of the Hit chance of each of its Fires, were its Aim to start
 * now, divided by the time that brings the weapon to where the Shot type needs it and the time of the Shot type.
 */
function shotValues(state: TacticalCombatState, id: string, target: string): [ShotType, number][] {
  const sim = simOf(state, CONTENT);
  const [unit, foe] = [unitOf(sim, id), unitOf(sim, target)];
  const { carry, handling, kneeling, tile } = unit.c;
  return handling.shotTypes.map((shotType) => {
    const seen = lineOfFire(sim, unit, foe, isFromHip(shotType));
    const spreads = fireSpreads(RULES, handling, shotType, {
      ...PLAIN_SHOT,
      accuracy: unit.factors.shootingAccuracy,
      kneeling,
      settled: null,
      lastStep: null,
      unseenAttacker: !inFrontOf(sim, foe, tile),
    });
    const hits = spreads.reduce((sum, spread) => sum + hitChanceOf(seen, spread), 0);
    const brought = carryTime(RULES, handling, carry, carryOfShot(shotType));
    return [shotType, hits / (brought + shotTime(RULES, handling, shotType))];
  });
}

/** The Shot type with the greatest shot value, the first of several. */
const bestOf = (values: readonly [ShotType, number][]): ShotType =>
  values.reduce((best, value) => (value[1] > best[1] ? value : best))[0];

describe('TAI: Tactical order of a decision', () => {
  it('getExposures gives each Combatant Able to fight its Exposure on the Tile it stands on, with the body it has', () => {
    const placed = startedWith(gameMapOfPieces(), combatants(3), combatants(3));
    // Outside the fight no Combatant has one.
    expect(exposures(CONTENT, placed)).toEqual([]);
    const state = after(begun(placed), 6 * TIME_UNIT, MISSES);
    const given = exposures(CONTENT, state) as readonly CombatantExposure[];
    const able = state.combatants.filter((item) => item.condition === 'ableToFight');
    expect(given.map((item) => item.combatant)).toEqual(able.map((item) => item.id));
    // A Combatant in view of an opponent in the open has one: on its knees less than on its feet.
    const open = begunByHand(started(field(), 1, 1));
    const [standingUp, onItsKnees] = [open, withValues(open, A1, { kneeling: true })].map(
      (fight) => (exposures(CONTENT, fight) as readonly CombatantExposure[])[0]!,
    ) as [CombatantExposure, CombatantExposure];
    expect(standingUp.combatant).toBe(A1);
    expect(onItsKnees.exposure).toBeGreaterThan(0);
    expect(onItsKnees.exposure).toBeLessThan(standingUp.exposure);
  });

  it('the Tile it stands on, with a target: the Shoot with the greatest shot value among the Shot types its Weapon handling offers', () => {
    // A Weapon handling as that of the Test rifle, which offers no Burst.
    const single: WeaponHandling = { ...TEST_RIFLE, shotTypes: ['hipShot', 'snapShot', 'aimedShot'] };
    const chosenAt = (distance: number, carry: WeaponCarry): ShotType | null => {
      const { state, content } = keeping(distance, single);
      const held = withValues(state, A1, { carry });
      const order = decisionOf(held, A1, content).order;
      expect(order).toEqual({ kind: 'shoot', target: E1, shotType: bestOf(shotValues(held, A1, E1)) });
      return order?.kind === 'shoot' ? order.shotType : null;
    };
    // Near, a shot from the hip hits often enough, and the further the target, the longer an Aim is worth its time.
    expect([3, 5, 20].map((distance) => chosenAt(distance, 'lowered'))).toEqual([
      'hipShot',
      'snapShot',
      'aimedShot',
    ]);
    // A raised weapon is not worth the time that brings it down to the hip.
    expect(chosenAt(3, 'raised')).toBe('snapShot');
    // The three Fires of a Burst take little more time than one, so the Test rifle fires a Burst.
    const { state, content } = keeping(9);
    expect(bestOf(shotValues(state, A1, E1))).toBe('burst');
    expect(decisionOf(state, A1, content).order).toEqual({ kind: 'shoot', target: E1, shotType: 'burst' });
    // The hit chance is that of the shot as things stand: against a target that does not see it, its Spread is less.
    const unseen = withValues(state, E1, { facing: 'east' });
    const [seenValue, unseenValue] = [state, unseen].map(
      (fight) => shotValues(fight, A1, E1).find(([shotType]) => shotType === 'burst')![1],
    ) as [number, number];
    expect(unseenValue).toBeGreaterThan(seenValue);
  });

  it('the Tile it stands on, with a target: friendly_fire_weight × the chance to hit one of the others of its side is taken off', () => {
    // The second Agent kneels beside the line from the first to the Enemy, 5 Tiles ahead: a wide shot may hit it.
    const { state, content } = keeping(9, TEST_RIFLE, [at(6, 2)]);
    const order = (weight: number): unknown =>
      decisionOf({ ...state, ai: { ...state.ai, friendlyFireWeight: weight } }, A1, {
        ...content,
        ai: { ...content.ai, friendlyFireWeight: weight },
      }).order;
    // What the first Agent sees of the Enemy is the same with the second Agent there, which hides nothing of it.
    expect(shotValues(state, A1, E1)).toEqual(shotValues(keeping(9).state, A1, E1));
    expect(order(0)).toEqual({ kind: 'shoot', target: E1, shotType: 'burst' });
    // The more that chance weighs, the narrower the shot it takes: an Aimed shot is narrower than the Fires of a
    // Burst.
    expect(order(5000)).toEqual({ kind: 'shoot', target: E1, shotType: 'aimedShot' });
    // Without the second Agent the weight changes nothing.
    const alone = keeping(9);
    expect(
      decisionOf({ ...alone.state, ai: { ...alone.state.ai, friendlyFireWeight: 5000 } }, A1, alone.content)
        .order,
    ).toEqual({ kind: 'shoot', target: E1, shotType: 'burst' });
  });

  it('counts focus_bonus percent more against a target that a Shoot of another of its side names', () => {
    // The second Agent kneels midway between two Enemies in the open. A body is not the same from either side, so its
    // shot values against the two differ, yet by less than focus_bonus percent.
    const placed = scene(
      field(),
      [
        { tile: at(1, 0), values: READY },
        { tile: at(1, 3), values: READY },
      ],
      [{ tile: at(10, 2) }, { tile: at(10, 4) }],
    );
    const { state, content } = byHandWith(placed, { holdRadius: 0 });
    const held = applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' }, content);
    const greatest = (target: string): number =>
      Math.max(...shotValues(held, A2, target).map(([, value]) => value));
    expect(greatest(E1)).toBeGreaterThan(greatest(E2));
    expect(greatest(E2) * (1 + content.ai.focusBonus / 100)).toBeGreaterThan(greatest(E1));
    // So it shoots at the first of them, unless the Shoot of the first Agent names the other.
    expect(decisionOf(held, A2, content).order).toMatchObject({ kind: 'shoot', target: E1 });
    expect(decisionOf(ordered(held, A1, shootAt(E2)), A2, content).order).toMatchObject({
      kind: 'shoot',
      target: E2,
    });
    expect(decisionOf(ordered(held, A1, shootAt(E1)), A2, content).order).toMatchObject({
      kind: 'shoot',
      target: E1,
    });
  });
});

describe('TAI: Decisions', () => {
  it('are made for a Combatant only while the Tactical AI of its side is on', () => {
    const decided = after(begun(started(field(), 2, 2)), 2 * TICK);
    for (const item of decided.combatants) {
      expect(item.order?.by).toBe('ai');
    }
    // Turning it off takes from each Combatant of the side the Tactical order that the Tactical AI gave it.
    const off = applied(decided, { kind: 'setTacticalAi', side: 'agents', on: false });
    expect(off.aiOn).toEqual({ agents: false, enemies: true });
    expect([A1, A2, E1, E2].map((id) => combatant(off, id).order?.by ?? null)).toEqual([
      null,
      null,
      'ai',
      'ai',
    ]);
    expect(rejected(off, { kind: 'setTacticalAi', side: 'agents', on: false })).toBe('already_set');
    // A Tactical order that an Order input gave stays.
    const sent = applied(ordered(decided, A1, goTo(at(3, 3))), {
      kind: 'setTacticalAi',
      side: 'agents',
      on: false,
    });
    expect(combatant(sent, A1).order).toMatchObject({ kind: 'goTo', by: 'input' });
    // While it is off, no Agent is given a Tactical order; once it is on again, a decision of each falls due at once.
    const idle = after(off, 30 * TICK, MISSES);
    expect([A1, A2].map((id) => combatant(idle, id).order)).toEqual([null, null]);
    const on = after(applied(idle, { kind: 'setTacticalAi', side: 'agents', on: true }), 2 * TICK, MISSES);
    expect([A1, A2].map((id) => combatant(on, id).order?.by)).toEqual(['ai', 'ai']);
  });

  it('a Tactical order that an Order input gave is carried out to its end before the Tactical AI decides', () => {
    // The Tactical AI of the Agents' side is on, and gives the Agent a Tactical order in the first Tick, but an Order
    // input sends it across the field before that.
    const state = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    expect(combatant(after(state, TICK), A1).order).toMatchObject({ by: 'ai' });
    const target = at(4, 6);
    const going = ordered(state, A1, goTo(target));
    const time = (tacticalPath(CONTENT, going, A1, target, 'standard') as TacticalPath).time;
    for (let passed = TICK; passed < time; passed += 25 * TICK) {
      expect(combatant(after(going, passed), A1).order).toMatchObject({
        kind: 'goTo',
        tile: target,
        by: 'input',
      });
    }
    const there = after(going, time);
    expect(combatant(there, A1)).toMatchObject({ tile: target, order: null });
    // Then a decision falls due at once.
    const next = combatant(after(there, TICK), A1);
    expect(next.ai.decided).toBe(there.time);
    expect(next.order?.by).toBe('ai');
  });

  it('a decision that gives the Tactical order the Combatant already has changes nothing', () => {
    // The Agent kneels with its weapon raised. With a rethink_time of 1 Time Unit it decides again 3 times before
    // the first Fire of its Burst, each time for the Shoot it has, which goes on as it was given at the start.
    const placed = scene(field(), [{ tile: at(0, 0), values: READY }], [{ tile: at(10, 0) }]);
    const content: TacticalContent = { ...CONTENT, ai: { ...AI, rethinkTime: 10 * TICK } };
    const state = applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content);
    const aim = aimTime(RULES, TEST_RIFLE, 'burst');
    const aiming = combatant(after(state, aim - 5 * TICK, MISSES, content), A1);
    expect(aiming).toMatchObject({
      order: { kind: 'shoot', target: E1, shotType: 'burst', given: 0 },
      action: { kind: 'aim', started: 0 },
    });
    expect(aiming.ai.decided).toBeGreaterThan(0);
    const last = aim + TICK + 2 * RULES.burstInterval;
    expect(firesOf(after(state, last, MISSES, content)).map((fire) => fire.time)).toEqual([
      aim + TICK,
      aim + TICK + RULES.burstInterval,
      last,
    ]);
  });

  it('a decision falls due for the target of a Fire that has no Go to, after its reaction delay, the longer one when the shooter is not in front of it', () => {
    // The Agent stands in view of the Enemy. The Tactical AI decides for no one, so no decision that falls due is made.
    const state = begunByHand(scene(field(), [{ tile: at(1, 1) }], [{ tile: at(10, 1) }]));
    const quiet = {
      ...state,
      combatants: state.combatants.map((item) => ({
        ...item,
        ai: { decided: 0, decideAt: null, reactAt: null },
      })),
    };
    const missed = after(ordered(quiet, E1, shootAt(A1)), FIRST_FIRE, MISSES);
    expect(combatant(missed, A1).ai).toEqual({
      decided: 0,
      decideAt: null,
      reactAt: FIRST_FIRE + AI.reactionDelay,
    });
    const behind = withValues(quiet, A1, { facing: 'west' });
    expect(combatant(after(ordered(behind, E1, shootAt(A1)), FIRST_FIRE, MISSES), A1).ai.reactAt).toBe(
      FIRST_FIRE + AI.unseenReactionDelay,
    );
  });
});

describe('TAI: Masked opponents', () => {
  const FROM = at(1, 3);
  const ENEMY = at(21, 3);
  /**
   * One of the others of its side on a Tile ahead of the first Agent, in a vest and with its weapon raised, so that one
   * that stands right in front leaves no Line of fire, and an Enemy in the open 20 Tiles from the first Agent.
   */
  const ahead = (tile: TilePosition, kneeling: boolean, enemyKneels = false): TacticalCombatState =>
    scene(
      field(40),
      [
        { tile: FROM, values: READY },
        { tile, values: { kneeling, carry: 'raised', effectiveArmor: 20 } },
      ],
      [{ tile: ENEMY, values: { kneeling: enemyKneels } }],
    );

  it('the worked example: one that is not Kneeling shoots at a Kneeling opponent 20 Tiles away over one that kneels up to 7 Tiles ahead, and nobody shoots over one that stands', () => {
    const isMasked = (tile: TilePosition, kneels: boolean, ownKneels: boolean): boolean => {
      const placed = withValues(begunByHand(ahead(tile, kneels, true)), A1, { kneeling: ownKneels });
      const sim = simOf(placed, CONTENT);
      const [unit, other, foe] = [A1, A2, E1].map((id) => unitOf(sim, id)) as [Unit, Unit, Unit];
      return isMaskedBy(sim, unit, foe, foe.at, [inTheWayOf(sim, other, other.at, kneels)]);
    };
    expect(isMasked(at(8, 3), true, false)).toBe(false);
    expect(isMasked(at(8, 3), true, true)).toBe(true);
    expect(isMasked(at(9, 3), true, false)).toBe(true);
    expect(isMasked(at(2, 3), false, false)).toBe(true);
    // One that stands beside the line of the shot is not in the way.
    expect(isMasked(at(2, 4), false, true)).toBe(false);
  });

  /** Values with which nobody shoots past one right in front of it through a gap beside its body. */
  const CAREFUL: TacticalContent = { ...CONTENT, ai: { ...AI, friendlyFireWeight: 1000 } };
  /** The fight by the Tactical AI of the Agents, in which a decision falls due for the first Agent alone, at once. */
  const reacting = (placed: TacticalCombatState): TacticalCombatState => {
    const fight = applied(begun({ ...placed, ai: CAREFUL.ai }, CAREFUL), ENEMIES_BY_HAND, CAREFUL);
    return {
      ...fight,
      combatants: fight.combatants.map((item) => ({
        ...item,
        ai: { decided: 0, decideAt: null, reactAt: item.id === A1 ? 0 : null },
      })),
    };
  };

  it('Decisions: one falls due reaction_delay after the one in the way has gone on', () => {
    const fight = reacting(ahead(at(2, 3), false));
    const quiet = withValues(fight, A1, { ai: { decided: 0, decideAt: null, reactAt: null } });
    let state = applied(quiet, { kind: 'order', combatant: A2, order: goTo(at(2, 4)) }, CAREFUL);
    while (sameTile(combatant(state, A2).tile, at(2, 3)) && state.time < AI.rethinkTime) {
      expect(combatant(state, A1).ai.reactAt).toBeNull();
      state = after(state, TICK, MISSES, CAREFUL);
    }
    expect(combatant(state, A2).tile).toEqual(at(2, 4));
    expect(combatant(state, A1).ai.reactAt).toBe(state.time + AI.reactionDelay);
  });
});

describe('TAI: Held Fire', () => {
  it('a Fire whose shot may hit one of its side, and that adds nothing to a shot value, makes no shot, and its target does not react', () => {
    // The second Agent kneels beside the line from the first to the Enemy, close to the Enemy: a shot may hit it.
    const shooting = (friendlyFireWeight: number, by: 'ai' | 'input'): TacticalCombatState => {
      const content: TacticalContent = { ...CONTENT, ai: { ...AI, friendlyFireWeight } };
      const placed = scene(
        field(32),
        [
          { tile: at(1, 3), values: READY },
          { tile: at(9, 2), values: READY },
        ],
        [{ tile: at(10, 3) }],
      );
      const fight = applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content);
      const given = applied(fight, { kind: 'order', combatant: A1, order: shootAt(E1, 'burst') }, content);
      const { order } = combatant(given, A1);
      const quiet = { decided: 0, decideAt: null, reactAt: null };
      const ready = {
        ...given,
        combatants: given.combatants.map((item) => ({
          ...item,
          order: item.id === A1 && order !== null ? { ...order, by } : item.order,
          ai: quiet,
        })),
      };
      return after(ready, aimTime(RULES, TEST_RIFLE, 'burst') + TICK, MISSES, content);
    };
    expect(firesOf(shooting(0, 'ai')).length).toBeGreaterThan(0);
    const held = shooting(10_000, 'ai');
    expect(firesOf(held)).toEqual([]);
    expect(combatant(held, A1).action?.kind).toBe('recover');
    expect(combatant(held, E1).ai.reactAt).toBeNull();
    // A Shoot that an Order input gave holds no Fire.
    expect(firesOf(shooting(10_000, 'input')).length).toBeGreaterThan(0);
  });
});

describe('TAI: Stance Fall back', () => {
  it('takes a Combatant to the Starting area of its side, where it stays', () => {
    // The Agent stands in the open, 6 Tiles from the Starting area of its side, with an Enemy in view.
    const map = field();
    const placed = scene(map, [{ tile: at(7, 5) }], [{ tile: at(10, 0) }]);
    const state = withStance(applied(begun(placed), ENEMIES_BY_HAND), 'fallBack');
    const wayHome = (tile: TilePosition): number =>
      Math.min(
        ...allTiles(map)
          .filter((home) => startingAreaAt(layout(map), home) === 'agents')
          .map((home) => Math.max(Math.abs(home.x - tile.x), Math.abs(home.y - tile.y))),
      );
    // It never steps away from its Starting area.
    let last = wayHome(at(7, 5));
    let fight = state;
    for (let passed = 0; passed < 60 * RULES.standardStep.stepTime; passed += RULES.standardStep.stepTime) {
      fight = after(fight, RULES.standardStep.stepTime, MISSES);
      const now = wayHome(combatant(fight, A1).tile);
      expect(now).toBeLessThanOrEqual(last);
      last = now;
    }
    expect(last).toBe(0);
    expect(fight.stage).toBe('fight');
  });
});

describe('TAI: Retreat of the Agents side', () => {
  // The Retreated check as Fixture values: the Agents retreat below half the Combat rating they started with, when
  // the Combat rating of the Enemies is at least theirs.
  const content: TacticalContent = {
    ...CONTENT,
    combatParameters: {
      ...gdrs.combatParameters,
      retreatBelowAgentRatingFraction: ratio(1, 2),
      retreatAtEnemyToAgentRating: q(1),
    },
  };
  const holds = (state: TacticalCombatState): boolean => {
    const sim = simOf(state, content);
    return retreatedCheckHolds(
      ratingOf(sim, 'agents'),
      ratingOf(sim, 'enemies'),
      state.startRating,
      content.combatParameters,
    );
  };
  /**
   * A fight of 4 Agents and 4 Enemies, the Enemies by hand, in which only `alive` Agents are still alive, and the
   * first Agent stands outside the Starting area of its side.
   */
  const outnumbered = (alive: number): TacticalCombatState => {
    let state = applied(begun(started(field(), 4, 4), content), ENEMIES_BY_HAND, content);
    state = standing(state, A1, at(4, 5));
    for (let place = alive + 1; place <= 4; place += 1) {
      state = withValues(state, `agents-${place}`, { healthHundredths: 0 });
    }
    return state;
  };
  const next = (state: TacticalCombatState, time = TICK): TacticalCombatState =>
    after(state, time, MISSES, content);

  it('the Tactical AI starts it after the first Tick after which the Retreated check of a Combat holds', () => {
    const even = outnumbered(4);
    expect(holds(even)).toBe(false);
    expect(next(even).retreating).toBe(false);
    const lost = outnumbered(1);
    expect(holds(lost)).toBe(true);
    const retreating = next(lost);
    expect(retreating.retreating).toBe(true);
    expect(retreating.log.at(-1)).toEqual({ time: TICK, kind: 'retreat' });
    // The Agent that is left goes back to the Starting area of its side, and the Combat outcome is Retreated.
    const ended = next(retreating, 100 * RULES.standardStep.stepTime);
    expect(ended).toMatchObject({ stage: 'ended', outcome: 'Retreated' });
    expect(startingAreaAt(layout(ended.map), combatant(ended, A1).tile)).toBe('agents');
  });

  it('only while the Tactical AI of the Agents side is on, and not again after a Cancel retreat input', () => {
    const off = applied(outnumbered(1), { kind: 'setTacticalAi', side: 'agents', on: false }, content);
    expect(next(off, 20 * TICK).retreating).toBe(false);
    const on = applied(next(off, 20 * TICK), { kind: 'setTacticalAi', side: 'agents', on: true }, content);
    expect(next(on).retreating).toBe(true);
    const cancelled = applied(next(on), { kind: 'cancelRetreat' }, content);
    expect(cancelled).toMatchObject({ retreating: false, aiMayRetreat: false });
    expect(next(cancelled, 50 * TICK).retreating).toBe(false);
  });
});

/** A Tile a Combatant stood on, with the time it was first seen there and the Stance it then had. */
interface Stood {
  readonly tile: TilePosition;
  readonly time: number;
  readonly stance: Stance;
}

/**
 * Plays a Tactical combat to its end, and returns it with the Tiles each Combatant stood on, in order, each with the
 * time it was first seen there and the Stance it then had. It looks after every Tick.
 */
function played(
  start: TacticalCombatState,
  content: TacticalContent = CONTENT,
): { end: TacticalCombatState; walks: Map<string, Stood[]> } {
  const walks = new Map<string, Stood[]>();
  for (const item of start.combatants) {
    walks.set(item.id, [{ tile: item.tile, time: 0, stance: item.stance }]);
  }
  let state = start;
  while (state.stage === 'fight') {
    state = after(state, TICK, undefined, content);
    for (const item of state.combatants) {
      const walk = walks.get(item.id)!;
      if (!sameTile(walk.at(-1)!.tile, item.tile)) {
        walk.push({ tile: item.tile, time: state.time, stance: item.stance });
      }
    }
  }
  return { end: state, walks };
}

describe('TAI: a Tactical combat that the Tactical AI plays', () => {
  const fights: [string, () => TacticalCombatState][] = [
    ['2 against 2 on an open field', () => begun(started(field(), 2, 2))],
    ['3 against 3 around a line of Walls with a Doorway', () => begun(started(walled(5), 3, 3))],
    [
      '3 against 3 on a Combat map of the Game build',
      () => begun(startedWith(gameMapOfPieces(), combatants(3), combatants(3))),
    ],
  ];

  for (const [name, start] of fights) {
    it(`${name}: ends long before the time limit, and no Combatant walks back and forth without end`, () => {
      const { end, walks } = played(start());
      expect(end.stage).toBe('ended');
      expect(end.time).toBeLessThan(RULES.timeLimit / 4);
      for (const walk of walks.values()) {
        for (let place = 2; place < walk.length; place += 1) {
          const [from, to, back] = [walk[place - 2]!, walk[place - 1]!, walk[place]!];
          if (!sameTile(from.tile, back.tile)) {
            continue;
          }
          // It is back on the Tile it last left, and does not go on to the other Tile again.
          const again = walk[place + 1];
          expect(again !== undefined && sameTile(again.tile, to.tile)).toBe(false);
        }
      }
    });
  }
});
