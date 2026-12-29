/**
 * Tests of TSTRAIN, what a Tactical combat does to a Combatant besides wounding it, and of TCOMBAT: Held back, what it
 * keeps the Combatant from.
 *
 * The scenes are in Plain view and turn the Tactical AI of both sides off, so that each Combatant does only what an
 * Order input has it do. Everybody has a level of 5 where a test says nothing else, so their Energy capacity is 50, their
 * Ducking threshold 25, and their Nerve threshold 50.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  blastComposureDamage,
  moraleDamageOfFall,
  moraleWonByFall,
  shotComposureDamage,
} from '../../src/engine/mechanics/tactical-combat/strain.ts';
import {
  startTacticalCombat,
  tacticalShots,
  tacticalStrain,
  type TacticalShotOption,
} from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import { simOf } from '../../src/engine/mechanics/tactical-combat/tactical-sim.ts';
import type {
  TacticalCombatState,
  TacticalCombatant,
  TacticalLogEntry,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import type { ShotRandom } from '../../src/engine/mechanics/tactical-combat/tactical-ticks.ts';
import { isRejection } from '../../src/engine/result.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  CONTENT,
  DUCKING_AT,
  RULES,
  SEED,
  STEPS,
  STRAIN,
  TEST_CHARGE,
  TEST_FRAG,
  TEST_RIFLE,
  after,
  archetypesOf,
  at,
  begunByHand,
  bodiesOf,
  combatant,
  combatants,
  face,
  field,
  firesOf,
  fixedShots,
  goTo,
  ordered,
  reasonOf,
  rejected,
  scene,
  shootAt,
  withPiece,
  withValues,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';

/** What the tests read of a Game build, with a fight that wears on those in it. */
const STRAINING = { ...CONTENT, strain: STRAIN };

/** A fight in Plain view in which no Tactical AI decides, with the strain of the Fixture or with other values. */
const strained = (
  agents: readonly Placed[],
  enemies: readonly Placed[],
  values: Partial<typeof STRAIN> = {},
  map = field(),
): TacticalCombatState =>
  begunByHand(
    scene(map, agents, enemies, SEED, STRAINING, {
      strainParameters: { ...STRAIN, ...values },
    }),
  );

const FIRST: Placed = { tile: at(0, 3), values: { facing: 'east', carry: 'raised' } };
const OPPONENT: Placed = { tile: at(10, 3), values: { facing: 'west' } };

/** Values with which no strain goes by itself, so that a test sees what one event did. */
const STEADY = { composureFade: 0, stunFade: 0, fightExhaustion: 0 } as const;

type Entry<K extends TacticalLogEntry['kind']> = Extract<TacticalLogEntry, { kind: K }>;
const entriesOf = <K extends TacticalLogEntry['kind']>(state: TacticalCombatState, kind: K): Entry<K>[] =>
  state.log.filter((entry): entry is Entry<K> => entry.kind === kind);

function strainOf(state: TacticalCombatState, id: string) {
  const strain = tacticalStrain(STRAINING, state);
  if (isRejection(strain)) {
    throw new Error(strain.message);
  }
  return strain.find((item) => item.combatant === id)!;
}

/** Shots that each pass over what they are aimed at, by half the Spread and more, and hit nothing. */
const PASSING: ShotRandom = () => ({
  chance: () => false,
  uniform: (outcome, _lo, hi) => (outcome === 'tcombat.shot.bearing' ? 90_000 : hi),
  weighted: (outcome) => {
    throw new Error(`No value is fixed for ${outcome}.`);
  },
});

/** The state after the one Fire of a Snap shot of a Combatant whose weapon is raised and whose target lies ahead. */
const afterFire = (state: TacticalCombatState, by: string, target: string, random: ShotRandom) =>
  after(ordered(state, by, shootAt(target)), TEST_RIFLE.aimHalfTime + TICK, random);

describe('TSTRAIN: Load', () => {
  const laden = (strength: number): Placed => ({
    ...FIRST,
    values: { facing: 'east' },
    setup: { effectiveArmor: 20, explosives: { [TEST_FRAG.id]: 2 }, attributes: { strength } },
  });

  it('a Weapon of 4, an effective armor of 20, and two Explosives of 0.5 weigh 11, of which a Strength of 5 carries 25 with ease', () => {
    const state = strained([laden(500)], [OPPONENT]);
    expect(strainOf(state, A1)).toMatchObject({
      weightHundredths: 1100,
      carryingCapacityHundredths: 2500,
      paceLeft: 1,
    });
    // An Explosive that is used weighs nothing any more.
    const thrown = withValues(state, A1, { explosives: { [TEST_FRAG.id]: 1 } });
    expect(strainOf(thrown, A1).weightHundredths).toBe(1050);
  });

  it('a Combatant who carries more than their Carrying capacity loses as large a share of their pace, down to least_pace, and no Energy', () => {
    // A Strength of 2 carries 10, of which the weight above it is a tenth, and one of 1 less than half of the weight.
    const paceOf = (strength: number) => strainOf(strained([laden(strength)], [OPPONENT]), A1).paceLeft;
    expect(paceOf(200)).toBeCloseTo(0.9, 9);
    expect(paceOf(100)).toBe(STRAIN.leastPace / 100);
    const going = ordered(strained([laden(200)], [OPPONENT]), A1, goTo(at(2, 3)));
    const time = Math.round(STEPS.standard.straight / 0.9);
    expect(combatant(after(going, time - TICK), A1).tile).toEqual(at(0, 3));
    expect(combatant(after(going, time), A1)).toMatchObject({ tile: at(1, 3), energyHundredths: 5000 });
  });
});

