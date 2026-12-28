/// <reference lib="webworker" />
/**
 * MISSION, Mission resolution: the Web Worker in which the Tactical combat of a Mission is fought to its end; see
 * `mission-fights.ts`. While it is fought, the Worker tells now and then how it stands.
 */
import { fightTacticalCombat, type TacticalCombatResult } from '../../engine/index.ts';
import { lookOf, type FightLook } from './fight-look.ts';

/**
 * What the Worker answers the Tactical setup seed that it is given: any number of looks, the last one at the end of the
 * Tactical combat, then one of the others.
 */
export type MissionFightAnswer =
  | { readonly kind: 'look'; readonly look: FightLook }
  | { readonly kind: 'fought'; readonly result: TacticalCombatResult }
  | { readonly kind: 'failed'; readonly message: string };

/** How many milliseconds lie between two looks at least. */
const LOOK_EVERY = 100;

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener('message', ({ data: setupSeed }: MessageEvent<string>) => {
  let looked = -Infinity;
  let told = 0;
  const fought = fightTacticalCombat(setupSeed, (state) => {
    const now = performance.now();
    if (state.stage === 'ended' || now - looked >= LOOK_EVERY) {
      scope.postMessage({ kind: 'look', look: lookOf(state, told) } satisfies MissionFightAnswer);
      looked = now;
      told = state.log.length;
    }
  });
  scope.postMessage(
    (fought.ok
      ? { kind: 'fought', result: fought.value }
      : { kind: 'failed', message: fought.error.message }) satisfies MissionFightAnswer,
  );
});
