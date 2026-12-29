/// <reference lib="webworker" />
/**
 * ASIM: the Web Worker in which one Combat after the other is fought to its end, a Tactical combat of a run or either
 * kind of a What-if; see `combat-pool.ts`. While a Tactical combat goes on, the Worker tells now and then how it stands.
 */
import type { TacticalCombatState } from '../../engine/index.ts';
import { foughtWhole, type CombatFought, type CombatRequest } from '../../simulators/runs/fighting.ts';

/** How a Tactical combat stands: its time in Ticks, and how many of each side are still Able to fight. */
export interface CombatStanding {
  readonly time: number;
  readonly agents: number;
  readonly enemies: number;
}

export type CombatAnswer =
  | { readonly kind: 'standing'; readonly standing: CombatStanding }
  | { readonly kind: 'fought'; readonly fought: CombatFought }
  | { readonly kind: 'failed'; readonly message: string };

/** How often it is told how a Tactical combat stands at most, in milliseconds. */
const STANDING_EVERY = 400;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tell = (answer: CombatAnswer, given: Transferable[] = []): void => {
  scope.postMessage(answer, given);
};

function standingOf({ time, combatants }: TacticalCombatState): CombatStanding {
  const able = combatants.filter(({ condition }) => condition === 'ableToFight');
  const agents = able.filter(({ side }) => side === 'agents').length;
  return { time, agents, enemies: able.length - agents };
}

scope.addEventListener('message', ({ data }: MessageEvent<CombatRequest>) => {
  let told = performance.now();
  void foughtWhole(data, (state) => {
    const now = performance.now();
    if (now - told >= STANDING_EVERY) {
      told = now;
      tell({ kind: 'standing', standing: standingOf(state) });
    }
  }).then(
    (fought) => {
      tell({ kind: 'fought', fought }, [fought.seen.buffer]);
    },
    (error: unknown) => {
      tell({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
    },
  );
});