describe('TSTRAIN: Energy', () => {
  const runner: Placed = { tile: at(0, 3), setup: { effectiveArmor: 20 }, values: { facing: 'east' } };
  const { sprint, standard } = STEPS;

  it('a straight Sprint step takes 1 and a diagonal one 1.41, no other Step takes any, and each Time Unit without a Sprint step gives 0.25 back, up to the Energy capacity', () => {
    const state = strained([runner], [{ ...OPPONENT, tile: at(10, 7) }]);
    expect(combatant(state, A1)).toMatchObject({ energyHundredths: 5000, winded: false });
    expect(strainOf(state, A1)).toMatchObject({
      energyCapacityHundredths: 5000,
      energyRecoveryHundredths: 25,
    });
    const running = ordered(state, A1, goTo(at(2, 3), 'sprint'));
    const energyAt = (time: number): number => combatant(after(running, time), A1).energyHundredths;
    expect(energyAt(sprint.straight - TICK)).toBe(5000);
    expect(energyAt(sprint.straight)).toBe(4900);
    // Nothing comes back while the second Sprint step is under way, nor in the Time Unit in which it ends.
    expect(energyAt(2 * sprint.straight - TICK)).toBe(4900);
    expect(energyAt(5 * TIME_UNIT)).toBe(4800);
    expect([6, 7, 20].map((units) => energyAt(units * TIME_UNIT))).toEqual([4825, 4850, 5000]);
    const diagonal = ordered(state, A1, goTo(at(1, 4), 'sprint'));
    expect(combatant(after(diagonal, sprint.diagonal), A1).energyHundredths).toBe(5000 - 141);
    for (const stepType of ['standard', 'cautious'] as const) {
      const spent = withValues(strained([runner], [OPPONENT], { energyRecovery: 0 }), A1, {
        energyHundredths: 3000,
      });
      // A Cautious step is made with the weapon raised.
      const time = TEST_RIFLE.raise + STEPS[stepType].straight;
      const walked = after(ordered(spent, A1, goTo(at(1, 3), stepType)), time);
      expect(combatant(walked, A1)).toMatchObject({ tile: at(1, 3), energyHundredths: 3000 });
    }
  });

  it('a Release of a thrown Explosive and a Blow take throw_energy and blow_energy, and a set or a launched one nothing', () => {
    const state = strained(
      [{ ...runner, setup: { explosives: { [TEST_FRAG.id]: 1, [TEST_CHARGE.id]: 1 } } }],
      [{ tile: at(1, 3), values: { facing: 'east' } }],
      { energyRecovery: 0 },
    );
    const throwing = ordered(state, A1, { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(5, 3) });
    expect(combatant(after(throwing, TEST_FRAG.releaseTime), A1).energyHundredths).toBe(5000 - 150);
    const setting = ordered(state, A1, { kind: 'bomb', explosive: TEST_CHARGE.id, tile: at(0, 3) });
    const set = after(setting, TEST_CHARGE.releaseTime);
    expect(entriesOf(set, 'release')).toHaveLength(1);
    expect(combatant(set, A1).energyHundredths).toBe(5000);
    const striking = ordered(state, A1, { kind: 'strike', target: E1 });
    expect(combatant(after(striking, RULES.blowTime), A1).energyHundredths).toBe(5000 - 300);
  });

  it('each level of Endurance is a part of the Energy capacity and of the Energy recovery', () => {
    const state = strained([{ ...runner, setup: { attributes: { endurance: 820 } } }], [OPPONENT]);
    expect(combatant(state, A1).energyHundredths).toBe(8200);
    expect(strainOf(state, A1)).toMatchObject({
      energyCapacityHundredths: 8200,
      energyRecoveryHundredths: 41,
    });
  });

  it('Out of breath: a Combatant without the Energy of a Sprint step is Winded, and runs by Standard steps until it has its breath back', () => {
    const state = strained([runner], [{ ...OPPONENT, tile: at(10, 7) }]);
    const spent = withValues(state, A1, { energyHundredths: 150 });
    const running = ordered(spent, A1, goTo(at(9, 3), 'sprint'));
    const winded = after(running, sprint.straight);
    expect(combatant(winded, A1)).toMatchObject({ tile: at(1, 3), winded: true });
    // Its next Step is under way for the time of a Standard step.
    const next = after(winded, TICK);
    expect(combatant(next, A1).action).toMatchObject({ kind: 'step', stepType: 'standard' });
    expect(combatant(after(winded, standard.straight), A1).tile).toEqual(at(2, 3));
    // It has its breath back once its Energy is a quarter of its Energy capacity.
    const resting = after(ordered(winded, A1, null), 2 * TIME_UNIT - (winded.time % TIME_UNIT));
    const almost = withValues(resting, A1, { energyHundredths: 1250 - 26, action: null });
    const before = after(almost, TIME_UNIT);
    expect(combatant(before, A1)).toMatchObject({ energyHundredths: 1249, winded: true });
    expect(combatant(after(before, TIME_UNIT), A1)).toMatchObject({ energyHundredths: 1274, winded: false });
  });
});

