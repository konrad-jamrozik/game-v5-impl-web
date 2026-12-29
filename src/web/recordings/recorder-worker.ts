/// <reference lib="webworker" />
/**
 * TREC, What is recorded: the Web Worker in which the Tactical combat of a Tactical recording is fought again, so that
 * no fight and no screen waits for it; see `work-out.ts`.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import type { Findings } from '../../simulators/recordings/recording.ts';
import { packed } from '../../simulators/recordings/seen.ts';
import { workedOut } from './work-out.ts';

/** A Tactical setup seed to be fought again up to a time, and the times at which the marks are asked for. */
export interface RecorderRequest {
  readonly setup: string;
  readonly until: number;
  readonly times: readonly number[];
}

/** What came of it; what was seen of it is compressed. */
export type RecorderAnswer =
  | {
      readonly ok: true;
      readonly time: number;
      readonly outcome: CombatOutcome | null;
      readonly marks: readonly string[];
      readonly findings: Findings;
      readonly seen: Uint8Array<ArrayBuffer>;
    }
  | { readonly ok: false; readonly message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

const answered = async ({ setup, until, times }: RecorderRequest): Promise<RecorderAnswer> => {
  const worked = workedOut(setup, until, times);
  if (!worked.ok) {
    return { ok: false, message: worked.error.message };
  }
  const { findings, marks, state, seen } = worked.value;
  return { ok: true, time: state.time, outcome: state.outcome, marks, findings, seen: await packed(seen) };
};

scope.addEventListener('message', (event: MessageEvent<RecorderRequest>) => {
  void answered(event.data)
    .catch((error: unknown): RecorderAnswer => ({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }))
    .then((answer) => {
      scope.postMessage(answer);
    });
});
