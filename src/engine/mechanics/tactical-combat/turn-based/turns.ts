/**
 * TCOMBAT, Combat mode, Turn-based: how a Turn-based Tactical combat goes on. In each Phase one side acts: its
 * Tactical AI settles what its Combatants do one after another, a decision or so a Tick while what was settled before is
 * shown, so that thinking about a hundred Combatants holds nobody up; or whoever plays the side gives its Combatants
 * Tactical orders and ends the Phase. The next Phase starts once all of this one has been shown.
 *
 * What a decision comes to follows from the state alone, and how many are made in a Tick from nothing but the Tick, so a
 * Tactical combat played again from its seed and its Tactical inputs comes to the same.
 */
import { TICK } from '../shots.ts';
import { copiedList, simOf } from '../tactical-sim.ts';
import {
  phaseWaits,
  tacticalCombatStateOf,
  type TacticalBuild,
  type TacticalChange,
  type TacticalCombatState,
  type TacticalPhase,
  type TacticalTactician,
} from '../tactical-state.ts';
import type { ShotRandom } from '../tactical-ticks.ts';
import { endPhase, showEnd } from './actions.ts';
import { decideNext } from './tactical-ai.ts';
import { showDue, withAllShown, type Turns } from './changes.ts';

/** How many decisions of the Tactical AI are made in one Tick. */
const DECISIONS_A_TICK = 1;

/** TCOMBAT, Phases: the first Phase, as Begin starts it. */
export const FIRST_PHASE: TacticalPhase = {
  side: 'agents',
  number: 1,
  started: 0,
  shown: 0,
  ended: false,
  acts: 0,
  quiet: 0,
  done: [],
  looked: '',
  pending: [],
};

/**
 * The working form behind each state that `stateOfTurns` wrote, until the Tactical combat goes on from that state; see
 * `takeUp` in `tactical-sim.ts`.
 */
const working = new WeakMap<TacticalCombatState, Turns>();

/** Until when each Combatant and each Tile is concerned by changes that are still to be shown. */
function busyOf(pending: readonly TacticalChange[]): Pick<Turns, 'busyUnits' | 'busyTiles'> {
  const busyUnits: number[] = [];
  const busyTiles = new Map<number, number>();
  for (const { at, units, tiles } of pending) {
    for (const place of units) {
      busyUnits[place] = Math.max(busyUnits[place] ?? 0, at);
    }
    for (const tile of tiles) {
      busyTiles.set(tile, Math.max(busyTiles.get(tile) ?? 0, at));
    }
  }
  return { busyUnits, busyTiles };
}

/**
 * Opens a state of a Turn-based Tactical combat in the fight that `tacticalCombatStateOf` passed; null where what it
 * holds that is still to be shown makes no Tactical combat.
 */
export function openTurns(
  state: TacticalCombatState,
  build: TacticalBuild,
  randomOf: ShotRandom,
): Turns | null {
  const kept = working.get(state);
  if (kept !== undefined && kept.sim.build === build && kept.randomOf === randomOf) {
    working.delete(state);
    return kept;
  }
  const settled = tacticalCombatStateOf({ ...withAllShown(state), log: [] }, build);
  const { turn } = state;
  if (settled === null || turn === null) {
    return null;
  }
  const sim = simOf(settled, build);
  return {
    sim,
    shown: {
      combatants: [...state.combatants],
      openDoors: state.openDoors,
      broken: state.broken,
      burning: state.burning,
      underWay: state.underWay,
      stage: state.stage,
      outcome: state.outcome,
      log: [...state.log],
    },
    time: state.time,
    side: turn.side,
    number: turn.number,
    started: turn.started,
    showedLast: turn.shown,
    ended: turn.ended,
    acts: turn.acts,
    quiet: turn.quiet,
    done: turn.done,
    looked: turn.looked,
    made: state.made,
    pending: turn.pending,
    kept: sim.units.map((unit) => ({ ...unit.c })),
    keptGround: { doors: sim.openDoors.length, broken: sim.broken, burning: sim.burning },
    ...busyOf(turn.pending),
    randomOf,
  };
}

