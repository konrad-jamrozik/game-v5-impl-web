/// <reference lib="webworker" />
/**
 * CSIM, Fight: the Web Worker in which the Ticks of a running Tactical combat are worked out; see
 * `tactical-runner.ts`. It answers each request in the order they come, with the state it took the fight to, as its
 * changes from the state the request named. CSIM, End and replay: it keeps the state of each Tick it worked out, and
 * answers the replay with the state it kept of the time asked for, taking on only where it keeps none.
 */
import {
  TICK,
  createTacticalTools,
  prepareTacticalCombats,
  recordTacticalFight,
  setTacticalProbes,
  takeTacticalProbes,
  type FightRecord,
  type Result,
  type TacticalCombatState,
} from '../../engine/index.ts';
import {
  STATES_KEPT,
  CourseStates,
  changesOf,
  playedOn,
  type StateRef,
  type TacticalAnswer,
  type TacticalRequest,
} from './tactical-runner.ts';
import { finished } from './turn-based/phase-steps.ts';
import { fireVolleys } from '../shooting/fire.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tools = createTacticalTools();
/** What an operation of `tools` answers where it refuses. */
type Refused = Extract<ReturnType<typeof tools.advanceTacticalCombat>, { readonly ok: false }>;
const recording = new CourseStates();
/** The states this Worker handed out last, by the number it gave each. */
const kept = new Map<number, TacticalCombatState>();
let handedOut = 0;
let profiling = false;

/**
 * Forms what every fight reads a little at a time from when the Worker starts, i.e. while the Combatants are placed, so
 * that the first Ticks of the fight do not wait for it. A request is answered between two such parts of about 8 ms.
 */
const prepare = (): void => {
  if (!prepareTacticalCombats(4)) {
    setTimeout(prepare, 0);
  }
};
setTimeout(prepare, 0);

const stateOf = (ref: StateRef): TacticalCombatState | null =>
  ref.kind === 'given' ? ref.state : (kept.get(ref.number) ?? null);

/** Answers with `state` as its changes from `from`, by content where `byContent`; see `changesOf`. */
function answer(
  id: number,
  started: number,
  from: TacticalCombatState,
  state: TacticalCombatState | null,
  message: string,
  byContent = false,
  record: FightRecord | null = null,
): void {
  if (state === null) {
    scope.postMessage({ id, ok: false, message } satisfies TacticalAnswer);
    return;
  }
  handedOut += 1;
  kept.set(handedOut, state);
  kept.delete(handedOut - STATES_KEPT);
  scope.postMessage({
    id,
    ok: true,
    kind: 'state',
    number: handedOut,
    changes: changesOf(from, state, byContent),
    record,
    milliseconds: performance.now() - started,
    probes: profiling ? takeTacticalProbes() : null,
  } satisfies TacticalAnswer);
}

scope.addEventListener('message', (event: MessageEvent<TacticalRequest>) => {
  const request = event.data;
  if (request.kind === 'profile') {
    profiling = request.on;
    setTacticalProbes(request.on ? () => performance.now() : null);
    return;
  }
  if (request.kind === 'fire') {
    // SSIM, Fire mode: the Volleys of one press, of which only what each shot did crosses back.
    const fired = fireVolleys(tools, request.order);
    scope.postMessage(
      fired.ok
        ? ({ id: request.id, ok: true, kind: 'fired', volleys: fired.volleys } satisfies TacticalAnswer)
        : ({ id: request.id, ok: false, message: fired.message } satisfies TacticalAnswer),
    );
    return;
  }
  const started = performance.now();
  const from = stateOf(request.from);
  if (from === null) {
    scope.postMessage({
      id: request.id,
      ok: false,
      message: 'The Worker no longer keeps that state.',
    } satisfies TacticalAnswer);
    return;
  }
  if (request.kind === 'exposures') {
    const result = tools.getExposures(from);
    scope.postMessage(
      result.ok
        ? ({
            id: request.id,
            ok: true,
            kind: 'exposures',
            exposures: result.value,
            milliseconds: performance.now() - started,
            probes: profiling ? takeTacticalProbes() : null,
          } satisfies TacticalAnswer)
        : ({ id: request.id, ok: false, message: result.error.message } satisfies TacticalAnswer),
    );
    return;
  }
  if (request.kind === 'sightTiles') {
    const result = tools.getSightTiles(from, request.who);
    scope.postMessage(
      result.ok
        ? ({
            id: request.id,
            ok: true,
            kind: 'sightTiles',
            tiles: result.value,
            milliseconds: performance.now() - started,
            probes: profiling ? takeTacticalProbes() : null,
          } satisfies TacticalAnswer)
        : ({ id: request.id, ok: false, message: result.error.message } satisfies TacticalAnswer),
    );
    return;
  }
  if (request.kind === 'voxelsOfFire') {
    const result = tools.getVoxelsOfFire(from, request.combatant);
    scope.postMessage(
      result.ok
        ? ({
            id: request.id,
            ok: true,
            kind: 'voxelsOfFire',
            voxels: result.value,
            milliseconds: performance.now() - started,
            probes: profiling ? takeTacticalProbes() : null,
          } satisfies TacticalAnswer)
        : ({ id: request.id, ok: false, message: result.error.message } satisfies TacticalAnswer),
    );
    return;
  }
  if (request.kind === 'record') {
    // The recorder of the Test run plays the fight, and every state it goes through is kept for the replay.
    const kept = recording.tools<Extract<Result<never>, { readonly ok: false }>>(tools, request.course);
    const advance = (state: TacticalCombatState, ticks: number): Result<TacticalCombatState> => {
      const result = kept.advanceTacticalCombat(state, ticks);
      return result.ok ? { ...result, autosaveFailures: [] } : result;
    };
    const played = recordTacticalFight({ advanceTacticalCombat: advance }, from, request.options);
    answer(
      request.id,
      started,
      from,
      played.ok ? played.value.state : null,
      played.ok ? '' : played.error.message,
      false,
      played.ok ? played.value.record : null,
    );
    return;
  }
  const recorded = recording.tools<Refused>(tools, request.course);
  if (request.kind === 'advance') {
    const result = recorded.advanceTacticalCombat(from, request.ticks);
    answer(request.id, started, from, result.ok ? result.value : null, result.ok ? '' : result.error.message);
    return;
  }
  if (request.kind === 'finish') {
    // In a replay it reads the states it kept, and takes a state on only where it keeps none.
    const { inputs, latest, what, course } = request;
    const state = finished(from, latest, what, (before) => {
      const target = before.time + TICK;
      const known = latest === null ? null : recording.latest(course, inputs, before.time, target);
      return known ?? playedOn(recorded, inputs, before, target);
    });
    answer(request.id, started, from, state, 'The Tactical combat cannot be played on.', latest !== null);
    return;
  }
  // End and replay: from the latest state kept of a time up to the one asked for, which is mostly that time itself.
  // Such a state is no copy the engine handed out, so the state the replay is taken to holds copies of what did not
  // change, and only what holds otherwise is answered.
  const kept = recording.latest(request.course, request.inputs, from.time, request.target);
  answer(
    request.id,
    started,
    from,
    playedOn(recorded, request.inputs, kept ?? from, request.target),
    'The replay cannot be played on.',
    true,
  );
});
