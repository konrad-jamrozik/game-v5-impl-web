/// <reference lib="webworker" />
/**
 * TSUITE, The same fight: a Web Worker that plays fights of the Tactical AI test suite and judges them, with the same code
 * as the worker threads of the command `npm run ai:test`; see `test-judges.ts`.
 */
import { openArena, playFight, resultOf, type TestFight, type TestResult } from './test-fights.ts';

/** What the Worker answers for a fight: what came of it, or why it could not be played. */
export type JudgedAnswer =
  | { readonly ok: true; readonly result: TestResult }
  | { readonly ok: false; readonly message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const opened = openArena();

scope.addEventListener('message', (event: MessageEvent<TestFight>) => {
  const fight = event.data;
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