describe('TSTRAIN: Exhaustion of a fight', () => {
  it('rises with the Energy taken and with each Time Unit, and lowers the Energy recovery and adds Morale damage above exhaustion_free', () => {
    const state = strained([FIRST], [{ ...OPPONENT, tile: at(10, 7) }], { exertionExhaustion: 10 });
    // A Sprint step takes 1 Energy: 0.1 exhaustion, and 0.01 each Time Unit.
    const run = after(
      ordered(withValues(state, A1, { carry: 'lowered' }), A1, goTo(at(1, 3), 'sprint')),
      3 * TIME_UNIT,
    );
    expect(combatant(run, A1).exhaustionHundredths).toBe(10 + 3);
    const felt = (exhaustion: number) => {
      const { energyRecoveryHundredths, moraleDamageHundredths } = strainOf(
        withValues(strained([{ ...FIRST, setup: { exhaustion } }], [OPPONENT]), A1, {
          moraleDamageHundredths: 700,
        }),
        A1,
      );
      return [energyRecoveryHundredths, moraleDamageHundredths];
    };
    // 20 above it take a fifth of the Energy recovery, and add 10 to what the fight did to the Combatant.
    expect(felt(30)).toEqual([25, 700]);
    expect(felt(50)).toEqual([20, 1700]);
  });

  it('a Combatant whose exhaustion comes to collapse_exhaustion drops, and the Tactical log tells it', () => {
    const state = strained([FIRST, { tile: at(0, 0) }], [OPPONENT]);
    const full = 100 * STRAIN.collapseExhaustion;
    const dropped = after(withValues(state, A1, { exhaustionHundredths: full - 1 }), TIME_UNIT);
    expect(combatant(dropped, A1)).toMatchObject({ condition: 'incapacitated', unconscious: false });
    expect(entriesOf(dropped, 'collapsed')).toEqual([{ time: TIME_UNIT, kind: 'collapsed', combatant: A1 }]);
  });
});

