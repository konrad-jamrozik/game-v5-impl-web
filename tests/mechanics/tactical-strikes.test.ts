/**
 * Tests of TCOMBAT: Strikes, how a Combatant fights hand to hand, with the Strike of Tactical orders and the Blows of
 * the Tactical log.
 *
 * The scenes turn the Tactical AI of both sides off, so that each Combatant does only what an Order input has it do,
 * and the strain of a fight is that of the worked examples of TSTRAIN.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import { strikeChance, strikeReaches } from '../../src/engine/mechanics/tactical-combat/strikes.ts';
import { simOf, type Unit } from '../../src/engine/mechanics/tactical-combat/tactical-sim.ts';
import type {
  TacticalCombatState,
  TacticalLogEntry,
  TacticalOrderRequest,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import {
  CONTENT,
  RULES,
  SEED,
  STRAIN,
  after,
  at,
  begunByHand,
  combatant,
  field,
  goTo,
  ordered,
  rejected,
  scene,
  withObject,
  withPiece,
  withValues,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';

const STRAINING = { ...CONTENT, strain: { ...STRAIN, fightExhaustion: 0, stunFade: 0 } };

/** Somebody with a Melee skill besides what a scene says of them. */
const skilled = (placed: Placed, meleeSkill: number): Placed => ({
  ...placed,
  setup: { ...placed.setup, attributes: { ...placed.setup?.attributes, meleeSkill } },
});

/** A fight of two who stand beside each other. `sure` has a Blow of the Agent hit, or miss, for certain. */
const beside = (
  agent: Placed,
  enemy: Placed,
  sure: 'hits' | 'misses' | null = null,
  map = field(),
): TacticalCombatState => {
  const [own, other] = sure === 'hits' ? [10_000, 0] : [0, 10_000];
  const both = sure === null ? [agent, enemy] : [skilled(agent, own), skilled(enemy, other)];
  return begunByHand(scene(map, [both[0]!], [both[1]!], SEED, STRAINING));
};

const strike = (target: string): TacticalOrderRequest => ({ kind: 'strike', target });

const STRIKER: Placed = { tile: at(5, 3), values: { facing: 'east' } };
const FACING_IT: Placed = { tile: at(6, 3), values: { facing: 'west' } };
const TURNED_AWAY: Placed = { tile: at(6, 3), values: { facing: 'east' } };

type BlowEntry = Extract<TacticalLogEntry, { kind: 'blow' }>;
const blowsOf = (state: TacticalCombatState): BlowEntry[] =>
  state.log.filter((entry): entry is BlowEntry => entry.kind === 'blow');

