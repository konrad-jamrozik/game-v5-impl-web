/**
 * Tests of TSTRAIN, what a Tactical combat does to a Combatant besides wounding it, and of TCOMBAT: Held back, what it
 * keeps the Combatant from.
 *
 * The Fixture values are those of the worked examples of TSTRAIN. The scenes are in Plain view and turn the Tactical AI
 * of both sides off, so that each Combatant does only what an Order input has it do.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  blastSuppression,
  moraleLostByFall,
  shotSuppression,
} from '../../src/engine/mechanics/combat-v2/strain.ts';
import {
  startTacticalCombat,
  tacticalShots,
  tacticalStrain,
  type TacticalShotOption,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { simOf } from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  TacticalCombatState,
  TacticalCombatant,
  TacticalLogEntry,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import type { ShotRandom } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
import { isRejection } from '../../src/engine/result.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  CONTENT,
  RULES,
  SEED,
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

/** What the tests read of a Game build, with the strain of the worked examples. */
const STRAINING = { ...CONTENT, strain: STRAIN };

/**
 * A fight in Plain view in which no Tactical AI decides, with the strain of the worked examples or with other values.
 */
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
const STEADY = { suppressionFade: 0, stunFade: 0, fightExhaustion: 0 } as const;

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
  it('the worked example: a Weapon of 4, an effective armor of 20, and two Explosives of 0.5 weigh 11, a Relative Load of 0.27', () => {
    const laden = (strength: number): Placed => ({
      ...FIRST,
      setup: { effectiveArmor: 20, explosives: { [TEST_FRAG.id]: 2 }, attributes: { strength } },
    });
    const state = strained([laden(100)], [OPPONENT]);
    expect(strainOf(state, A1)).toMatchObject({ weightHundredths: 1100, relativeLoadHundredths: 27 });
    // Twice the Attribute factor carries twice as much.
    expect(strainOf(strained([laden(400)], [OPPONENT]), A1).relativeLoadHundredths).toBe(13);
    // An Explosive that is used weighs nothing any more.
    const thrown = withValues(state, A1, { explosives: { [TEST_FRAG.id]: 1 } });
    expect(strainOf(thrown, A1)).toMatchObject({ weightHundredths: 1050, relativeLoadHundredths: 26 });
  });
});

