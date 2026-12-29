/// <reference lib="webworker" />
/**
 * TSUITE, The same fight: a Web Worker that plays fights of the Tactical AI test suite and judges them, with the same code
 * as the worker threads of the command `npm run ai:test`; see `test-judges.ts`.
 */
import type { RulesVariant } from '../../engine/index.ts';
import {
  openArena,
  playFight,
  resultOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../../simulators/tactics/test-fights.ts';

/** What the Worker is asked: to play a fight, with a Variant or, for null, with the game as it is. */
export interface JudgedAsk {
  readonly fight: TestFight;
  readonly variant: RulesVariant | null;
}

/** What the Worker answers for a fight: what came of it, or why it could not be played. */
export type JudgedAnswer =
  | { readonly ok: true; readonly result: TestResult }
  | { readonly ok: false; readonly message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
/** What the fights are played with. All fights of one Worker are of the same Variant. */
let opened: Promise<Arena> | null = null;

scope.addEventListener('message', (event: MessageEvent<JudgedAsk>) => {
  const { fight, variant } = event.data;
  opened ??= openArena(variant);
  void opened
    .then((arena) => resultOf(fight, playFight(arena, fight).record))
    .then(
      (result) => {
        scope.postMessage({ ok: true, result } satisfies JudgedAnswer);
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        scope.postMessage({ ok: false, message } satisfies JudgedAnswer);
      },
    );
});