describe('TCOMBAT: Strikes, Strike chance', () => {
  /** The Strike chance of one Combatant against another that faces it, with the Melee skill of each. */
  const chanceOf = (own: number, other: number, healthHundredths = 3000): number => {
    const state = withValues(beside(skilled(STRIKER, own), skilled(FACING_IT, other)), A1, {
      healthHundredths,
    });
    const sim = simOf(state, STRAINING);
    return strikeChance(sim, sim.units[0] as Unit, sim.units[1] as Unit, true);
  };

  it('an equal hits with 0.5, each level above the other makes a striker 1.2 times as good, and one from behind hits for certain', () => {
    // 1.2² / (1.2² + 1) and 1 / (1 + 1.2²), and with 8 levels more 1.2¹⁶ / (1.2¹⁶ + 1).
    expect([chanceOf(600, 500), chanceOf(500, 600), chanceOf(1100, 300)]).toEqual([590, 409, 948]);
    const hits = after(ordered(beside(STRIKER, TURNED_AWAY), A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(hits)).toMatchObject([{ strikeChance: 1000, harm: { fell: false } }]);
    const warded = after(ordered(beside(STRIKER, FACING_IT), A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(warded)).toMatchObject([{ strikeChance: 500 }]);
  });

  it('falls with a wound of the striker', () => {
    // Half of their Health takes 2 levels: 1 / (1 + 1.2⁴).
    expect(chanceOf(500, 500, 1500)).toBe(325);
    expect(chanceOf(700, 500, 1500)).toBe(500);
  });
});

describe('TCOMBAT: Strikes, a Blow', () => {
  it('a Strike turns the striker to its target and makes one Blow, which lasts blow_time, and then it ends', () => {
    const state = beside({ ...STRIKER, values: { facing: 'north' } }, FACING_IT, 'hits');
    const striking = ordered(state, A1, strike(E1));
    const starts = after(striking, 2 * RULES.rotationTime);
    expect(combatant(starts, A1)).toMatchObject({ facing: 'northEast' });
    const under = after(starts, TICK);
    const { action } = combatant(under, A1);
    expect(action).toMatchObject({ kind: 'blow', target: E1 });
    const ends = action!.ends!;
    expect(ends - action!.started).toBe(RULES.blowTime);
    expect(blowsOf(after(under, ends - TICK - under.time))).toEqual([]);
    const struck = after(under, ends - under.time);
    expect(blowsOf(struck)).toHaveLength(1);
    expect(combatant(struck, A1)).toMatchObject({ order: null, action: null });
  });

  it('one that hits has the effects of a shot with blow_damage, whatever the Weapon, and adds blow_stun', () => {
    const armored: Placed = {
      ...FACING_IT,
      setup: { attributes: { toughness: 600 }, effectiveArmor: 2 },
    };
    const strong: Placed = { ...STRIKER, setup: { effectiveWeaponDamage: 500 } };
    const struck = after(ordered(beside(strong, armored, 'hits'), A1, strike(E1)), RULES.blowTime);
    const [blow] = blowsOf(struck);
    expect(blow).toMatchObject({
      time: RULES.blowTime,
      striker: A1,
      target: E1,
      from: at(5, 3),
      to: at(6, 3),
      strikeChance: 1000,
      harm: { combatant: E1, armorRemoved: 2, stun: STRAIN.blowStun, left: 'ableToFight', fell: false },
    });
    const { damage, healthRemovedHundredths } = blow!.harm!;
    expect(damage).toBeGreaterThanOrEqual(5);
    expect(damage).toBeLessThanOrEqual(15);
    expect(healthRemovedHundredths).toBe((damage - 2) * 100);
    expect(combatant(struck, E1)).toMatchObject({
      healthHundredths: 6000 - healthRemovedHundredths,
      stunHundredths: 100 * STRAIN.blowStun,
      currentArmor: 0,
    });
  });

  it('one with a Weapon that has a blow_damage of its own does that damage', () => {
    const armed = {
      ...STRAINING,
      handlings: STRAINING.handlings.map((handling) => ({ ...handling, blowDamage: 500 })),
    };
    const [striker, target] = [skilled(STRIKER, 10_000), skilled(TURNED_AWAY, 0)];
    const start = begunByHand(scene(field(), [striker], [target], SEED, armed));
    const struck = after(ordered(start, A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(struck)[0]!.harm!.damage).toBeGreaterThanOrEqual(250);
  });

  it('one that misses harms nobody, and the Tactical log holds it', () => {
    const missed = after(ordered(beside(STRIKER, FACING_IT, 'misses'), A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(missed)).toMatchObject([{ strikeChance: 0, harm: null }]);
    expect(combatant(missed, E1)).toMatchObject({ healthHundredths: 3000, stunHundredths: 0 });
  });

  it('hits nobody when the target is no longer there as it takes effect', () => {
    const striking = after(ordered(beside(STRIKER, TURNED_AWAY, 'hits'), A1, strike(E1)), TICK);
    const gone = after(ordered(striking, E1, goTo(at(8, 3))), RULES.blowTime - TICK);
    expect(combatant(gone, E1).tile).toEqual(at(7, 3));
    expect(blowsOf(gone)).toMatchObject([{ target: E1, strikeChance: null, harm: null }]);
  });

  it('knocks a Combatant out that its Stun and its wound leave with no more health than Stun', () => {
    const state = withValues(beside(STRIKER, FACING_IT, 'hits'), E1, { healthHundredths: 2400 });
    const struck = after(ordered(state, A1, strike(E1)), RULES.blowTime);
    // A Stun of 20 against a health of at most 24 less 5.
    expect(combatant(struck, E1)).toMatchObject({ unconscious: true, condition: 'incapacitated' });
    expect(struck.outcome).toBe('Won');
  });
});

describe('TCOMBAT: Strikes, whom a Strike reaches', () => {
  /** Whether a Strike of a Combatant on (5,3) reaches one on another Tile. */
  const reaches = (tile: { x: number; y: number }, map = field()): boolean => {
    const sim = simOf(beside(STRIKER, { tile }, null, map), STRAINING);
    return strikeReaches(sim, sim.units[0] as Unit, (sim.units[1] as Unit).at);
  };

  it('a Combatant on one of the eight Tiles around the striker to which its Step could go, and no other', () => {
    for (const [dx, dy] of [
      [0, -1],
      [1, -1],
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
    ] as const) {
      expect(reaches(at(5 + dx, 3 + dy)), `${dx} ${dy}`).toBe(true);
    }
    expect(reaches(at(7, 3))).toBe(false);
    expect(reaches(at(7, 4))).toBe(false);
  });

  it('not past a Wall, a Half-wall, or a closed Door, and not past a corner that no Step cuts', () => {
    for (const piece of ['wall', 'half_wall', 'door']) {
      const map = withPiece(field(), at(5, 3), 'east', piece);
      expect(reaches(at(6, 3), map), piece).toBe(false);
      expect(reaches(at(6, 4), map), piece).toBe(false);
    }
    expect(reaches(at(6, 3), withPiece(field(), at(5, 3), 'east', 'doorway'))).toBe(true);
    expect(reaches(at(6, 4), withObject(field(), at(6, 3)))).toBe(false);
  });

  it('a Strike at one it does not reach fails, and so does one at a Combatant that goes before the Blow starts', () => {
    const far = ordered(beside(STRIKER, { tile: at(8, 3) }), A1, strike(E1));
    const failed = after(far, TIME_UNIT);
    expect(combatant(failed, A1)).toMatchObject({ order: null, action: null });
    expect(blowsOf(after(failed, 10 * TIME_UNIT))).toEqual([]);
    // It is given for an opponent alone.
    expect(rejected(far, { kind: 'order', combatant: A1, order: strike(A1) })).toBe('not_of_the_other_side');
  });
});