describe('TSTRAIN: Energy', () => {
  // The worked example has a Relative Load of 0.25: a Weapon of 4 and an effective armor of 20.
  const runner: Placed = { tile: at(0, 3), setup: { effectiveArmor: 20 }, values: { facing: 'east' } };
  const { sprintStep, standardStep } = RULES;

  it('the worked example: a straight Sprint step takes 2.5, and each Time Unit gives 0.16 back, up to the Energy capacity', () => {
    const state = strained([runner], [{ ...OPPONENT, tile: at(10, 7) }]);
    expect(combatant(state, A1)).toMatchObject({ energyHundredths: 10_000, winded: false });
    expect(strainOf(state, A1)).toMatchObject({
      relativeLoadHundredths: 25,
      energyCapacityHundredths: 10_000,
      energyRecoveryHundredths: 16,
    });
    const running = ordered(state, A1, goTo(at(9, 3), 'sprint'));
    const energyAt = (time: number): number => combatant(after(running, time), A1).energyHundredths;
    expect(energyAt(sprintStep.stepTime - TICK)).toBe(10_000);
    expect(energyAt(sprintStep.stepTime)).toBe(9750);
    expect(energyAt(3 * TIME_UNIT)).toBe(9766);
    expect(energyAt(2 * sprintStep.stepTime)).toBe(9750 + 2 * 16 - 250);
    // A diagonal Step takes as much more as it takes longer.
    const diagonal = ordered(state, A1, goTo(at(1, 4), 'sprint'));
    expect(combatant(after(diagonal, sprintStep.diagonalStepTime), A1).energyHundredths).toBe(
      10_000 - Math.floor((250 * sprintStep.diagonalStepTime) / sprintStep.stepTime),
    );
  });

  it('a Release of a thrown Explosive and a Blow take throw_energy and blow_energy, and a set or a launched one nothing', () => {
    const state = strained(
      [{ ...runner, setup: { explosives: { [TEST_FRAG.id]: 1, [TEST_CHARGE.id]: 1 } } }],
      [{ tile: at(1, 3), values: { facing: 'east' } }],
      { energyRecovery: 0 },
    );
    // A Weapon of 4 and two Explosives of 0.5 are a Relative Load of 0.12.
    expect(strainOf(state, A1).relativeLoadHundredths).toBe(12);
    const throwing = ordered(state, A1, { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(5, 3) });
    expect(combatant(after(throwing, TEST_FRAG.releaseTime), A1).energyHundredths).toBe(10_000 - 336);
    const setting = ordered(state, A1, { kind: 'bomb', explosive: TEST_CHARGE.id, tile: at(0, 3) });
    const set = after(setting, TEST_CHARGE.releaseTime);
    expect(entriesOf(set, 'release')).toHaveLength(1);
    expect(combatant(set, A1).energyHundredths).toBe(10_000);
    const striking = ordered(state, A1, { kind: 'strike', target: E1 });
    expect(combatant(after(striking, RULES.blowTime), A1).energyHundredths).toBe(10_000 - 672);
  });

  it('endurance: its Attribute factor multiplies the Energy capacity and the Energy recovery', () => {
    const state = strained([{ ...runner, setup: { attributes: { endurance: 225 } } }], [OPPONENT]);
    expect(combatant(state, A1).energyHundredths).toBe(15_000);
    expect(strainOf(state, A1)).toMatchObject({
      energyCapacityHundredths: 15_000,
      energyRecoveryHundredths: 24,
    });
  });

  it('Out of breath: a Combatant without the Energy of a Sprint step is Winded, and runs by Standard steps until it has its breath back', () => {
    const state = strained([runner], [{ ...OPPONENT, tile: at(10, 7) }]);
    const spent = withValues(state, A1, { energyHundredths: 400 });
    const running = ordered(spent, A1, goTo(at(9, 3), 'sprint'));
    const winded = after(running, sprintStep.stepTime);
    expect(combatant(winded, A1)).toMatchObject({ tile: at(1, 3), winded: true });
    // Its next Step is under way for the time of a Standard step.
    const next = after(winded, TICK);
    expect(combatant(next, A1).action).toMatchObject({ kind: 'step', stepType: 'standard' });
    expect(combatant(after(winded, standardStep.stepTime), A1).tile).toEqual(at(2, 3));
    // It has its breath back once its Energy is a quarter of its Energy capacity.
    const resting = ordered(winded, A1, null);
    const almost = withValues(resting, A1, { energyHundredths: 2500 - 17, action: null });
    const before = after(almost, TIME_UNIT - (almost.time % TIME_UNIT));
    expect(combatant(before, A1)).toMatchObject({ energyHundredths: 2499, winded: true });
    expect(combatant(after(before, TIME_UNIT), A1)).toMatchObject({ energyHundredths: 2515, winded: false });
  });
});

