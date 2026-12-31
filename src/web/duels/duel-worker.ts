/// <reference lib="webworker" />
/**
 * OSIM, Duels: a Web Worker that fights one Duel after the other, with the same code as every other fight; see
 * `duel-fights.ts`.
 */
import type { RulesVariant } from '../../engine/index.ts';
import { foughtDuel, type DuelFought, type DuelSetup } from '../../simulators/duels/duels.ts';
import { openArena, type Arena } from '../../simulators/tactics/test-fights.ts';

/** What the Worker is asked: to fight a Duel, with a Variant or, for null, with the game as it is. */
export interface DuelAsk {
  readonly setup: DuelSetup;
  readonly seed: string;
  readonly variant: RulesVariant | null;
}

/** What the Worker answers for a Duel: what came of it, or why it could not be fought. */
export type DuelAnswer =
  | { readonly ok: true; readonly fought: DuelFought }
  | { readonly ok: false; readonly message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
/** What the Duels are fought with. All Duels of one Worker are of the same Variant. */
let opened: Promise<Arena> | null = null;

scope.addEventListener('message', (event: MessageEvent<DuelAsk>) => {
  const { setup, seed, variant } = event.data;
  opened ??= openArena(variant);
  void opened
    .then((arena) => foughtDuel(arena, setup, seed))
    .then(
      (fought) => {
        scope.postMessage({ ok: true, fought } satisfies DuelAnswer);
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        scope.postMessage({ ok: false, message } satisfies DuelAnswer);
      },
    );
});
