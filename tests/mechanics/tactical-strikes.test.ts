/**
 * Tests of TCOMBAT: Strikes, how a Combatant fights hand to hand, with the Strike of Tactical orders and the Blows of
 * the Tactical log.
 *
 * The scenes turn the Tactical AI of both sides off, so that each Combatant does only what an Order input has it do,
 * and the strain of a fight is that of the worked examples of TSTRAIN.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/combat-v2/shots.ts';
import { strikeChance, strikeReaches } from '../../src/engine/mechanics/combat-v2/strikes.ts';
import { simOf, type Unit } from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  TacticalCombatState,
  TacticalLogEntry,
  TacticalOrderRequest,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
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

/** The rules with a Strike chance that is always the same, so that a test knows whether a Blow hits. */
const certain = (chance: 0 | 100) => ({
  ...RULES,
  leastStrikeChance: chance,
  greatestStrikeChance: chance === 0 ? 1 : 100,
  strikeChance: chance,
});

const STRAINING = { ...CONTENT, strain: { ...STRAIN, fightExhaustion: 0, stunFade: 0 } };

const beside = (
  agent: Placed,
  enemy: Placed,
  parameters: typeof RULES = RULES,
  map = field(),
): TacticalCombatState => begunByHand(scene(map, [agent], [enemy], SEED, STRAINING, { parameters }));

const strike = (target: string): TacticalOrderRequest => ({ kind: 'strike', target });

const STRIKER: Placed = { tile: at(5, 3), values: { facing: 'east' } };
const FACING_IT: Placed = { tile: at(6, 3), values: { facing: 'west' } };
const TURNED_AWAY: Placed = { tile: at(6, 3), values: { facing: 'east' } };

type BlowEntry = Extract<TacticalLogEntry, { kind: 'blow' }>;
const blowsOf = (state: TacticalCombatState): BlowEntry[] =>
  state.log.filter((entry): entry is BlowEntry => entry.kind === 'blow');

describe('TCOMBAT: Strikes, Strike chance', () => {
  /** The Strike chance of one Combatant against another that faces it, with the `melee_skill` of each. */
  const chanceOf = (own: number, other: number, healthHundredths = 3000): number => {
    const state = withValues(
      beside(
        { ...STRIKER, setup: { attributes: { meleeSkill: own } } },
        { ...FACING_IT, setup: { attributes: { meleeSkill: other } } },
      ),
      A1,
      { healthHundredths },
    );
    const sim = simOf(state, STRAINING);
    return strikeChance(sim, sim.units[0] as Unit, sim.units[1] as Unit, true);
  };

  it('the worked example: an Attribute factor of 1.2 against one of 1 hits with 0.6, and from behind for certain', () => {
    expect(chanceOf(144, 100)).toBe(600);
    const hits = after(ordered(beside(STRIKER, TURNED_AWAY), A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(hits)).toMatchObject([{ strikeChance: 1000, harm: { fell: false } }]);
    const warded = after(ordered(beside(STRIKER, FACING_IT), A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(warded)).toMatchObject([{ strikeChance: 500 }]);
  });

  it('lies from least_strike_chance to greatest_strike_chance, rounds down to thousandths, and falls with a wound of the striker', () => {
    expect(chanceOf(1, 1000)).toBe(50);
    expect(chanceOf(1000, 1)).toBe(950);
    // 0.5 × 1 / 1.22.
    expect(chanceOf(100, 150)).toBe(409);
    // A quarter of its health leaves the Attribute factor 0.5.
    expect(chanceOf(100, 100, 750)).toBe(250);
  });
});

describe('TCOMBAT: Strikes, a Blow', () => {
  it('a Strike turns the striker to its target and makes one Blow, which lasts blow_time, and then it ends', () => {
    const state = beside({ ...STRIKER, values: { facing: 'north' } }, FACING_IT, certain(100));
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
      setup: { effectiveArmor: 2, currentHealth: 60, effectiveMaxHealth: 60 },
    };
    const strong: Placed = { ...STRIKER, setup: { effectiveWeaponDamage: 500 } };
    const struck = after(ordered(beside(strong, armored, certain(100)), A1, strike(E1)), RULES.blowTime);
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

  it('one that misses harms nobody, and the Tactical log holds it', () => {
    const missed = after(ordered(beside(STRIKER, FACING_IT, certain(0)), A1, strike(E1)), RULES.blowTime);
    expect(blowsOf(missed)).toMatchObject([{ strikeChance: 0, harm: null }]);
    expect(combatant(missed, E1)).toMatchObject({ healthHundredths: 3000, stunHundredths: 0 });
  });

  it('hits nobody when the target is no longer there as it takes effect', () => {
    const striking = after(ordered(beside(STRIKER, TURNED_AWAY, certain(100)), A1, strike(E1)), TICK);
    const gone = after(ordered(striking, E1, goTo(at(8, 3))), RULES.blowTime - TICK);
    expect(combatant(gone, E1).tile).toEqual(at(7, 3));
    expect(blowsOf(gone)).toMatchObject([{ target: E1, strikeChance: null, harm: null }]);
  });

  it('knocks a Combatant out that its Stun and its wound leave with no more health than Stun', () => {
    const state = withValues(beside(STRIKER, FACING_IT, certain(100)), E1, { healthHundredths: 2400 });
    const struck = after(ordered(state, A1, strike(E1)), RULES.blowTime);
    // A Stun of 20 against a health of at most 24 less 5.
    expect(combatant(struck, E1)).toMatchObject({ unconscious: true, condition: 'incapacitated' });
    expect(struck.outcome).toBe('Won');
  });
});

describe('TCOMBAT: Strikes, whom a Strike reaches', () => {
  /** Whether a Strike of a Combatant on (5,3) reaches one on another Tile. */
  const reaches = (tile: { x: number; y: number }, map = field()): boolean => {
    const sim = simOf(beside(STRIKER, { tile }, RULES, map), STRAINING);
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
