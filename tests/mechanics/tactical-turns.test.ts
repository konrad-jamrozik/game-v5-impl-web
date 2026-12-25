/**
 * Tests of TCOMBAT, Combat mode and Phases: the Time left, the Shot cost, the Reaction shot, what is shown when, and
 * the end of a Phase; and of TAI, Phases: that the Tactical AI of both sides plays a Turn-based Tactical combat.
 *
 * As in the tests of a Simultaneous Tactical combat, the times are Fixture values. Nobody in these scenes can be
 * brought down by a few shots, so that no scene depends on where a shot goes.
 */
import { describe, expect, it } from 'vite-plus/test';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  startTacticalCombat,
  tacticalBodies,
  tacticalStateAt,
  type TacticalBody,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import {
  isWaiting,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalInput,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import {
  CONTENT,
  PARAMETERS,
  RULES,
  SEED,
  TEST_FRAG,
  TEST_INCENDIARY,
  after,
  applied,
  at,
  begun,
  begunByHand,
  combatant,
  combatants,
  face,
  field,
  firesOf,
  goTo,
  ordered,
  reasonOf,
  rejected,
  scene,
  shootAt,
  started,
  startedWith,
  type Asked,
  type CombatantValues,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const A3 = 'agents-3';
const E1 = 'enemies-1';

const PHASE = RULES.phaseTime;
const STEP = RULES.standardStep.stepTime;

/** The Shot costs of the Test rifle, which every Combatant of these scenes holds. */
const [, SNAP_COST, , BURST_COST] = [50, 70, 120, 90] as const;

const TURN_BASED: Asked = { mode: 'turnBased' };
const END: TacticalInput = { kind: 'endPhase' };
/** Ticks in which two Snap shots are over in either Combat mode. */
const BOTH_SHOTS = 200;

/** A Combatant on a Tile that no few shots bring down, with the Attributes and the values that a scene is about. */
const on = (
  x: number,
  y: number,
  attributes: CombatantValues['attributes'] = {},
  values: Partial<TacticalCombatant> = {},
  explosives: CombatantValues['explosives'] = {},
): Placed => ({
  tile: at(x, y),
  setup: { attributes: { health: 1000, ...attributes }, explosives },
  values,
});

/** The first Phase, that of the Agents' side, of a Turn-based fight on open ground in which no Tactical AI decides. */
const firstPhase = (agents: readonly Placed[], enemies: readonly Placed[]): TacticalCombatState =>
  begunByHand(scene(field(24), agents, enemies, SEED, CONTENT, TURN_BASED));

/** The state once everything that the rules have made has been shown, and the Phase waits for whoever plays it. */
const shown = (state: TacticalCombatState): TacticalCombatState => {
  const next = after(state, 5000);
  expect(isWaiting(next)).toBe(true);
  return next;
};

const timeLeft = (state: TacticalCombatState, id: string): number | undefined =>
  combatant(state, id).timeLeft;

/** One who looks the other way, so that it answers nothing. */
const LOOKS_AWAY = { facing: 'east' } as const;

describe('TCOMBAT: Phases', () => {
  it('Combat mode: a setup says it, and it is Simultaneous where the setup does not', () => {
    const setup = { map: field(), agents: combatants(1), enemies: combatants(1), seed: SEED };
    expect(started()).toMatchObject({ mode: 'simultaneous', turn: null });
    expect(started().combatants.every((item) => item.timeLeft === undefined)).toBe(true);
    expect(startTacticalCombat(CONTENT, { ...setup, ...TURN_BASED })).toMatchObject({ mode: 'turnBased' });
    expect(reasonOf(startTacticalCombat(CONTENT, { ...setup, mode: 'other' }))).toBe('malformed_input');
    expect(rejected(begunByHand(started()), END)).toBe('no_phases');
  });

  it('Time left: the same for everybody, of which a Step takes less from a Combatant of greater speed', () => {
    const start = firstPhase([on(2, 1), on(2, 5, { speed: 400 })], [on(20, 6, {}, LOOKS_AWAY)]);
    expect(start.combatants.map((item) => item.timeLeft)).toEqual([PHASE, PHASE, PHASE]);
    // The Attribute factor of a speed of 400 is 2, so its Steps last half as long.
    const gone = shown(ordered(ordered(start, A1, goTo(at(5, 1))), A2, goTo(at(5, 5))));
    expect(combatant(gone, A1)).toMatchObject({ tile: at(5, 1), timeLeft: PHASE - 3 * STEP });
    expect(combatant(gone, A2)).toMatchObject({ tile: at(5, 5), timeLeft: PHASE - (3 * STEP) / 2 });
    // A Go to ends where the Time left does not suffice for the next Step, and then nothing more starts.
    const spent = shown(ordered(start, A1, goTo(at(16, 1))));
    expect(combatant(spent, A1)).toMatchObject({
      tile: at(2 + Math.floor(PHASE / STEP), 1),
      timeLeft: 0,
    });
    expect(rejected(spent, { kind: 'order', combatant: A1, order: goTo(at(16, 1)) })).toBe(
      'time_left_not_enough',
    );
  });

  it('Shot cost: what a shot of each Shot type takes of the Time left, without which it is not made', () => {
    const start = firstPhase([on(4, 2)], [on(10, 2, {}, LOOKS_AWAY)]);
    const snap = ordered(start, A1, shootAt(E1, 'snapShot'));
    const both = ordered(snap, A1, shootAt(E1, 'burst'));
    expect(timeLeft(shown(snap), A1)).toBe(PHASE - SNAP_COST);
    expect(timeLeft(shown(both), A1)).toBe(PHASE - SNAP_COST - BURST_COST);
    expect(firesOf(shown(both)).map((fire) => fire.shotType)).toEqual([
      'snapShot',
      'burst',
      'burst',
      'burst',
    ]);
    expect(rejected(both, { kind: 'order', combatant: A1, order: shootAt(E1, 'snapShot') })).toBe(
      'time_left_not_enough',
    );
  });

  it('Aim: narrows the Spread as in a Simultaneous fight, Tick by Tick, and a second shot goes on from where the first left it', () => {
    const aimsOf = (turnBased: boolean) => {
      const asked = turnBased ? TURN_BASED : {};
      const start = begunByHand(
        scene(field(24), [on(4, 2)], [on(12, 2, {}, LOOKS_AWAY)], SEED, CONTENT, asked),
      );
      let state = ordered(start, A1, shootAt(E1, 'snapShot'));
      let shots = 1;
      const spreads: number[] = [];
      for (let tick = 0; tick < BOTH_SHOTS; tick += 1) {
        const shooter = combatant(state, A1);
        if (shots < 2 && firesOf(state).length === 1 && shooter.order === null) {
          state = ordered(state, A1, shootAt(E1, 'snapShot'));
          shots += 1;
        }
        const bodies = tacticalBodies(CONTENT, state) as readonly TacticalBody[];
        const { action } = combatant(state, A1);
        if (action?.kind === 'aim' && state.time > action.started && state.time < action.ends) {
          spreads.push(bodies[0]!.spread!);
        }
        state = after(state, TICK);
      }
      return { spreads, fires: firesOf(state).map((fire) => fire.spread!) };
    };
    const byTurns = aimsOf(true);
    const atOnce = aimsOf(false);
    expect(byTurns.fires).toEqual(atOnce.fires);
    expect(byTurns.spreads).toHaveLength(atOnce.spreads.length);
    byTurns.spreads.forEach((spread, tick) => {
      expect(spread).toBeCloseTo(atOnce.spreads[tick]!, 6);
    });
    expect(byTurns.spreads.at(-1)).toBeLessThan(byTurns.spreads[0]!);
    expect(byTurns.fires[1]).toBeLessThan(byTurns.fires[0]!);
  });

  it('a Release takes its release_time, and its Blast comes before whatever the rules make next', () => {
    const start = firstPhase([on(4, 2, {}, {}, { [TEST_FRAG.id]: 1 })], [on(12, 2, {}, LOOKS_AWAY)]);
    const bomb = { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(12, 2) } as const;
    const thrown = ordered(start, A1, bomb);
    const last = shown(thrown);
    expect(timeLeft(last, A1)).toBe(PHASE - TEST_FRAG.releaseTime);
    expect(last.underWay).toEqual([]);
    expect(combatant(last, E1).healthHundredths).toBeLessThan(combatant(start, E1).healthHundredths);
    // It is shown to fly, and to lie there for its fuse.
    const blast = last.log.find((entry) => entry.kind === 'blast');
    expect(blast?.time).toBe(TEST_FRAG.releaseTime + 8 * TEST_FRAG.flightTime! + TEST_FRAG.fuse!);
  });

  it('a Combatant makes at most one Release in a Phase', () => {
    const start = firstPhase([on(4, 2, {}, {}, { [TEST_FRAG.id]: 2 })], [on(12, 2, {}, LOOKS_AWAY)]);
    const bomb = { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(12, 2) } as const;
    const thrown = ordered(start, A1, bomb);
    expect(rejected(thrown, { kind: 'order', combatant: A1, order: bomb })).toBe('released_already');
    const next = shown(applied(shown(applied(thrown, END)), END));
    expect(next.turn).toMatchObject({ side: 'agents', number: 3 });
    expect(combatant(shown(ordered(next, A1, bomb)), A1).explosives[TEST_FRAG.id] ?? 0).toBe(0);
  });

  it('Time left: what each Combatant spent it on is kept until their next Phase, Reaction shots too', () => {
    const start = firstPhase([on(4, 2)], [on(10, 2)]);
    const spent = (state: TacticalCombatState, id: string): (readonly [string, number, boolean])[] =>
      state.made
        .filter((each) => each.combatant === id)
        .map(({ action, cost, reaction }) => [action.kind, cost, reaction] as const);
    const all = (state: TacticalCombatState, id: string): number =>
      spent(state, id).reduce((sum, [, cost]) => sum + cost, 0);
    // It is kept as soon as the rules have made it, with the times at which it is then shown.
    const ordered1 = ordered(ordered(start, A1, shootAt(E1, 'snapShot')), A1, goTo(at(3, 2)));
    expect(spent(ordered1, A1)).toEqual([
      ['aim', SNAP_COST, false],
      ['step', STEP, false],
    ]);
    expect(ordered1.made.every(({ action }) => action.ends > ordered1.time)).toBe(true);
    const done = shown(ordered1);
    expect(done.made).toEqual(ordered1.made);
    expect(done.made.every(({ action }) => action.ends <= done.time)).toBe(true);
    expect(all(done, A1)).toBe(PHASE - (timeLeft(done, A1) ?? 0));
    // The opponent has answered of the Time left with which the fight began.
    expect(spent(done, E1).every(([kind, , reaction]) => kind === 'aim' && reaction)).toBe(true);
    expect(all(done, E1)).toBe(PHASE - (timeLeft(done, E1) ?? 0));
    expect(all(done, E1)).toBeGreaterThan(0);
    // In the Phase of the other side it stays, and goes once the next of their own starts.
    const theirs = shown(applied(done, END));
    expect(spent(theirs, E1)).toEqual([]);
    expect(spent(theirs, A1).slice(0, 2)).toEqual(spent(done, A1));
    expect(spent(shown(applied(theirs, END)), A1)).toEqual([]);
  });

  it('Ducking: takes the Time left, leaves a share of the next Phase of its side, and lasts until it does something there', () => {
    const { duckingStart } = CONTENT.strain;
    const pressed = (suppressionHundredths: number): TacticalCombatState =>
      firstPhase([on(2, 2)], [on(20, 2, {}, { ...LOOKS_AWAY, suppressionHundredths })]);
    // Under fire in the Phase of the other side: it is Ducking at once, and has less time in its own. Its Suppression
    // stays until that starts.
    const during = shown(ordered(pressed(duckingStart), A1, goTo(at(3, 2))));
    expect(combatant(during, E1)).toMatchObject({
      ducking: true,
      kneeling: true,
      suppressionHundredths: duckingStart,
      timeLeft: 0,
    });
    const theirs = shown(applied(during, END));
    expect(combatant(theirs, E1)).toMatchObject({
      ducking: true,
      suppressionHundredths: 0,
      timeLeft: (PHASE * RULES.duckingTimeShare) / 100,
    });
    expect(combatant(shown(ordered(theirs, E1, goTo(at(20, 3)))), E1).ducking).toBe(false);
    // With less Suppression it is not, and has all of it.
    expect(combatant(shown(applied(pressed(duckingStart - 1), END)), E1)).toMatchObject({
      ducking: false,
      suppressionHundredths: 0,
      timeLeft: PHASE,
    });
  });

  it('Ducking: whoever does something in their Phase is shown to be up from the start of it, e.g. of the Aim', () => {
    const down = { ducking: true, kneeling: true, timeLeft: PHASE } as const;
    const start = firstPhase([on(4, 2, {}, down)], [on(10, 2, {}, LOOKS_AWAY)]);
    for (const order of [shootAt(E1, 'snapShot'), goTo(at(4, 3))]) {
      let state = ordered(start, A1, order);
      const seen: boolean[] = [];
      for (let ticks = 0; ticks < PHASE; ticks += 1) {
        state = after(state, TICK);
        const { action, ducking } = combatant(state, A1);
        if (action !== null) {
          seen.push(ducking);
        }
      }
      expect(new Set(seen)).toEqual(new Set([false]));
    }
  });

  it('Ducking: comes at once in the Phase of its own side as well, and nobody answers one that is Ducking', () => {
    const { duckingStart } = CONTENT.strain;
    const start = firstPhase([on(4, 2, {}, { suppressionHundredths: duckingStart })], [on(12, 2)]);
    const gone = shown(ordered(start, A1, goTo(at(4, 5))));
    expect(combatant(gone, A1)).toMatchObject({ tile: at(4, 3), ducking: true, timeLeft: 0 });
    expect(firesOf(gone)).toEqual([]);
    const next = shown(applied(shown(applied(gone, END)), END));
    expect(timeLeft(next, A1)).toBe((PHASE * RULES.duckingTimeShare) / 100);
  });

  it('Energy comes back when the Phase of its side ends, and at no other time', () => {
    const start = firstPhase([on(2, 2, {}, { energyHundredths: 5000 })], [on(20, 2, {}, LOOKS_AWAY)]);
    const energy = (state: TacticalCombatState): number => combatant(state, A1).energyHundredths;
    const gone = shown(ordered(start, A1, goTo(at(6, 2))));
    expect(energy(gone)).toBeLessThanOrEqual(energy(start));
    const theirs = shown(applied(gone, END));
    expect(energy(theirs)).toBeGreaterThan(energy(gone));
    expect(energy(shown(applied(theirs, END)))).toBe(energy(theirs));
  });

  it('Burning Tiles: they burn through burn_rounds Combat rounds, from the Phase in which they start', () => {
    const start = firstPhase([on(4, 2, {}, {}, { [TEST_INCENDIARY.id]: 1 })], [on(20, 6, {}, LOOKS_AWAY)]);
    const bomb = { kind: 'bomb', explosive: TEST_INCENDIARY.id, tile: at(12, 2) } as const;
    let state = shown(ordered(start, A1, bomb));
    for (let phase = 1; phase < 2 * RULES.burnRounds; phase += 1) {
      state = shown(applied(state, END));
      expect(state.burning.length).toBeGreaterThan(0);
    }
    expect(shown(applied(state, END)).burning).toEqual([]);
  });

  it('Burning Tiles: a burn at the start of its Phase and at each burn_interval of it', () => {
    const start = firstPhase([on(2, 2)], [on(20, 2, {}, LOOKS_AWAY)]);
    const burning = {
      ...start,
      burning: [{ tile: at(20, 2), since: 0, until: 10 * PHASE }],
    };
    const health = combatant(start, E1).healthHundredths;
    const after1 = shown(applied(burning, END));
    expect(combatant(after1, E1).healthHundredths).toBe(health - 100 * PARAMETERS.burnDamage);
    const after2 = shown(applied(after1, END));
    expect(combatant(after2, E1).healthHundredths).toBe(
      health - 100 * PARAMETERS.burnDamage * (PHASE / PARAMETERS.burnInterval),
    );
  });

  it('Burning Tiles: one that comes to be Ducking in the Phase of its side takes the burns of the time it loses', () => {
    const { duckingStart } = CONTENT.strain;
    const start = firstPhase(
      [on(4, 2, {}, { suppressionHundredths: duckingStart })],
      [on(20, 6, {}, LOOKS_AWAY)],
    );
    const burning = { ...start, burning: [{ tile: at(4, 2), since: 0, until: 10 * PHASE }] };
    const down = shown(ordered(burning, A1, face('south')));
    expect(combatant(down, A1)).toMatchObject({ ducking: true, timeLeft: 0 });
    // The one of the start of the Phase came before the Tile burned.
    expect(combatant(down, A1).healthHundredths).toBe(
      combatant(start, A1).healthHundredths -
        100 * PARAMETERS.burnDamage * (PHASE / PARAMETERS.burnInterval - 1),
    );
  });

  it('End Phase: the other side has all its time again, and the side that acted keeps what it has left', () => {
    const start = firstPhase([on(2, 2)], [on(20, 2, {}, LOOKS_AWAY)]);
    const gone = ordered(start, A1, goTo(at(4, 2)));
    const ended = applied(gone, END);
    expect(rejected(ended, END)).toBe('phase_ended');
    // The next Phase starts once all of this one has been shown.
    expect(after(ended, 2 * STEP - TICK).turn).toMatchObject({ side: 'agents', number: 1 });
    const next = shown(ended);
    expect(next.turn).toMatchObject({ side: 'enemies', number: 2, pending: [] });
    expect(next.combatants.map((item) => item.timeLeft)).toEqual([PHASE - 2 * STEP, PHASE]);
    expect(rejected(next, { kind: 'order', combatant: A1, order: goTo(at(5, 2)) })).toBe('not_its_phase');
    // The time stands still while the Phase waits for whoever plays it.
    expect(after(next, 5000).time).toBe(next.time);
    const third = shown(applied(next, END));
    expect(third.turn).toMatchObject({ side: 'agents', number: 3 });
    expect(timeLeft(third, A1)).toBe(PHASE);
  });
});

describe('TCOMBAT: Reaction shot', () => {
  /** A1 goes three Tiles sideways in front of E1, which has all its time. */
  const crossed = (
    mover: CombatantValues['attributes'],
    watcher: Partial<TacticalCombatant> = {},
  ): TacticalCombatState =>
    shown(ordered(firstPhase([on(4, 2, mover)], [on(12, 2, {}, watcher)]), A1, goTo(at(4, 5))));

  it('is made where the Time left times reflexes of who watches is above that of who acts, and stops a Go to', () => {
    // A1 has less Time left than E1 from its first Step on.
    const state = crossed({});
    expect(firesOf(state).length).toBeGreaterThan(0);
    expect(firesOf(state).every((fire) => fire.shooter === E1)).toBe(true);
    expect(combatant(state, A1)).toMatchObject({ tile: at(4, 3), timeLeft: PHASE - STEP });
    expect(timeLeft(state, E1)).toBeLessThan(PHASE);
  });

  it('is not made where it is not above it', () => {
    // After three Steps A1 has 80 Ticks left: with a reflexes of 250 it comes to as much as the 200 of E1 with 100.
    const state = crossed({ reflexes: 250 });
    expect(firesOf(state)).toEqual([]);
    expect(combatant(state, A1)).toMatchObject({ tile: at(4, 5), timeLeft: PHASE - 3 * STEP });
    expect(timeLeft(state, E1)).toBe(PHASE);
    // With a little less it is above it once A1 has made the third Step.
    expect(firesOf(crossed({ reflexes: 249 })).length).toBeGreaterThan(0);
  });

  it('needs a lead of reaction_lead over what the Combatant that acts has left', () => {
    // E1 has 200 Ticks left, and A1 has 120 after its second Step and 80 after its third.
    const start = firstPhase([on(4, 2)], [on(12, 2)]);
    const led = { ...start, rules: { ...start.rules, reactionLead: 200 } };
    const state = shown(ordered(led, A1, goTo(at(4, 6))));
    expect(firesOf(state).length).toBeGreaterThan(0);
    expect(combatant(state, A1).tile).toEqual(at(4, 5));
  });

  it('is made at most once by each opponent for one thing that a Combatant does', () => {
    // After its first shot E1 still has far more Time left times reflexes than A1.
    const start = firstPhase([on(4, 2)], [on(12, 2, { reflexes: 400 })]);
    const state = shown(ordered(start, A1, goTo(at(4, 3))));
    expect(firesOf(state).filter(({ fire }) => fire === 0)).toHaveLength(1);
  });

  it('is made by nobody who looks away, is Ducking, or has no time left for a shot', () => {
    const { duckingStart } = CONTENT.strain;
    for (const watcher of [
      LOOKS_AWAY,
      { suppressionHundredths: duckingStart },
      { timeLeft: SNAP_COST / 7 },
    ]) {
      const state = crossed({}, watcher);
      expect(firesOf(state)).toEqual([]);
      expect(combatant(state, A1).tile).toEqual(at(4, 5));
    }
  });
});

describe('TCOMBAT: Phases, Shown', () => {
  it('shows what does not depend on each other at once, and a second shot at one opponent after the first', () => {
    // The rules have A1 go and shoot first, then A2 shoot from where it stands, and then A3 go.
    const start = firstPhase([on(3, 1), on(3, 3), on(3, 6)], [on(12, 2, {}, LOOKS_AWAY)]);
    let state = ordered(start, A1, goTo(at(5, 1)));
    state = ordered(state, A1, shootAt(E1));
    state = ordered(state, A2, shootAt(E1));
    state = ordered(state, A3, goTo(at(7, 6)));
    const walking = after(state, STEP / 2);
    expect(combatant(walking, A1).action?.kind).toBe('step');
    expect(combatant(walking, A3).action?.kind).toBe('step');
    expect(firesOf(walking)).toEqual([]);
    const last = shown(state);
    const [first, second] = firesOf(last);
    expect([first?.shooter, second?.shooter]).toEqual([A1, A2]);
    expect(first!.time).toBeGreaterThan(2 * STEP);
    expect(second!.time).toBeGreaterThan(first!.time);
    // A3 has long arrived by then, as if it had gone alone.
    const alone = shown(ordered(start, A3, goTo(at(7, 6))));
    expect(combatant(last, A3).lastStep).toEqual(combatant(alone, A3).lastStep);
  });
});

describe('TCOMBAT: Phases, Shown, in a state', () => {
  it('keeps what is shown of a Combatant while the rest of what the rules made of it is still to be shown', () => {
    const contact = {
      tile: at(8, 1),
      facing: 'west',
      kneeling: false,
      lean: null,
      ducking: false,
      healthHundredths: 100,
      currentArmor: 0,
      at: 0,
      by: 'saw',
      lookedBy: [],
    } as const;
    const partly = { spotted: true, contact, overlookedBy: [{ combatant: A1, chance: 0 }] };
    const start = firstPhase([on(2, 1)], [on(9, 1)]);
    const state: TacticalCombatState = {
      ...start,
      combatants: start.combatants.map((each) => (each.id === E1 ? { ...each, ...partly } : each)),
    };
    expect(combatant(after(state, TICK), E1)).toMatchObject(partly);
  });
});

describe('TAI: Phases', () => {
  it('the Tactical AI of both sides plays a Turn-based Tactical combat, the same however it is taken on', () => {
    const start = begun(
      startedWith(field(20, 12), combatants(3), combatants(3), SEED, CONTENT, {
        ...TURN_BASED,
        plainView: false,
        trace: true,
      }),
    );
    const half = after(start, 60 * TIME_UNIT);
    const last = after(half, 340 * TIME_UNIT);
    expect(last.turn!.number).toBeGreaterThan(2);
    expect(firesOf(last).length).toBeGreaterThan(0);
    // The Decision trace holds what each side settled, with the Job of each Combatant.
    expect(new Set(last.trace!.filter(({ jobs }) => jobs.length > 0).map(({ side }) => side)).size).toBe(2);
    // It goes on the same from a state that was kept as text, and when it is played again from its start.
    const reopened = JSON.parse(JSON.stringify(half)) as TacticalCombatState;
    expect(after(reopened, 340 * TIME_UNIT)).toEqual(last);
    expect(tacticalStateAt(CONTENT, last, half.time)).toEqual(half);
  });
});