describe('TSTRAIN: Exhaustion of a fight', () => {
  it('rises with the Energy taken and with each Time Unit, and lowers the Energy recovery and the Maximum Morale above exhaustion_free', () => {
    const state = strained([FIRST], [{ ...OPPONENT, tile: at(10, 7) }], {
      exertionExhaustion: 10,
      energyRecovery: 100,
    });
    // A Weapon of 4 alone is a Relative Load of 0.1, so a Sprint step takes 2.2: 0.22 exhaustion, and 0.01 each Time
    // Unit.
    const run = after(
      ordered(withValues(state, A1, { carry: 'lowered' }), A1, goTo(at(1, 3), 'sprint')),
      3 * TIME_UNIT,
    );
    expect(combatant(run, A1).exhaustionHundredths).toBe(22 + 3);
    const tired = strained([{ ...FIRST, setup: { exhaustion: 50 } }], [OPPONENT], { energyRecovery: 100 });
    expect(strainOf(tired, A1)).toMatchObject({
      energyRecoveryHundredths: 80,
      maximumMoraleHundredths: 9000,
    });
    expect(combatant(tired, A1).moraleHundredths).toBe(9000);
    const rested = strained([{ ...FIRST, setup: { exhaustion: 30 } }], [OPPONENT], { energyRecovery: 100 });
    expect(strainOf(rested, A1)).toMatchObject({
      energyRecoveryHundredths: 100,
      maximumMoraleHundredths: 10_000,
    });
    // Morale falls with its Maximum Morale.
    const tiring = after(
      withValues(rested, A1, { exhaustionHundredths: 5999, moraleHundredths: 8501 }),
      TIME_UNIT,
    );
    expect(combatant(tiring, A1)).toMatchObject({ exhaustionHundredths: 6000, moraleHundredths: 8500 });
  });

  it('a Combatant whose exhaustion comes to collapse_exhaustion drops, and the Tactical log tells it', () => {
    const state = strained([FIRST, { tile: at(0, 0) }], [OPPONENT]);
    const full = 100 * STRAIN.collapseExhaustion;
    const dropped = after(withValues(state, A1, { exhaustionHundredths: full - 1 }), TIME_UNIT);
    expect(combatant(dropped, A1)).toMatchObject({ condition: 'incapacitated', unconscious: false });
    expect(entriesOf(dropped, 'collapsed')).toEqual([{ time: TIME_UNIT, kind: 'collapsed', combatant: A1 }]);
  });
});

