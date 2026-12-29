/** Tests of CSIM, End and replay: the run controls of a Turn-based Tactical combat, which go by what is done in it. */
import { describe, expect, it } from 'vite-plus/test';
import { TICK } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  isWaiting,
  type TacticalCombatState,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import {
  finished,
  phaseBack,
  phaseOn,
  type FinishWhat,
} from '../../src/web/tactical-combat/turn-based/phase-steps.ts';
import {
  CONTENT,
  SEED,
  after,
  applied,
  at,
  begunByHand,
  combatant,
  field,
  firesOf,
  goTo,
  ordered,
  scene,
  shootAt,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';
const PHASE: FinishWhat = { kind: 'phase' };
const ACTION: FinishWhat = { kind: 'action', combatant: A1 };

/** The first Phase of a fight that no Tactical AI plays, in which nobody is brought down and nobody shoots back. */
const start = begunByHand(
  scene(
    field(24),
    [{ tile: at(2, 2), setup: { attributes: { toughness: 10_000, speed: 1125 } } }],
    [{ tile: at(16, 2), setup: { attributes: { toughness: 10_000 } }, values: { facing: 'east' } }],
    SEED,
    CONTENT,
    { mode: 'turnBased' },
  ),
);
/** The Agent goes 1 Tile, and 1 more, and shoots twice. */
const given = [goTo(at(3, 2)), goTo(at(4, 2)), shootAt(E1, 'snapShot'), shootAt(E1, 'snapShot')].reduce(
  (state, order) => ordered(state, A1, order),
  start,
);

const finish = (from: TacticalCombatState, what: FinishWhat, latest: number | null = null) => {
  const state = finished(from, latest, what, (before) => after(before, TICK));
  expect(state).not.toBeNull();
  return state as TacticalCombatState;
};

describe('CSIM: End and replay, in a Turn-based Tactical combat', () => {
  it('finishes what a Combatant does next: all of its way, and then one attack after the other', () => {
    const arrived = finish(given, ACTION);
    expect(combatant(arrived, A1).tile).toEqual(at(4, 2));
    expect(firesOf(arrived)).toHaveLength(0);
    const once = finish(arrived, ACTION);
    expect(firesOf(once)).toHaveLength(1);
    const twice = finish(once, ACTION);
    expect(firesOf(twice)).toHaveLength(2);
    // The Phase then waits for whoever plays it, so there is nothing more to finish.
    expect(isWaiting(finish(twice, ACTION))).toBe(true);
    expect(firesOf(finish(twice, ACTION))).toHaveLength(2);
  });

  it('finishes a Phase at the start of the next one, or where it waits, and a replay at its latest moment', () => {
    expect(isWaiting(finish(given, PHASE))).toBe(true);
    const next = finish(applied(given, { kind: 'endPhase' }), PHASE);
    expect(next.turn).toMatchObject({ side: 'enemies', number: 2 });
    expect(next.log.findLast((entry) => entry.kind === 'phase')?.time).toBe(next.time);
    expect(finish(given, PHASE, given.time + 3 * TICK).time).toBe(given.time + 3 * TICK);
  });

  it('goes back to the start of a Phase, from there to the one before it, and on to the next one', () => {
    const second = finish(applied(given, { kind: 'endPhase' }), PHASE);
    const later = after(applied(second, { kind: 'endPhase' }), 50 * TICK);
    const starts = later.log.flatMap((entry) => (entry.kind === 'phase' ? [entry.time] : []));
    expect(starts).toHaveLength(3);
    const [first, middle, last] = starts as [number, number, number];
    expect(phaseBack(later, later.time)).toBe(later.time > last ? last : middle);
    expect(phaseBack(later, last)).toBe(middle);
    expect(phaseBack(later, middle)).toBe(first);
    expect(phaseBack(later, first)).toBeNull();
    expect(phaseOn(later, first)).toBe(middle);
    expect(phaseOn(later, last)).toBe(later.time);
  });
});