describe('TSTRAIN: Composure damage', () => {
  it('a shot that hits does 10, and one that passes evenly less, down to nothing 1.5 Tiles away, whatever its damage and whoever is under fire', () => {
    for (const [effectiveWeaponDamage, composure] of [
      [14, 500],
      [30, 900],
    ] as const) {
      const state = strained(
        [{ ...FIRST, setup: { effectiveWeaponDamage } }],
        [{ ...OPPONENT, setup: { attributes: { composure } } }],
      );
      const sim = simOf(state, STRAINING);
      const [shooter, unit] = sim.units as [(typeof sim.units)[0], (typeof sim.units)[0]];
      const does = [0, 0.5, 0.75, 1.5, 2].map((distance) =>
        shotComposureDamage(sim, shooter, unit, distance),
      );
      expect(does).toEqual([1000, 666, 500, 0, 0]);
      expect(strainOf(state, E1).duckingThresholdHundredths).toBe(5 * composure);
    }
  });

  it('a shot presses on each opponent it passes near, whether it hits it or not, and on none of the side of its shooter', () => {
    // A second Agent stands right beside the line of the shot, and so does a second Enemy.
    const state = strained(
      [FIRST, { tile: at(5, 4) }],
      [OPPONENT, { tile: at(5, 2) }, { tile: at(5, 6) }],
      STEADY,
    );
    for (const [random, hit] of [
      [PASSING, 'nothing'],
      [fixedShots(true, 5), 'target'],
    ] as const) {
      const shot = afterFire(state, A1, E1, random);
      expect(firesOf(shot)[0]!.shots[0]!.hit).toBe(hit);
      const damage = (id: string) => combatant(shot, id).composureDamageHundredths;
      // A third of the 10 one Tile away with a radius of 1.5.
      expect(damage(E1)).toBe(1000);
      expect(damage('enemies-2')).toBeGreaterThan(250);
      expect(damage('enemies-2')).toBeLessThan(420);
      expect(damage('enemies-3')).toBe(0);
      expect(damage(A1)).toBe(0);
      expect(damage(A2)).toBe(0);
    }
  });

  it('a shot does only the share ducking_composure_share of that to one who is Ducking already', () => {
    const state = strained([FIRST], [OPPONENT]);
    const does = (composureDamageHundredths: number, ducking: boolean): number => {
      const sim = simOf(withValues(state, E1, { composureDamageHundredths, ducking }), STRAINING);
      const [shooter, unit] = sim.units as [(typeof sim.units)[0], (typeof sim.units)[0]];
      return shotComposureDamage(sim, shooter, unit, 0);
    };
    expect([does(0, false), does(DUCKING_AT, true)]).toEqual([1000, 250]);
  });

  it('a shot that a Wall stops presses on nobody far behind it, and the pellets of one Fire share what a shot does', () => {
    const behind = { tile: at(6, 3) };
    const state = strained(
      [{ ...FIRST, setup: { weapon: 'test_shotgun', effectiveWeaponDamage: 16 } }],
      [
        {
          tile: at(3, 3),
          values: { facing: 'west' },
          setup: { attributes: { toughness: 9000 } },
        },
        behind,
      ],
      STEADY,
    );
    const shot = after(ordered(state, A1, shootAt(E1)), 12 + TICK, fixedShots(true, 2));
    expect(firesOf(shot)[0]!.shots).toHaveLength(8);
    // They end 3 Tiles short of the second Enemy.
    expect(combatant(shot, E1).composureDamageHundredths).toBe(1000);
    expect(combatant(shot, 'enemies-2').composureDamageHundredths).toBe(0);
  });

  it('a Blast does 40, evenly less the farther off, to the Combatants of either side within blast_reach × its blast_radius', () => {
    const sim = simOf(strained([FIRST], [OPPONENT]), STRAINING);
    expect([0, 3.5, 7].map((distance) => blastComposureDamage(sim, 3.5, distance))).toEqual([4000, 2000, 0]);
    const thrower: Placed = {
      tile: at(0, 3),
      values: { facing: 'east' },
      setup: { explosives: { test_frag: 1 } },
    };
    const blown = after(
      ordered(strained([thrower], [OPPONENT], STEADY), A1, {
        kind: 'bomb',
        explosive: TEST_FRAG.id,
        tile: at(5, 3),
      }),
      TEST_FRAG.releaseTime + 5 * 8 + TEST_FRAG.fuse,
    );
    expect(entriesOf(blown, 'blast')).toHaveLength(1);
    // Each stands 5 Tiles from the Blast point, beyond the blast_radius of 3.5: 40 × (1 − 5 / 7).
    for (const id of [A1, E1]) {
      expect(combatant(blown, id)).toMatchObject({ composureDamageHundredths: 1142, healthHundredths: 3000 });
    }
  });

  it('is at most twice the Ducking threshold, and fades by the share composure_fade of the threshold in each Time Unit', () => {
    const pressed = (composureDamageHundredths: number, values: Partial<typeof STRAIN> = {}) =>
      withValues(strained([FIRST], [OPPONENT], values), E1, { composureDamageHundredths });
    const full = afterFire(pressed(2 * DUCKING_AT - 1, STEADY), A1, E1, PASSING);
    expect(combatant(full, E1).composureDamageHundredths).toBe(2 * DUCKING_AT);
    // 1.4% of the threshold of 25.
    const fades = [1, 2, 3].map(
      (units) => combatant(after(pressed(80), units * TIME_UNIT), E1).composureDamageHundredths,
    );
    expect(fades).toEqual([45, 10, 0]);
  });

  it('widens the Firing cone of a Combatant and lengthens their Steps bit by bit, until they are Ducking', () => {
    const steady = strained([FIRST], [OPPONENT], STEADY);
    const pressed = (share: number) =>
      withValues(steady, A1, { composureDamageHundredths: share * DUCKING_AT });
    const factors = (share: number) => {
      const { spreadFactor, stepFactor } = strainOf(pressed(share), A1);
      return [spreadFactor, stepFactor];
    };
    expect(factors(0)).toEqual([1, 1]);
    expect(factors(0.4)).toEqual([1.2, 1.1]);
    expect(factors(1)).toEqual([1.5, 1.25]);
    expect(factors(2)).toEqual([1.5, 1.25]);
    // The Spread of a Snap shot of the Test rifle is 7.75, and the Standard step lasts 40 Ticks.
    expect(firesOf(afterFire(pressed(0.4), A1, E1, PASSING))[0]!.spread).toBeCloseTo(7.75 * 1.2, 9);
    const going = ordered(withValues(pressed(0.4), A1, { carry: 'lowered' }), A1, goTo(at(1, 3)));
    expect(combatant(after(going, 44 - TICK), A1).tile).toEqual(at(0, 3));
    expect(combatant(after(going, 44), A1).tile).toEqual(at(1, 3));
    // Opening a Door takes no longer.
    const map = withPiece(field(), at(0, 3), 'east', 'door');
    const door = withValues(strained([FIRST], [OPPONENT], STEADY, map), A1, {
      composureDamageHundredths: 0.4 * DUCKING_AT,
      carry: 'lowered',
    });
    const opening = ordered(door, A1, goTo(at(1, 3)));
    expect(combatant(after(opening, 44 + 40 - TICK), A1).tile).toEqual(at(0, 3));
    expect(combatant(after(opening, 44 + 40), A1).tile).toEqual(at(1, 3));
  });
});

