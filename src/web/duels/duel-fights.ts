/**
 * OSIM, Duels: fights the Duels of a setup in Web Workers, several at once, and keeps what came of them until the page is
 * left or other Duels are asked for. Two of the computer's threads stay free for the screen and for everything else.
 */
import { useSyncExternalStore } from 'react';
import type { RulesVariant } from '../../engine/index.ts';
import { duelSeeds, type DuelFought, type DuelSetup } from '../../simulators/duels/duels.ts';
import { workerFailure } from '../worker-failure.ts';
import type { DuelAnswer, DuelAsk } from './duel-worker.ts';

/** What Duels were asked for last. */
interface DuelsAsked {
  readonly setup: DuelSetup;
  /** The Variant that is tried, or null for the game as it is, and the name under which it is tried. */
  readonly variant: RulesVariant | null;
  readonly variantName: string | null;
  readonly count: number;
}

export interface DuelsShown {
  readonly asked: DuelsAsked | null;
  /** What came of each Duel that was fought of them so far, in the order in which they ended. */
  readonly fought: readonly DuelFought[];
  /** Whether some of them are still being fought. */
  readonly running: boolean;
  /** Why the rest could not be fought; null where nothing went wrong. */
  readonly failure: string | null;
}

/** The most Workers there are, whatever the computer has: each holds a whole engine. */
const MOST_WORKERS = 8;
/** How long, in milliseconds, the Workers are kept once they have nothing to fight, so that the next Duels begin at once. */
const REST_TIME = 20_000;

const workerCount = (count: number): number =>
  Math.max(1, Math.min(MOST_WORKERS, count, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2));

let shown: DuelsShown = { asked: null, fought: [], running: false, failure: null };
const listeners = new Set<() => void>();
/** Each Worker with the seed of the Duel that it fights and the request that it belongs to, or null. */
const workers = new Map<Worker, { readonly seed: string; readonly request: number } | null>();
/** The Variant of the Workers, as text: one of another fights no more Duels. */
let workersVariant: string | null = null;
/** The seeds of the Duels still to be fought, the next one first. */
let waiting: string[] = [];
/** Counts the requests, so that a Duel of an earlier one that ends late is not counted. */
let request = 0;
let rest: ReturnType<typeof setTimeout> | undefined;

function change(next: Partial<DuelsShown>): void {
  shown = { ...shown, ...next };
  for (const listener of listeners) {
    listener();
  }
}

function endWorkers(): void {
  clearTimeout(rest);
  for (const worker of workers.keys()) {
    worker.terminate();
  }
  workers.clear();
}

/** Gives the Duels that wait to the Workers that have none, and opens only as many Workers as are needed. */
function give(): void {
  clearTimeout(rest);
  const { asked } = shown;
  const idle = [...workers].flatMap(([worker, job]) => (job === null ? [worker] : []));
  while (asked !== null && waiting.length > 0) {
    const worker = idle.pop() ?? (workers.size < workerCount(asked.count) ? open() : null);
    if (worker === null) {
      break;
    }
    const seed = waiting.shift() as string;
    workers.set(worker, { seed, request });
    worker.postMessage({ setup: asked.setup, seed, variant: asked.variant } satisfies DuelAsk);
  }
  const running = waiting.length > 0 || [...workers.values()].some((job) => job?.request === request);
  if (!running) {
    rest = setTimeout(endWorkers, REST_TIME);
  }
  if (running !== shown.running) {
    change({ running });
  }
}

function open(): Worker {
  const worker = new Worker(new URL('./duel-worker.ts', import.meta.url), { type: 'module' });
  worker.addEventListener('message', (event: MessageEvent<DuelAnswer>) => {
    const job = workers.get(worker);
    workers.set(worker, null);
    if (job?.request === request) {
      const answer = event.data;
      if (answer.ok) {
        change({ fought: [...shown.fought, answer.fought] });
      } else {
        waiting = [];
        change({ failure: answer.message });
      }
    }
    give();
  });
  worker.addEventListener('error', (event) => {
    // It answers no more, so it is neither given another Duel nor kept.
    worker.terminate();
    workers.delete(worker);
    waiting = [];
    change({ failure: workerFailure(event) });
    give();
  });
  return worker;
}

/** OSIM, Duels: fights the Duels asked for, in place of whatever was fought before. */
export function fightDuels(asked: DuelsAsked): void {
  const variant = JSON.stringify(asked.variant);
  if (variant !== workersVariant) {
    endWorkers();
    workersVariant = variant;
  }
  request += 1;
  waiting = [...duelSeeds(asked.count)];
  change({ asked, fought: [], failure: null });
  give();
}

/** OSIM, Duels: stops the Duels that are being fought, e.g. when the screen closes. What came of the others stays. */
export function stopDuels(): void {
  waiting = [];
  request += 1;
  endWorkers();
  change({ running: false });
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useDuels = (): DuelsShown => useSyncExternalStore(subscribe, () => shown);
