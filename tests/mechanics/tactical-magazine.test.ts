/**
 * Tests of TCOMBAT, Magazine: what a weapon shoots from, and how a Combatant refills it, in both Combat modes. The times
 * are Fixture values, and nobody in these scenes can be brought down by a few shots.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TICK, carryTime } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import type {
  TacticalCombatState,
  TacticalCombatant,
  TacticalOrderRequest,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import {
  CONTENT,
  DUCKING_AT,
  RULES,
  SEED,
  TEST_RIFLE,
  TEST_SHOTGUN,
  after,
  applied,
  at,
  begunByHand,
  combatant,
  field,
  firesOf,
  goTo,
  ordered,
  rejected,
  scene,
  shootAt,
  type Asked,
  type CombatantValues,
  STEPS,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';
const RELOAD: TacticalOrderRequest = { kind: 'reload' };
const TURN_BASED: Asked = { mode: 'turnBased' };
const PHASE = RULES.phaseTime;
/** What it takes to bring the lowered weapon of A1 to the hip, where a Refill is made. */
const TO_HIP = carryTime(RULES, TEST_RIFLE, 'lowered', 'atHip');
/** Longer than anything takes that is ordered here. */
const LONG = 1200;

/** A1 and E1 in sight of each other, where E1 looks away unless a test says otherwise. */
const facing = (
  values: Partial<TacticalCombatant>,
  asked: Asked = {},
  watcher: Partial<TacticalCombatant> = { facing: 'east' },
  setup: CombatantValues = {},
): TacticalCombatState =>
  begunByHand(
    scene(
      field(24),
      [{ tile: at(4, 2), setup: { attributes: { toughness: 10_000 }, ...setup }, values }],
      [{ tile: at(12, 2), setup: { attributes: { toughness: 10_000 } }, values: watcher }],
      SEED,
      CONTENT,
      asked,
    ),
  );

const FULL = TEST_RIFLE.magazine;

describe('TCOMBAT: Magazine', () => {
  it('starts full, each Fire takes one from it, and a Volley stops with the last one', () => {
    const start = facing({});
    expect(combatant(start, A1).magazine).toBe(FULL);
    expect(rejected(start, { kind: 'order', combatant: A1, order: RELOAD })).toBe('magazine_full');
    const burst = after(ordered(start, A1, shootAt(E1, 'burst')), LONG);
    expect(firesOf(burst)).toHaveLength(3);
    expect(combatant(burst, A1).magazine).toBe(FULL - 3);
    for (const asked of [{}, TURN_BASED]) {
      const short = after(ordered(facing({ magazine: 2 }, asked), A1, shootAt(E1, 'burst')), LONG);
      expect(firesOf(short)).toHaveLength(2);
      expect(combatant(short, A1).magazine).toBe(0);
    }
  });

  it('is refilled before a Shoot where it is empty', () => {
    const state = after(ordered(facing({ magazine: 0 }), A1, shootAt(E1)), LONG);
    const [fire] = firesOf(state);
    expect(fire?.time).toBeGreaterThan(TO_HIP + TEST_RIFLE.refillTime);
    expect(combatant(state, A1).magazine).toBe(FULL - 1);
  });

  it('a Refill that is broken off goes on from where it stopped', () => {
    const start = ordered(facing({ magazine: 5 }), A1, RELOAD);
    const broken = after(ordered(after(start, TO_HIP + 120), A1, goTo(at(3, 2))), LONG);
    expect(combatant(broken, A1)).toMatchObject({ tile: at(3, 2), magazine: 5, refilled: 120 });
    const rest = TO_HIP + TEST_RIFLE.refillTime - 120;
    const again = ordered(broken, A1, RELOAD);
    expect(combatant(after(again, rest - TICK), A1).magazine).toBe(5);
    expect(combatant(after(again, rest), A1)).toMatchObject({ magazine: FULL, refilled: 0 });
  });

  it('a weapon with refill_fires is loaded by so many Fires at a time', () => {
    const { magazine, refillTime } = TEST_SHOTGUN;
    const start = facing({ magazine: magazine - 3, carry: 'atHip' }, {}, {}, { weapon: TEST_SHOTGUN.weapon });
    const reloading = ordered(start, A1, RELOAD);
    expect(combatant(after(reloading, 2 * refillTime), A1).magazine).toBe(magazine - 1);
    expect(combatant(after(reloading, LONG), A1)).toMatchObject({ magazine, order: null });
  });

  it('in a Turn-based fight the rest of a Refill follows in the next Phase', () => {
    // After one Step the Time left does not suffice for the whole Refill.
    const done = PHASE - STEPS.standard.straight;
    const gone = ordered(facing({ magazine: 0 }, TURN_BASED), A1, goTo(at(3, 2)));
    const first = after(ordered(gone, A1, RELOAD), LONG);
    expect(combatant(first, A1)).toMatchObject({ magazine: 0, refilled: done, timeLeft: 0 });
    const theirs = after(applied(first, { kind: 'endPhase' }), LONG);
    const next = after(applied(theirs, { kind: 'endPhase' }), LONG);
    expect(combatant(after(ordered(next, A1, RELOAD), LONG), A1)).toMatchObject({
      magazine: FULL,
      refilled: 0,
      timeLeft: PHASE - (TEST_RIFLE.refillTime - done),
    });
  });

  it('whoever is Ducking keeps their head down over a Refill', () => {
    const down = { magazine: 0, carry: 'atHip', ducking: true, kneeling: true } as const;
    const start = facing({ ...down, composureDamageHundredths: DUCKING_AT }, TURN_BASED);
    expect(combatant(after(ordered(start, A1, RELOAD), LONG), A1)).toMatchObject({
      magazine: FULL,
      ducking: true,
    });
  });

  it('whoever has an empty Magazine makes no Reaction shot', () => {
    const crossed = (magazine: number) =>
      after(ordered(facing({}, TURN_BASED, { magazine }), A1, goTo(at(4, 5))), LONG);
    expect(firesOf(crossed(1))).toHaveLength(1);
    expect(firesOf(crossed(0))).toHaveLength(0);
  });
});