describe('TSTRAIN and TCOMBAT: Ducking', () => {
  const ducked = (state: TacticalCombatState, id = A1): TacticalCombatState =>
    after(withValues(state, id, { composureDamageHundredths: DUCKING_AT }), TICK);

  it('lasts from a Composure damage of the Ducking threshold until one of at most the share ducking_end of it', () => {
    const state = strained([FIRST], [OPPONENT], { composureFade: 4000 });
    const below = after(withValues(state, A1, { composureDamageHundredths: DUCKING_AT - 1 }), TICK);
    expect(combatant(below, A1).ducking).toBe(false);
    const down = ducked(state);
    expect(combatant(down, A1).ducking).toBe(true);
    expect(combatant(after(down, 2 * TIME_UNIT - 2 * TICK), A1)).toMatchObject({
      composureDamageHundredths: 1500,
      ducking: true,
    });
    expect(combatant(after(down, 2 * TIME_UNIT - TICK), A1)).toMatchObject({
      composureDamageHundredths: 500,
      ducking: false,
    });
  });

  it('the Combatant does not kneel up, takes its Lean back, and kneels, where it has no Go to', () => {
    const map = withPiece(field(), at(0, 3), 'east', 'half_wall');
    const kneeling: Placed = { tile: at(0, 3), values: { facing: 'east', carry: 'raised', kneeling: true } };
    const state = strained([kneeling], [OPPONENT], STEADY, map);
    const upOf = (now: TacticalCombatState) => bodiesOf(now).find((body) => body.combatant === A1)!.kneelsUp;
    expect(upOf(state)).toBe(true);
    expect(upOf(ducked(state))).toBe(false);
    const leaning = strained(
      [{ tile: at(2, 5), values: { facing: 'east', carry: 'raised', lean: 'south' } }],
      [OPPONENT],
      STEADY,
    );
    const back = after(ducked(leaning), RULES.leanTime);
    expect(combatant(back, A1)).toMatchObject({ lean: null, kneeling: false });
    const down = after(back, RULES.kneelTime);
    expect(combatant(down, A1)).toMatchObject({ lean: null, kneeling: true });
    expect(combatant(after(down, 3 * TIME_UNIT), A1).action).toBeNull();
  });

  it('a Kneeling one lies low: hardly a shot over a Half-wall hits it, and one past the end of the Half-wall does', () => {
    const map = withPiece(field(), at(6, 3), 'west', 'half_wall');
    const behind: Placed = { tile: at(6, 3), values: { facing: 'west', kneeling: true, carry: 'raised' } };
    const hitChances = (from: Placed['tile'], ducks: boolean) => {
      const asked = { strainParameters: { ...STRAIN, ...STEADY } };
      const state = begunByHand(scene(map, [{ ...FIRST, tile: from }], [behind], SEED, STRAINING, asked));
      const shots = tacticalShots(STRAINING, ducks ? ducked(state, E1) : state, A1, from);
      return (shots as readonly TacticalShotOption[]).flatMap((shot) =>
        shot.fires.map((fire) => fire.hitChance),
      );
    };
    const front = at(0, 3);
    const aside = at(6, 7);
    // Hit chances are in thousandths. The least is that of the Hip shot, to which the Half-wall hides the most.
    expect(Math.min(...hitChances(front, false))).toBeGreaterThan(20);
    expect(Math.max(...hitChances(front, true))).toBeLessThan(10);
    expect(Math.min(...hitChances(aside, true))).toBeGreaterThan(200);
  });

  it('breaks off an Aim, and the Shoot waits for its Aim and goes on once the Combatant is Ducking no more', () => {
    const state = strained([FIRST], [OPPONENT], STEADY);
    const aiming = after(ordered(state, A1, shootAt(E1)), 5);
    expect(combatant(aiming, A1).action?.kind).toBe('aim');
    const held = ducked(aiming);
    expect(combatant(held, A1).action).toBeNull();
    const waiting = after(held, 20 * TIME_UNIT);
    expect(combatant(waiting, A1)).toMatchObject({ order: { kind: 'shoot', target: E1 }, kneeling: true });
    expect(firesOf(waiting)).toHaveLength(0);
    const free = after(withValues(waiting, A1, { composureDamageHundredths: 0 }), TICK);
    const shot = after(free, TEST_RIFLE.aimHalfTime + TICK, fixedShots(true, 5));
    expect(firesOf(shot)).toHaveLength(1);
  });

  it('a Go to stands the Combatant up and takes it on, and a Face waits for a Lean out and for a Stand up', () => {
    const state = ducked(strained([FIRST], [OPPONENT], STEADY));
    const kneeling = withValues(state, A1, { kneeling: true, carry: 'lowered', action: null });
    const going = after(ordered(kneeling, A1, goTo(at(1, 3))), RULES.standUpTime + 50 + 10);
    expect(combatant(going, A1)).toMatchObject({ tile: at(1, 3), kneeling: false, ducking: true });
    const facing = after(
      ordered(withValues(kneeling, A1, { carry: 'raised' }), A1, face('north')),
      10 * TIME_UNIT,
    );
    expect(combatant(facing, A1)).toMatchObject({ kneeling: true, order: { kind: 'face' } });
  });
});

