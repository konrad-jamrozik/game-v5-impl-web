/**
 * CSIM, End and replay: how the run controls take a Turn-based Tactical combat on and back by what is done in it, i.e.
 * by its Phases and by what one Combatant does next, where those of a Simultaneous one go by time.
 */
import { isWaiting, type TacticalCombatState, type TacticalCombatant } from '../../../engine/index.ts';

/** What a run control finishes at once: the Phase under way, or what one Combatant does next. */
export type FinishWhat = { readonly kind: 'phase' } | { readonly kind: 'action'; readonly combatant: string };

/** The times at which the Phases of a Tactical combat started, in their order. */
const phaseStarts = (state: Pick<TacticalCombatState, 'log'>): number[] =>
  state.log.flatMap((entry) => (entry.kind === 'phase' ? [entry.time] : []));

/**
 * The time to which the control that goes back takes a Tactical combat whose latest moment is `latest` from `time`: the
 * start of the Phase under way then, or, at that start, the start of the Phase before it. Null at the first start.
 */
export function phaseBack(latest: Pick<TacticalCombatState, 'log'>, time: number): number | null {
  return phaseStarts(latest).findLast((start) => start < time) ?? null;
}

/** The start of the first Phase after `time` of a Tactical combat whose latest moment is `latest`, or that moment. */
export function phaseOn(latest: Pick<TacticalCombatState, 'log' | 'time'>, time: number): number {
  return phaseStarts(latest).find((start) => start > time) ?? latest.time;
}

/** What a Combatant is shown to do: a part of its way, a part of an attack, a Reload, or nothing. */
type Doing = 'way' | 'attack' | 'reload' | null;

/** A Shoot, a Strike, and a Use explosive are attacks; what belongs to none of them nor to a Reload is a part of its way. */
const doingOf = ({ action, order }: TacticalCombatant): Doing =>
  action === null
    ? null
    : order?.kind === 'shoot' || order?.kind === 'strike' || order?.kind === 'bomb'
      ? 'attack'
      : order?.kind === 'reload'
        ? 'reload'
        : 'way';

/** The Tactical actions that end an attack: whatever comes after one of them is not of that attack any more. */
const ENDING: ReadonlySet<string> = new Set(['fire', 'recover', 'blow', 'release']);

/** Whether an attack that goes on in `was` is over in `now`, e.g. since the Combatant starts to aim again. */
const isOver = (was: TacticalCombatant, now: TacticalCombatant): boolean =>
  doingOf(now) !== 'attack' ||
  (now.action?.started !== was.action?.started &&
    ENDING.has(was.action?.kind ?? '') &&
    !(was.action?.kind === 'fire' && (now.action?.kind === 'fire' || now.action?.kind === 'recover')));

/**
 * The state in which what is to be finished has been, from the state `from` on, where `after` gives the state one Tick
 * after another, or null where the rules refuse it, and so does this. It goes no further than the end of the fight, than
 * a Phase that waits for whoever plays its side, and, in a replay, than the latest moment, at the time `latest`.
 *
 * A Phase is finished at the start of the next one. What a Combatant does next is all of its way, with the breaks in
 * which others act, up to where it attacks or reloads, or one attack, i.e. one Fire, Blow, or Release with all that
 * belongs to it, or one Reload. Where it does none of them before the Phase ends, the start of the next one is where it
 * stops.
 */
export function finished(
  from: TacticalCombatState,
  latest: number | null,
  what: FinishWhat,
  after: (state: TacticalCombatState) => TacticalCombatState | null,
): TacticalCombatState | null {
  const phase = from.turn?.number;
  const one = (state: TacticalCombatState): TacticalCombatant | undefined =>
    what.kind === 'action' ? state.combatants.find(({ id }) => id === what.combatant) : undefined;
  let state = from;
  let was = one(from);
  // The state in which the Combatant had come to the end of its way so far.
  let arrived: TacticalCombatState | null = null;
  while (state.stage === 'fight' && (latest === null ? !isWaiting(state) : state.time < latest)) {
    const next = after(state);
    if (next === null) {
      return null;
    }
    if (next.time === state.time && next.inputs.length === state.inputs.length) {
      break;
    }
    if (next.turn?.number !== phase) {
      return arrived ?? next;
    }
    const now = one(next);
    if (was !== undefined && now !== undefined) {
      if (now.condition !== 'ableToFight' && was.condition === 'ableToFight') {
        return next;
      }
      const did = doingOf(was);
      const does = doingOf(now);
      if ((did === 'attack' && isOver(was, now)) || (did === 'reload' && does !== 'reload')) {
        return next;
      }
      if (does === 'way') {
        arrived = null;
      } else if (did === 'way') {
        arrived = next;
      }
      if (did !== does && (does === 'attack' || does === 'reload') && arrived !== null) {
        return arrived;
      }
    }
    state = next;
    was = now;
  }
  return arrived ?? state;
}