/** Has a Tactical combat go on from a state with the working form it was opened with, since nothing has changed. */
export function keepTurns(turns: Turns, state: TacticalCombatState): void {
  working.set(state, turns);
}

/** The state that `stateShown` gives, from which the Tactical combat then goes on with the same working form. */
export function stateOfTurns(turns: Turns, before: TacticalCombatState): TacticalCombatState {
  const state = stateShown(turns, before);
  keepTurns(turns, state);
  return state;
}

/** The state a Turn-based Tactical combat has come to, where `before` is one it had, with which it shares what is so. */
function stateShown(turns: Turns, before: TacticalCombatState): TacticalCombatState {
  const { sim, shown } = turns;
  const tactician = (now: TacticalTactician, was: TacticalTactician): TacticalTactician =>
    now.plans === was.plans &&
    now.search === was.search &&
    now.lost === was.lost &&
    now.tokensBack === was.tokensBack
      ? was
      : { ...now };
  const aiOn =
    sim.aiOn.agents === before.aiOn.agents && sim.aiOn.enemies === before.aiOn.enemies
      ? before.aiOn
      : { ...sim.aiOn };
  return {
    ...before,
    turn: {
      side: turns.side,
      number: turns.number,
      started: turns.started,
      shown: turns.showedLast,
      ended: turns.ended,
      acts: turns.acts,
      quiet: turns.quiet,
      done: turns.done,
      looked: turns.looked,
      pending: turns.pending,
    },
    made: turns.made,
    stage: shown.stage,
    time: turns.time,
    openDoors: shown.openDoors,
    broken: shown.broken,
    burning: shown.burning,
    underWay: shown.underWay,
    combatants: shown.combatants,
    aiOn,
    tacticians: {
      agents: tactician(sim.tacticians.agents, before.tacticians.agents),
      enemies: tactician(sim.tacticians.enemies, before.tacticians.enemies),
    },
    retreating: sim.retreating,
    aiMayRetreat: sim.aiMayRetreat,
    startRating: sim.startRating,
    shots: sim.shots,
    inputs: copiedList(sim.inputs, before.inputs),
    outcome: shown.outcome,
    log: shown.log,
    trace: sim.trace === null ? null : copiedList(sim.trace, before.trace ?? []),
  };
}

/** Takes a Turn-based Tactical combat on by a number of Ticks, until it ends, or until it waits for whoever plays. */
function advanceTurns(turns: Turns, ticks: number, each?: () => void): void {
  const { sim, shown } = turns;
  const waits = (): boolean =>
    phaseWaits({ ...turns, shown: turns.showedLast }, sim.aiOn[turns.side], turns.time);
  for (let count = 0; count < ticks && shown.stage === 'fight' && !waits(); count += 1) {
    if (sim.stage === 'fight' && sim.aiOn[turns.side] && !turns.ended) {
      for (let made = 0; made < DECISIONS_A_TICK && sim.stage === 'fight' && !turns.ended; made += 1) {
        decideNext(turns);
      }
      showEnd(turns);
    }
    turns.time += TICK;
    showDue(turns);
    if (sim.stage === 'fight' && turns.ended && turns.pending.length === 0) {
      endPhase(turns);
      showEnd(turns);
      showDue(turns);
    }
    each?.();
  }
}

/**
 * A state of a Turn-based Tactical combat in the fight after a number of Ticks, or at its end when it ends first; null
 * where what the state holds that is still to be shown makes no Tactical combat. `each` is handed the state after each
 * Tick, as `advanceTacticalCombat` says.
 */
export function advancedByTurns(
  state: TacticalCombatState,
  build: TacticalBuild,
  ticks: number,
  randomOf: ShotRandom,
  each?: (state: TacticalCombatState) => void,
): TacticalCombatState | null {
  const turns = openTurns(state, build, randomOf);
  if (turns === null) {
    return null;
  }
  advanceTurns(
    turns,
    ticks,
    each === undefined
      ? undefined
      : () => {
          each(stateShown(turns, state));
        },
  );
  return stateOfTurns(turns, state);
}