describe('TSTRAIN: Morale damage', () => {
  it('the fall of one of a side of up to 8 does 20 to each of the others who sees it and takes 10 off each opponent, and that of one of a side of 40 does 4 and takes 2 off', () => {
    const sim = simOf(strained([FIRST], [OPPONENT]), STRAINING);
    expect([1, 8, 40].map((of) => moraleDamageOfFall(sim, of))).toEqual([2000, 2000, 400]);
    expect([1, 8, 40].map((of) => moraleWonByFall(sim, of))).toEqual([1000, 1000, 200]);
  });

  it('a fall shakes the others of its side and heartens its opponents, each only where its Tile would have the one that fell in sight', () => {
    const map = withPiece(withPiece(field(), at(1, 0), 'south', 'wall'), at(0, 0), 'south', 'wall');
    const state = strained(
      [FIRST, { tile: at(0, 2) }, { tile: at(0, 0) }],
      [OPPONENT, { tile: at(10, 2) }],
      STEADY,
      map,
    );
    const low = ['agents-2', 'agents-3', E1, 'enemies-2'].reduce(
      (now, id) => withValues(now, id, { moraleDamageHundredths: 3000 }),
      withValues(state, A1, { healthHundredths: 500 }),
    );
    const fell = after(
      ordered(withValues(low, E1, { carry: 'raised' }), E1, shootAt(A1)),
      TEST_RIFLE.aimHalfTime + TICK,
      fixedShots(true, 5),
    );
    expect(combatant(fell, A1).condition).toBe('dead');
    const damage = (id: string) => combatant(fell, id).moraleDamageHundredths;
    expect(damage(A2)).toBe(5000);
    expect(damage('agents-3')).toBe(3000);
    expect(damage(E1)).toBe(2000);
    expect(damage('enemies-2')).toBe(2000);
  });

  it('a wound does wound_morale_damage × Health removed / most Health, whatever the Willpower, and the event that leaves none takes off no more than there is', () => {
    for (const willpower of [500, 900]) {
      const state = strained([FIRST], [{ ...OPPONENT, setup: { attributes: { willpower } } }], STEADY);
      expect(combatant(afterFire(state, A1, E1, fixedShots(true, 5)), E1)).toMatchObject({
        healthHundredths: 2500,
        moraleDamageHundredths: 666,
      });
      expect(strainOf(state, E1).nerveThresholdHundredths).toBe(10 * willpower);
    }
  });

  it('the first sight of a Combatant with a terror does as much Morale damage to each opponent who is there to see them, once', () => {
    const state = begunByHand(
      scene(
        field(),
        [{ tile: at(0, 3), values: { facing: 'east' } }],
        [{ tile: at(6, 3), setup: { terror: 25 }, values: { facing: 'east' } }],
        SEED,
        STRAINING,
        { plainView: false },
      ),
    );
    const seen = after(state, 10 * TIME_UNIT);
    expect(combatant(seen, E1)).toMatchObject({ spotted: true });
    expect(combatant(seen, A1).moraleDamageHundredths).toBe(2500);
    const lost = after(withValues(seen, A1, { facing: 'west' }), TIME_UNIT);
    expect(combatant(lost, E1).spotted).toBe(false);
    const again = after(withValues(lost, A1, { facing: 'east' }), 10 * TIME_UNIT);
    expect(combatant(again, E1).spotted).toBe(true);
    expect(combatant(again, A1).moraleDamageHundredths).toBe(2500);
  });
});

