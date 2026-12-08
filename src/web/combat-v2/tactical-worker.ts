/// <reference lib="webworker" />
/**
 * CSIM2, Fight: the Web Worker in which the Ticks of a running Tactical combat are worked out; see
 * `tactical-runner.ts`. It answers each request in the order they come, with the state it took the fight to, as its
 * changes from the state the request named.
 */
import {
  createTacticalTools,
  setTacticalProbes,
  takeTacticalProbes,
  type TacticalCombatState,
} from '../../engine/index.ts';
import {
  STATES_KEPT,
  changesOf,
  playedOn,
  type StateRef,
  type TacticalAnswer,
  type TacticalRequest,
} from './tactical-runner.ts';
import { fireVolleys } from '../shooting/fire.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tools = createTacticalTools();
/** The states this Worker handed out last, by the number it gave each. */
const kept = new Map<number, TacticalCombatState>();
let handedOut = 0;
let profiling = false;

const stateOf = (ref: StateRef): TacticalCombatState | null =>
  ref.kind === 'given' ? ref.state : (kept.get(ref.number) ?? null);

function answer(
  id: number,
  started: number,
  from: TacticalCombatState,
  state: TacticalCombatState | null,
  message: string,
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
    changes: changesOf(from, state),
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
  if (request.kind === 'advance') {
    const result = tools.advanceTacticalCombat(from, request.ticks);
    answer(request.id, started, from, result.ok ? result.value : null, result.ok ? '' : result.error.message);
    return;
  }
  answer(
    request.id,
    started,
    from,
    playedOn(tools, request.inputs, from, request.target),
    'The replay cannot be played on.',
  );
});