describe('TSTRAIN: Suppression', () => {
  it('the worked example: a shot with a damage of 14 that passes 0.5 Tiles away adds 5.60, and 3.73 where the composure has the factor 1.5', () => {
    const state = strained(
      [{ ...FIRST, setup: { effectiveWeaponDamage: 14 } }],
      [OPPONENT, { tile: at(10, 4), setup: { attributes: { composure: 225 } } }],
    );
    const sim = simOf(state, STRAINING);
    const [shooter, calm, calmer] = sim.units as [
      (typeof sim.units)[0],
      (typeof sim.units)[0],
      (typeof sim.units)[0],
    ];
    expect(shotSuppression(sim, shooter, calm, 0.5)).toBe(560);
    expect(shotSuppression(sim, shooter, calmer, 0.5)).toBe(373);
    expect(shotSuppression(sim, shooter, calm, 0)).toBe(840);
    expect(shotSuppression(sim, shooter, calm, 1.5)).toBe(0);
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
      const suppression = (id: string) => combatant(shot, id).suppressionHundredths;
      // At no distance 0.6 for each point of a damage of 10, and a third of that one Tile away with a radius of 1.5.
      expect(suppression(E1)).toBe(600);
      expect(suppression('enemies-2')).toBeGreaterThan(150);
      expect(suppression('enemies-2')).toBeLessThan(250);
      expect(suppression('enemies-3')).toBe(0);
      expect(suppression(A1)).toBe(0);
      expect(suppression(A2)).toBe(0);
    }
  });

  it('a shot adds only the share ducking_suppression of that to one who is Ducking already', () => {
    const state = strained([FIRST], [OPPONENT], { duckingSuppression: 25 });
    const adds = (suppressionHundredths: number, ducking: boolean): number => {
      const sim = simOf(withValues(state, E1, { suppressionHundredths, ducking }), STRAINING);
      const [shooter, unit] = sim.units as [(typeof sim.units)[0], (typeof sim.units)[0]];
      return shotSuppression(sim, shooter, unit, 0);
    };
    expect([adds(0, false), adds(6000, true)]).toEqual([600, 150]);
  });

  it('a shot that a Wall stops presses on nobody far behind it, and each shot of a Weapon handling with pellets counts its share', () => {
    const behind = { tile: at(6, 3) };
    const state = strained(
      [{ ...FIRST, setup: { weapon: 'test_shotgun', effectiveWeaponDamage: 16 } }],
      [
        {
          tile: at(3, 3),
          values: { facing: 'west' },
          setup: { attributes: { health: 900 } },
        },
        behind,
      ],
      STEADY,
    );
    const shot = after(ordered(state, A1, shootAt(E1)), 12 + TICK, fixedShots(true, 2));
    expect(firesOf(shot)[0]!.shots).toHaveLength(8);
    // Eight shots of a damage of 2 each, at no distance: 8 × 1.2. They end 3 Tiles short of the second Enemy.
    expect(combatant(shot, E1).suppressionHundredths).toBe(8 * 120);
    expect(combatant(shot, 'enemies-2').suppressionHundredths).toBe(0);
  });

  it('a Blast adds blast_suppression × nearness to the Combatants of either side, within blast_reach × its blast_radius', () => {
    const state = strained([FIRST], [OPPONENT]);
    const sim = simOf(state, STRAINING);
    const [unit] = sim.units as [(typeof sim.units)[0]];
    expect(blastSuppression(sim, 3.5, unit, 0)).toBe(8000);
    expect(blastSuppression(sim, 3.5, unit, 3.5)).toBe(4000);
    expect(blastSuppression(sim, 3.5, unit, 7)).toBe(0);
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
    // Each stands 5 Tiles from the Blast point, beyond the blast_radius of 3.5: 80 × (1 − 5 / 7).
    for (const id of [A1, E1]) {
      expect(combatant(blown, id)).toMatchObject({ suppressionHundredths: 2285, healthHundredths: 3000 });
    }
  });

  it('is at most 100, and falls by suppression_fade in each Time Unit, down to 0', () => {
    const state = strained([FIRST], [OPPONENT]);
    const full = afterFire(withValues(state, E1, { suppressionHundredths: 9999 }), A1, E1, PASSING);
    expect(combatant(full, E1).suppressionHundredths).toBe(10_000);
    const fading = withValues(state, E1, { suppressionHundredths: 200 });
    const fades = [1, 2, 3].map(
      (units) => combatant(after(fading, units * TIME_UNIT), E1).suppressionHundredths,
    );
    expect(fades).toEqual([120, 40, 0]);
  });

  it('widens the Spread of a Combatant by its Spread factor, and lengthens its Steps by its Step factor', () => {
    const state = withValues(strained([FIRST], [OPPONENT], STEADY), A1, { suppressionHundredths: 4000 });
    expect(strainOf(state, A1)).toMatchObject({ spreadFactor: 1.4, stepFactor: 1.2 });
    // The Spread of the first worked example of Spread is 7.75, and the Standard step lasts 40 Ticks.
    expect(firesOf(afterFire(state, A1, E1, PASSING))[0]!.spread).toBeCloseTo(7.75 * 1.4, 9);
    const going = ordered(withValues(state, A1, { carry: 'lowered' }), A1, goTo(at(1, 3)));
    expect(combatant(after(going, 48 - TICK), A1).tile).toEqual(at(0, 3));
    expect(combatant(after(going, 48), A1).tile).toEqual(at(1, 3));
    // Opening a Door takes no longer.
    const map = withPiece(field(), at(0, 3), 'east', 'door');
    const door = withValues(strained([FIRST], [OPPONENT], STEADY, map), A1, {
      suppressionHundredths: 4000,
      carry: 'lowered',
    });
    const opening = ordered(door, A1, goTo(at(1, 3)));
    expect(combatant(after(opening, 48 + 40 - TICK), A1).tile).toEqual(at(0, 3));
    expect(combatant(after(opening, 48 + 40), A1).tile).toEqual(at(1, 3));
  });
});