describe('TSTRAIN: Losing one’s nerve', () => {
  /** A fight in which E1 has some Morale damage and then a wound of a third of their Health, which does 20 more. */
  const shaken = (
    moraleDamage: number,
    values: Partial<typeof STRAIN> = {},
    enemy: Placed = OPPONENT,
    map = field(),
  ): TacticalCombatState => {
    const state = strained(
      [FIRST, { tile: at(0, 0) }],
      [enemy],
      { ...STEADY, woundMoraleDamage: 6000, ...values },
      map,
    );
    const before = withValues(state, E1, { moraleDamageHundredths: moraleDamage });
    return afterFire(before, A1, E1, fixedShots(true, 10));
  };
  const only = (kind: 'freezing' | 'fleeing' | 'firingWildly') => ({
    freezingWeight: kind === 'freezing' ? 1 : 0,
    fleeingWeight: kind === 'fleeing' ? 1 : 0,
    firingWildlyWeight: kind === 'firingWildly' ? 1 : 0,
  });

  it('at a Nerve threshold of 50 Morale damage that rises from 40 to 60 brings the Probability 10 / 50, and Morale damage that rises from 70 to 90 brings 40 / 50', () => {
    const checks = (moraleDamage: number) =>
      entriesOf(shaken(moraleDamage), 'nerve').map((entry) => entry.probability);
    expect(checks(4000)).toEqual([200]);
    expect(checks(7000)).toEqual([800]);
    // Not at the threshold, and not without new Morale damage.
    expect(checks(3000)).toEqual([]);
    const quiet = withValues(strained([FIRST], [OPPONENT], STEADY), E1, { moraleDamageHundredths: 9000 });
    expect(entriesOf(after(quiet, 5 * TIME_UNIT), 'nerve')).toEqual([]);
  });

  it('a Nerve check that is passed leaves the Combatant as it was, and one that is failed has it do one of the three, by their weights', () => {
    const outcomes = new Map<string | null, number>();
    for (let place = 0; place < 60; place += 1) {
      const state = begunByHand(
        scene(field(), [FIRST, { tile: at(0, 0) }], [OPPONENT], `nerve-${place}`, STRAINING, {
          strainParameters: { ...STRAIN, ...STEADY, woundMoraleDamage: 6000, firingWildlyWeight: 0 },
        }),
      );
      const before = withValues(state, E1, { moraleDamageHundredths: 5500 });
      const done = afterFire(before, A1, E1, fixedShots(true, 10));
      const [check] = entriesOf(done, 'nerve');
      expect(check).toMatchObject({ probability: 500 });
      outcomes.set(check!.outcome, (outcomes.get(check!.outcome) ?? 0) + 1);
      expect(combatant(done, E1).unnerved?.kind ?? null).toBe(check!.outcome);
    }
    expect([...outcomes.keys()].sort()).toEqual(['fleeing', 'freezing', null]);
    expect(outcomes.get(null)).toBeGreaterThan(15);
    expect(outcomes.get(null)).toBeLessThan(45);
  });

  it('Freezing: no Tactical order, Ducking whatever the Composure damage, and no Order input, until unnerved_time has passed', () => {
    const state = strained(
      [FIRST, { tile: at(0, 0) }],
      [{ ...OPPONENT, values: { facing: 'west', carry: 'raised' } }],
      { ...STEADY, ...only('freezing'), woundMoraleDamage: 6000 },
    );
    const busy = ordered(withValues(state, E1, { moraleDamageHundredths: 8000 }), E1, goTo(at(10, 0)));
    const frozen = afterFire(withValues(busy, E1, {}), A1, E1, fixedShots(true, 10));
    const { time } = frozen;
    expect(combatant(frozen, E1)).toMatchObject({
      moraleDamageHundredths: 10_000,
      order: null,
      unnerved: { kind: 'freezing', until: time + STRAIN.unnervedTime },
    });
    expect(rejected(frozen, { kind: 'order', combatant: E1, order: goTo(at(10, 0)) })).toBe('unnerved');
    expect(rejected(frozen, { kind: 'order', combatant: E1, order: null })).toBe('unnerved');
    expect(combatant(after(frozen, 10 * TIME_UNIT), E1)).toMatchObject({ kneeling: true, order: null });
    expect(combatant(after(frozen, STRAIN.unnervedTime - TICK), E1).unnerved).not.toBeNull();
    // It has its wits again, with four fifths of its Nerve threshold.
    const rallied = after(frozen, STRAIN.unnervedTime);
    expect(combatant(rallied, E1)).toMatchObject({
      unnerved: null,
      order: null,
      moraleDamageHundredths: 4000,
    });
    expect(combatant(ordered(rallied, E1, goTo(at(10, 0))), E1).order).toMatchObject({ kind: 'goTo' });
  });

  it('what the exhaustion of a Combatant adds counts in the Morale damage with which they have their wits again', () => {
    const tired = withValues(shaken(8000, only('freezing')), E1, { exhaustionHundredths: 8000 });
    const rallied = after(tired, STRAIN.unnervedTime);
    // 50 above exhaustion_free add 25.
    expect(combatant(rallied, E1).moraleDamageHundredths).toBe(4000 - 2500);
    expect(strainOf(rallied, E1).moraleDamageHundredths).toBe(4000);
  });

  it('Fleeing: it runs to the nearest Tile of the Starting area of its side, and is Freezing once it is there', () => {
    const fleeing = shaken(8000, only('fleeing'), { tile: at(6, 2), values: { facing: 'west' } });
    expect(combatant(fleeing, E1)).toMatchObject({ unnerved: { kind: 'fleeing' }, order: null });
    const running = after(fleeing, TICK);
    expect(combatant(running, E1).order).toMatchObject({ kind: 'goTo', tile: at(10, 2), stepType: 'sprint' });
    let there = running;
    for (let tick = 0; tick < 400 && combatant(there, E1).unnerved?.kind === 'fleeing'; tick += 1) {
      there = after(there, TICK);
    }
    expect(combatant(there, E1)).toMatchObject({
      tile: at(10, 2),
      unnerved: { kind: 'freezing', until: fleeing.time + STRAIN.unnervedTime },
    });
  });

  it('Firing wildly: one Shoot after another at the nearest opponent to which it has a Line of fire, by the Shot type with the most Fires', () => {
    // The nearest Agent stands behind a Wall, so the next one is shot at.
    const map = withPiece(withPiece(field(), at(7, 0), 'east', 'wall'), at(7, 0), 'south', 'wall');
    const state = strained(
      [FIRST, { tile: at(7, 0) }],
      [OPPONENT],
      { ...STEADY, ...only('firingWildly'), woundMoraleDamage: 6000 },
      map,
    );
    const shakenOne = withValues(state, E1, { moraleDamageHundredths: 8000 });
    const wild = afterFire(shakenOne, A1, E1, fixedShots(true, 10));
    expect(combatant(wild, E1).unnerved?.kind).toBe('firingWildly');
    const shooting = after(wild, 30 * TIME_UNIT, PASSING);
    const fires = firesOf(shooting).filter((fire) => fire.shooter === E1);
    expect(fires.length).toBeGreaterThan(6);
    expect(fires.every((fire) => fire.target === A1 && fire.shotType === 'burst')).toBe(true);
    // With the one behind the Wall alone there is nobody to shoot at: it does nothing, and is not Ducking.
    const alone = after(withValues(wild, A1, { healthHundredths: 0 }), 10 * TIME_UNIT, PASSING);
    expect(firesOf(alone).filter((fire) => fire.shooter === E1)).toHaveLength(0);
    expect(combatant(alone, E1)).toMatchObject({ order: null, kneeling: false });
  });
});

