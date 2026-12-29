/// <reference lib="webworker" />
/**
 * ASIM: the Web Worker in which one Combat after the other is fought to its end, a Tactical combat of a run or either
 * kind of a What-if; see `combat-pool.ts`. While a Tactical combat goes on, the Worker tells now and then how it stands.
 */
import {
  fightQuickCombat,
  fightTacticalCombat,
  type TacticalCombatResult,
  type TacticalCombatState,
} from '../../engine/index.ts';
import type { CombatKind } from '../../simulators/runs/run.ts';

export interface CombatRequest {
  readonly setupSeed: string;
  readonly kind: CombatKind;
}

/** How a Tactical combat stands: its time in Ticks, and how many of each side are still Able to fight. */
export interface CombatStanding {
  readonly time: number;
  readonly agents: number;
  readonly enemies: number;
}

export type CombatAnswer =
  | { readonly kind: 'standing'; readonly standing: CombatStanding }
  /** `ms` is how long the Worker worked on it, in milliseconds. */
  | { readonly kind: 'fought'; readonly result: TacticalCombatResult; readonly ms: number }
  | { readonly kind: 'failed'; readonly message: string };

/** How often it is told how a Tactical combat stands at most, in milliseconds. */
const STANDING_EVERY = 400;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tell = (answer: CombatAnswer): void => {
  scope.postMessage(answer);
};

function standingOf({ time, combatants }: TacticalCombatState): CombatStanding {
  const able = combatants.filter(({ condition }) => condition === 'ableToFight');
  const agents = able.filter(({ side }) => side === 'agents').length;
  return { time, agents, enemies: able.length - agents };
}

scope.addEventListener('message', ({ data: { setupSeed, kind } }: MessageEvent<CombatRequest>) => {
  const begun = performance.now();
  let told = begun;
  const fought =
    kind === 'quick'
      ? fightQuickCombat(setupSeed)
      : fightTacticalCombat(setupSeed, (state) => {
          const now = performance.now();
          if (now - told >= STANDING_EVERY) {
            told = now;
            tell({ kind: 'standing', standing: standingOf(state) });
          }
        });
  tell(
    fought.ok
      ? { kind: 'fought', result: fought.value, ms: performance.now() - begun }
      : { kind: 'failed', message: fought.error.message },
  );
});