describe('TSTRAIN and TCOMBAT: Ducking', () => {
  const ducked = (state: TacticalCombatState, id = A1): TacticalCombatState =>
    after(withValues(state, id, { suppressionHundredths: STRAIN.duckingStart }), TICK);

  it('lasts from a Suppression of ducking_start until one of at most ducking_end', () => {
    const state = strained([FIRST], [OPPONENT], { suppressionFade: 1000 });
    const below = after(withValues(state, A1, { suppressionHundredths: STRAIN.duckingStart - 1 }), TICK);
    expect(combatant(below, A1).ducking).toBe(false);
    const down = ducked(state);
    expect(combatant(down, A1).ducking).toBe(true);
    expect(combatant(after(down, 3 * TIME_UNIT - 2 * TICK), A1)).toMatchObject({
      suppressionHundredths: 3000,
      ducking: true,
    });
    expect(combatant(after(down, 3 * TIME_UNIT - TICK), A1)).toMatchObject({
      suppressionHundredths: 2000,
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
    const free = after(withValues(waiting, A1, { suppressionHundredths: 0 }), TICK);
    const shot = after(free, TEST_RIFLE.aimHalfTime + TICK, fixedShots(true, 5));
    expect(firesOf(shot)).toHaveLength(1);
  });

  it('a Go to stands the Combatant up and takes it on, and a Face waits for a Lean out and for a Stand up', () => {
    const state = ducked(strained([FIRST], [OPPONENT], STEADY));
    const kneeling = withValues(state, A1, { kneeling: true, carry: 'lowered', action: null });
    const going = after(ordered(kneeling, A1, goTo(at(1, 3))), RULES.standUpTime + 48 + 10);
    expect(combatant(going, A1)).toMatchObject({ tile: at(1, 3), kneeling: false, ducking: true });
    const facing = after(
      ordered(withValues(kneeling, A1, { carry: 'raised' }), A1, face('north')),
      10 * TIME_UNIT,
    );
    expect(combatant(facing, A1)).toMatchObject({ kneeling: true, order: { kind: 'face' } });
  });
});

describe('TSTRAIN: Morale', () => {
  it('the worked example: each who sees one of a side of 8 fall loses 20, one whose willpower has the factor 1.6 loses 12.50, and on a side of 40 each loses 4', () => {
    const state = strained(
      [FIRST, { tile: at(0, 2), setup: { attributes: { willpower: 256 } } }],
      [OPPONENT],
    );
    const sim = simOf(state, STRAINING);
    const [plain, willing] = sim.units as [(typeof sim.units)[0], (typeof sim.units)[0]];
    expect(moraleLostByFall(sim, plain, 8)).toBe(2000);
    expect(moraleLostByFall(sim, willing, 8)).toBe(1250);
    expect(moraleLostByFall(sim, plain, 40)).toBe(400);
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
      (now, id) => withValues(now, id, { moraleHundredths: 7000 }),
      withValues(state, A1, { healthHundredths: 500 }),
    );
    const fell = after(
      ordered(withValues(low, E1, { carry: 'raised' }), E1, shootAt(A1)),
      TEST_RIFLE.aimHalfTime + TICK,
      fixedShots(true, 5),
    );
    expect(combatant(fell, A1).condition).toBe('dead');
    const morale = (id: string) => combatant(fell, id).moraleHundredths;
    // A side of 3 shares 160, at most 20 each, and its opponents gain 80 / 3, at most 10 each.
    expect(morale(A2)).toBe(5000);
    expect(morale('agents-3')).toBe(7000);
    expect(morale(E1)).toBe(8000);
    expect(morale('enemies-2')).toBe(8000);
  });

  it('a wound takes wound_morale × Health removed / health, divided by the Attribute factor of the willpower', () => {
    const wounded = (willpower: number) =>
      combatant(
        afterFire(
          strained([FIRST], [{ ...OPPONENT, setup: { attributes: { willpower } } }], STEADY),
          A1,
          E1,
          fixedShots(true, 5),
        ),
        E1,
      );
    expect(wounded(100)).toMatchObject({ healthHundredths: 2500, moraleHundredths: 10_000 - 666 });
    expect(wounded(256)).toMatchObject({ healthHundredths: 2500, moraleHundredths: 10_000 - 416 });
  });

  it('the first sight of a Combatant with a terror takes it from the Morale of each opponent that is there to see it, once', () => {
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
    expect(combatant(seen, A1).moraleHundredths).toBe(7500);
    const lost = after(withValues(seen, A1, { facing: 'west' }), TIME_UNIT);
    expect(combatant(lost, E1).spotted).toBe(false);
    const again = after(withValues(lost, A1, { facing: 'east' }), 10 * TIME_UNIT);
    expect(combatant(again, E1).spotted).toBe(true);
    expect(combatant(again, A1).moraleHundredths).toBe(7500);
  });
});

describe('TSTRAIN: Losing one’s nerve', () => {
  /** A fight in which E1 has a Morale and is then wounded by a third of its health, which takes 20 from it. */
  const shaken = (
    morale: number,
    values: Partial<typeof STRAIN> = {},
    enemy: Placed = OPPONENT,
    map = field(),
  ): TacticalCombatState => {
    const state = strained(
      [FIRST, { tile: at(0, 0) }],
      [enemy],
      { ...STEADY, woundMorale: 6000, ...values },
      map,
    );
    return afterFire(withValues(state, E1, { moraleHundredths: morale }), A1, E1, fixedShots(true, 10));
  };
  const only = (kind: 'freezing' | 'fleeing' | 'firingWildly') => ({
    freezingWeight: kind === 'freezing' ? 1 : 0,
    fleeingWeight: kind === 'fleeing' ? 1 : 0,
    firingWildlyWeight: kind === 'firingWildly' ? 1 : 0,
  });

  it('the worked example: at a nerve_morale of 50 a Morale that falls from 60 to 40 brings the Probability 10 / 50, and one that falls from 30 to 10 brings 40 / 50', () => {
    const checks = (morale: number) => entriesOf(shaken(morale), 'nerve').map((entry) => entry.probability);
    expect(checks(6000)).toEqual([200]);
    expect(checks(3000)).toEqual([800]);
    // Not below nerve_morale, and not without a loss.
    expect(checks(7000)).toEqual([]);
    const quiet = withValues(strained([FIRST], [OPPONENT], STEADY), E1, { moraleHundredths: 1000 });
    expect(entriesOf(after(quiet, 5 * TIME_UNIT), 'nerve')).toEqual([]);
  });

  it('a Nerve check that is passed leaves the Combatant as it was, and one that is failed has it do one of the three, by their weights', () => {
    const outcomes = new Map<string | null, number>();
    for (let place = 0; place < 60; place += 1) {
      const state = begunByHand(
        scene(field(), [FIRST, { tile: at(0, 0) }], [OPPONENT], `nerve-${place}`, STRAINING, {
          strainParameters: { ...STRAIN, ...STEADY, woundMorale: 6000, firingWildlyWeight: 0 },
        }),
      );
      const done = afterFire(withValues(state, E1, { moraleHundredths: 4500 }), A1, E1, fixedShots(true, 10));
      const [check] = entriesOf(done, 'nerve');
      expect(check).toMatchObject({ probability: 500 });
      outcomes.set(check!.outcome, (outcomes.get(check!.outcome) ?? 0) + 1);
      expect(combatant(done, E1).unnerved?.kind ?? null).toBe(check!.outcome);
    }
    expect([...outcomes.keys()].sort()).toEqual(['fleeing', 'freezing', null]);
    expect(outcomes.get(null)).toBeGreaterThan(15);
    expect(outcomes.get(null)).toBeLessThan(45);
  });

  it('Freezing: no Tactical order, Ducking whatever its Suppression, and no Order input, until unnerved_time has passed', () => {
    const state = strained(
      [FIRST, { tile: at(0, 0) }],
      [{ ...OPPONENT, values: { facing: 'west', carry: 'raised' } }],
      { ...STEADY, ...only('freezing'), woundMorale: 6000 },
    );
    const busy = ordered(withValues(state, E1, { moraleHundredths: 2000 }), E1, goTo(at(10, 0)));
    const frozen = afterFire(withValues(busy, E1, {}), A1, E1, fixedShots(true, 10));
    const { time } = frozen;
    expect(combatant(frozen, E1)).toMatchObject({
      moraleHundredths: 0,
      order: null,
      unnerved: { kind: 'freezing', until: time + STRAIN.unnervedTime },
    });
    expect(rejected(frozen, { kind: 'order', combatant: E1, order: goTo(at(10, 0)) })).toBe('unnerved');
    expect(rejected(frozen, { kind: 'order', combatant: E1, order: null })).toBe('unnerved');
    expect(combatant(after(frozen, 10 * TIME_UNIT), E1)).toMatchObject({ kneeling: true, order: null });
    expect(combatant(after(frozen, STRAIN.unnervedTime - TICK), E1).unnerved).not.toBeNull();
    // It has its wits again, with rally_morale.
    const rallied = after(frozen, STRAIN.unnervedTime);
    expect(combatant(rallied, E1)).toMatchObject({ unnerved: null, order: null, moraleHundredths: 6000 });
    expect(combatant(ordered(rallied, E1, goTo(at(10, 0))), E1).order).toMatchObject({ kind: 'goTo' });
  });

  it('rallies with its Maximum Morale where that is less than rally_morale', () => {
    const state = shaken(2000, { ...only('freezing'), moraleLoss: 100 });
    const tired = withValues(state, E1, { exhaustionHundredths: 8000 });
    expect(combatant(after(tired, STRAIN.unnervedTime), E1).moraleHundredths).toBe(5000);
  });

  it('Fleeing: it runs to the nearest Tile of the Starting area of its side, and is Freezing once it is there', () => {
    const fleeing = shaken(2000, only('fleeing'), { tile: at(6, 2), values: { facing: 'west' } });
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
      { ...STEADY, ...only('firingWildly'), woundMorale: 6000 },
      map,
    );
    const wild = afterFire(withValues(state, E1, { moraleHundredths: 2000 }), A1, E1, fixedShots(true, 10));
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

  it('the worked example: with a current health of 20 and a Stun of 24 a Combatant is Unconscious for 140 Time Units', () => {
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

  it('a Stun below the current health knocks nobody out, and a wound makes it enough', () => {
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
  it('a Combatant that is invincible has all its Energy and Morale throughout, and no Suppression and no Stun', () => {
    const state = strained([FIRST, { tile: at(10, 2) }], [{ ...OPPONENT, setup: { invincible: true } }], {
      blowStun: 50,
    });
    const shot = afterFire(state, A1, E1, fixedShots(true, 10));
    const running = after(ordered(shot, E1, goTo(at(10, 7), 'sprint')), 12 * TIME_UNIT);
    expect(combatant(running, E1)).toMatchObject({
      tile: at(10, 7),
      energyHundredths: 10_000,
      exhaustionHundredths: 0,
      suppressionHundredths: 0,
      moraleHundredths: 10_000,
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
      { energyCapacity: 0 },
      { standardEnergy: STRAIN.cautiousEnergy - 1 },
      { sprintEnergy: STRAIN.standardEnergy - 1 },
      { windedShare: 101 },
      { recoveryLoss: 101 },
      { suppressionRadius: 0 },
      { blastReach: 0 },
      { duckingStart: 0 },
      { duckingStart: 10_001 },
      { duckingEnd: STRAIN.duckingStart },
      { nerveMorale: 0 },
      { nerveMorale: 10_001 },
      { unnervedTime: 0 },
      { rallyMorale: 10_001 },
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
    const trained = { ...archetypesOf('agents', 1)[0]!, attributes: { health: 30 } };
    const setup = { map: map!, agents: [trained], enemies: [trained], seed: SEED };
    const state = ok(tools.startTacticalCombat(setup));
    const strain = ok(tools.getTacticalStrain(state));
    expect(strain.map((item) => item.combatant)).toEqual([A1, E1]);
    expect(strain[0]).toMatchObject({
      energyCapacityHundredths: gdrs.tacticalStrainParameters.energyCapacity,
      maximumMoraleHundredths: 10_000,
      spreadFactor: 1,
      stepFactor: 1,
    });
    expect(tools.getTacticalStrain({} as TacticalCombatState).ok).toBe(false);
  });
});