describe('TSTRAIN: Stun', () => {
  const stunned = (values: Partial<TacticalCombatant>): TacticalCombatState =>
    withValues(strained([FIRST], [OPPONENT, { tile: at(10, 0) }]), E1, {
      healthHundredths: 2000,
      ...values,
    });

  it('with a Health of 20 and a Stun of 24 a Combatant is Unconscious for 140 Time Units', () => {
    const hit = after(stunned({ stunHundredths: 2410, carry: 'raised' }), TICK);
    // In the Tick that leaves it so it is out of the fight, with no Tactical order, and no opponent sees it stand.
    expect(combatant(hit, E1)).toMatchObject({ condition: 'incapacitated', unconscious: true, order: null });
    expect(entriesOf(hit, 'unconscious')).toEqual([{ time: TICK, kind: 'unconscious', combatant: E1 }]);
    const start = after(hit, TIME_UNIT - TICK);
    expect(combatant(start, E1).stunHundredths).toBe(2400);
    expect(combatant(after(start, 139 * TIME_UNIT), E1)).toMatchObject({ unconscious: true });
    const woken = after(start, 140 * TIME_UNIT);
    expect(combatant(woken, E1)).toMatchObject({
      condition: 'ableToFight',
      unconscious: false,
      stunHundredths: 1000,
      kneeling: true,
      lean: null,
      carry: 'lowered',
      order: null,
      spotted: true,
    });
    expect(entriesOf(woken, 'cameTo')).toEqual([{ time: woken.time, kind: 'cameTo', combatant: E1 }]);
  });

  it('a Stun below the Health knocks nobody out, and a wound makes it enough', () => {
    const dazed = after(stunned({ stunHundredths: 1900 }), TICK);
    expect(combatant(dazed, E1).unconscious).toBe(false);
    expect(combatant(after(withValues(dazed, E1, { healthHundredths: 1900 }), TICK), E1).unconscious).toBe(
      true,
    );
  });

  it('it comes to only once no other Combatant stands on its Tile', () => {
    const out = withValues(after(stunned({ stunHundredths: 2400 }), TICK), E1, { stunHundredths: 1000 });
    const trodden = after(withValues(out, 'enemies-2', { tile: at(10, 3) }), 2 * TIME_UNIT);
    expect(combatant(trodden, E1).unconscious).toBe(true);
    const free = after(ordered(trodden, 'enemies-2', goTo(at(10, 2))), 5 * TIME_UNIT);
    expect(combatant(free, E1)).toMatchObject({ unconscious: false, condition: 'ableToFight' });
  });

  it('a side all of whose Combatants are Unconscious is out of the fight', () => {
    const state = strained([FIRST], [OPPONENT]);
    const out = after(withValues(state, A1, { stunHundredths: 3000 }), TICK);
    expect(out).toMatchObject({ stage: 'ended', outcome: 'Wiped' });
  });
});

describe('TSTRAIN: in the state and in the Session API', () => {
  it('a Combatant that is invincible has all its Energy throughout, and no Composure damage, no Morale damage, and no Stun', () => {
    const state = strained([FIRST, { tile: at(10, 2) }], [{ ...OPPONENT, setup: { invincible: true } }], {
      blowStun: 50,
    });
    const shot = afterFire(state, A1, E1, fixedShots(true, 10));
    const running = after(ordered(shot, E1, goTo(at(10, 7), 'sprint')), 12 * TIME_UNIT);
    expect(combatant(running, E1)).toMatchObject({
      tile: at(10, 7),
      energyHundredths: 5000,
      exhaustionHundredths: 0,
      composureDamageHundredths: 0,
      moraleDamageHundredths: 0,
      stunHundredths: 0,
    });
  });

  it('a setup holds TacticalStrainParameters that stand for the Tactical combat, within the limits of each', () => {
    const setup = { map: field(), agents: combatants(1), enemies: combatants(1), seed: SEED };
    const heavy = { ...STRAIN, carryingCapacity: 1000 };
    expect(startTacticalCombat(CONTENT, { ...setup, strainParameters: heavy })).toMatchObject({
      strain: heavy,
    });
    for (const wrong of [
      { carryingCapacity: 0 },
      { leastPace: 0 },
      { leastPace: 101 },
      { energyCapacity: 0 },
      { windedShare: 101 },
      { recoveryLoss: 101 },
      { composureDamageRadius: 0 },
      { blastReach: 0 },
      { duckingComposureShare: 101 },
      { duckingThreshold: 0 },
      { duckingEnd: 100 },
      { nerveThreshold: 0 },
      { unnervedTime: 0 },
      { rallyShare: 101 },
      { freezingWeight: 0, fleeingWeight: 0, firingWildlyWeight: 0 },
      { wakingShare: 101 },
    ]) {
      const started = startTacticalCombat(CONTENT, { ...setup, strainParameters: { ...STRAIN, ...wrong } });
      expect(reasonOf(started), JSON.stringify(wrong)).toBe('value_not_permitted');
    }
  });

  it('getTacticalStrainParameters and getTacticalStrain return the values of the Game build and what follows from them', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const { type: _type, id: _id, ...values } = gdrs.tacticalStrainParameters;
    expect(ok(tools.getTacticalStrainParameters())).toEqual(values);
    const [map] = ok(tools.getCombatMaps());
    const trained = { ...archetypesOf('agents', 1)[0]!, attributes: { toughness: 300 } };
    const setup = { map: map!, agents: [trained], enemies: [trained], seed: SEED };
    const state = ok(tools.startTacticalCombat(setup));
    const strain = ok(tools.getTacticalStrain(state));
    expect(strain.map((item) => item.combatant)).toEqual([A1, E1]);
    expect(strain[0]).toMatchObject({
      energyCapacityHundredths: 5 * gdrs.tacticalStrainParameters.energyCapacity,
      moraleDamageHundredths: 0,
      spreadFactor: 1,
      stepFactor: 1,
    });
    expect(tools.getTacticalStrain({} as TacticalCombatState).ok).toBe(false);
  });
});