describe('TCOMBAT: Spare rounds', () => {
  /** A1 with so many rounds in all, and E1 beside them, whom they can strike. */
  const withRounds = (rounds: number, values: Partial<TacticalCombatant> = {}): TacticalCombatState => {
    const watcher = { tile: at(5, 2), facing: 'east' } as const;
    return facing(values, {}, watcher, { rounds });
  };

  it('whoever is told how many rounds they have starts with a Magazine as full as those fill it, and the rest spare', () => {
    expect(combatant(withRounds(FULL + 4), A1)).toMatchObject({ magazine: FULL, spareRounds: 4 });
    expect(combatant(withRounds(3), A1)).toMatchObject({ magazine: 3, spareRounds: 0 });
    expect(combatant(facing({}), A1).spareRounds).toBeNull();
  });

  it('a Refill takes from them, and fills the Magazine no more than they last', () => {
    const start = withRounds(FULL + 4, { magazine: 2 });
    const refilled = after(ordered(start, A1, RELOAD), LONG);
    expect(combatant(refilled, A1)).toMatchObject({ magazine: 6, spareRounds: 0, order: null });
    expect(rejected(refilled, { kind: 'order', combatant: A1, order: RELOAD })).toBe('no_rounds_left');
  });

  it('whoever has shot the last one can shoot at nobody, and can still strike', () => {
    const spent = after(ordered(withRounds(1), A1, shootAt(E1)), LONG);
    expect(firesOf(spent)).toHaveLength(1);
    expect(combatant(spent, A1)).toMatchObject({ magazine: 0, spareRounds: 0, order: null });
    expect(rejected(spent, { kind: 'order', combatant: A1, order: shootAt(E1) })).toBe('no_rounds_left');
    const struck = after(ordered(spent, A1, { kind: 'strike', target: E1 }), LONG);
    expect(struck.log.filter(({ kind }) => kind === 'blow')).toHaveLength(1);
  });
});
