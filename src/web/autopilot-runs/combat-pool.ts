/**
 * ASIM: fights Combats in Web Workers, one in each at a time, as many at once as the computer and the browser allow.
 *
 * What limits them is memory. Chrome keeps the JavaScript heaps of a page and of all its Workers in one window of 4 GB,
 * and the whole page dies once that is full. A Worker that fights a Tactical combat holds some 110 MB of it with 30
 * Combatants and 140 MB with 150, most of it for garbage that is not collected yet. So the pool holds what its Combats
 * take together below `HEAP`, which leaves room for the page and for the Workers that play the runs.
 */
import type { TacticalCombatResult } from '../../engine/index.ts';
import { workerFailure } from '../worker-failure.ts';
import type { CombatAnswer, CombatRequest, CombatStanding } from './combat-worker.ts';
import { setupOf } from '../../simulators/runs/run.ts';

/** What the Combats that are fought at once may take of the heap together, in MB. */
const HEAP = 2_700;
/**
 * The most Workers that a page has for one purpose, whatever the computer has. More of them were no faster on one with 32
 * threads, neither for Tactical combats nor for runs with Quick combats: they wait for its memory, and fill the heap.
 */
const MOST_WORKERS = 16;
/** After a Combat of so many Combatants its Worker is closed, so that what it left behind is gone at once. */
const LARGE = 60;

/** What a Combat takes of the heap at most, in MB. */
const heapOf = ({ kind }: CombatRequest, combatants: number): number =>
  kind === 'quick' ? 60 : 100 + 0.3 * combatants;

/**
 * How many Web Workers may work at once: two of the computer's threads stay free for the page and for everything else,
 * and each needs some 300 MB of memory. `deviceMemory`, in GB, is told by Chrome and Edge alone.
 */
export function threadsOffered(): number {
  const { hardwareConcurrency, deviceMemory } = globalThis.navigator as Navigator & {
    readonly deviceMemory?: number;
  };
  return Math.max(1, Math.min(MOST_WORKERS, hardwareConcurrency - 2, Math.floor((deviceMemory ?? 8) * 2)));
}

interface CombatFought {
  readonly result: TacticalCombatResult;
  /** How long a Worker worked on it, in milliseconds. */
  readonly ms: number;
}

/** A Combat that was stopped before it had ended. */
export class CombatStopped extends Error {
  /** How long a Worker had worked on it, in milliseconds. */
  readonly ms: number;

  constructor(ms: number) {
    super('The Combat was stopped.');
    this.ms = ms;
  }
}

interface Job {
  readonly request: CombatRequest;
  readonly combatants: number;
  readonly onStanding: (standing: CombatStanding) => void;
  readonly take: (fought: CombatFought) => void;
  readonly fail: (failure: Error) => void;
  /** When a Worker began it, by `performance.now`; null while it waits. */
  begunAt: number | null;
}

const stopped = ({ begunAt }: Job): CombatStopped =>
  new CombatStopped(begunAt === null ? 0 : performance.now() - begunAt);

const jobOf = (request: CombatRequest, hears: Pick<Job, 'onStanding' | 'take' | 'fail'>): Job => {
  const setup = setupOf(request.setupSeed);
  return {
    ...hears,
    request,
    combatants: setup === null ? 0 : setup.agents.length + setup.enemies.length,
    begunAt: null,
  };
};

/** Fights a Combat while no other is fought, and tells how many its Worker had fought before. */
export type FightAlone = (request: CombatRequest) => Promise<CombatFought & { readonly before: number }>;

/** A Combat that was handed to the pool. */
export interface CombatAsked {
  readonly fought: Promise<CombatFought>;
  /** Stops it, also while it still waits; `fought` then fails with `CombatStopped`. */
  readonly stop: () => void;
}

export class CombatPool {
  private readonly most: number;
  /** Each Worker with the Combat that it fights, or null. */
  private readonly workers = new Map<Worker, Job | null>();
  /** How many Combats each of them has fought: the first few take it up to three times as long. */
  private readonly fought = new Map<Worker, number>();
  private waiting: readonly Job[] = [];
  /** The most Workers that fought at once since it was asked for last. */
  private busiest = 0;
  /** How much work asks for the computer alone, and what waits for the last Combat to end. */
  private held = 0;
  private readonly onIdle: (() => void)[] = [];

  constructor(most = threadsOffered()) {
    this.most = most;
  }

  /** Has a Combat fought once it is its turn. `onStanding` hears now and then how a Tactical combat stands. */
  fight(
    request: CombatRequest,
    onStanding: (standing: CombatStanding) => void = () => undefined,
  ): CombatAsked {
    let asked: Job | null = null;
    const fought = new Promise<CombatFought>((take, fail) => {
      asked = jobOf(request, { onStanding, take, fail });
      this.waiting = [...this.waiting, asked];
    });
    this.give();
    return {
      fought,
      stop: () => {
        if (asked !== null) {
          this.stop(asked);
        }
      },
    };
  }

  /** The most Combats that were fought at once since this was asked last. */
  takeBusiest(): number {
    const most = this.busiest;
    this.busiest = this.working();
    return most;
  }

  /**
   * Does some work while no Combat is fought: it begins once those under way have ended, and the others wait for it. The
   * Combats of the work itself are fought one after the other with the function that it is given, by the Worker that has
   * fought the most so far.
   */
  async alone<T>(work: (fight: FightAlone) => Promise<T>): Promise<T> {
    this.held += 1;
    try {
      while (this.working() > 0) {
        await new Promise<void>((resolve) => {
          this.onIdle.push(resolve);
        });
      }
      return await work(async (request) => {
        const [most] = [...this.workers.keys()].sort((a, b) => this.foughtBy(b) - this.foughtBy(a));
        const worker = most ?? this.open();
        const before = this.foughtBy(worker);
        return {
          ...(await new Promise<CombatFought>((take, fail) => {
            this.begin(worker, jobOf(request, { onStanding: () => undefined, take, fail }));
          })),
          before,
        };
      });
    } finally {
      this.held -= 1;
      this.give();
    }
  }

  private foughtBy(worker: Worker): number {
    return this.fought.get(worker) ?? 0;
  }

  private begin(worker: Worker, job: Job): void {
    job.begunAt = performance.now();
    this.workers.set(worker, job);
    worker.postMessage(job.request);
  }

  private working(): number {
    return [...this.workers.values()].filter((job) => job !== null).length;
  }

  /** Stops everything, and lets go of the Workers. */
  close(): void {
    const jobs = [...this.waiting, ...this.workers.values()];
    this.waiting = [];
    for (const worker of [...this.workers.keys()]) {
      this.shut(worker);
    }
    for (const job of jobs) {
      job?.fail(stopped(job));
    }
    this.tellIdle();
  }

  private tellIdle(): void {
    if (this.working() === 0) {
      for (const tell of this.onIdle.splice(0)) {
        tell();
      }
    }
  }

  private stop(job: Job): void {
    const waits = this.waiting.includes(job);
    this.waiting = this.waiting.filter((each) => each !== job);
    const worker = [...this.workers].find(([, each]) => each === job)?.[0];
    if (worker !== undefined) {
      this.shut(worker);
    }
    if (waits || worker !== undefined) {
      job.fail(stopped(job));
    }
    this.give();
  }

  /** Gives what waits to the Workers, in its order. */
  private give(): void {
    this.tellIdle();
    while (this.held === 0) {
      const [job, ...rest] = this.waiting;
      if (job === undefined) {
        return;
      }
      const fought = [...this.workers.values()].flatMap((each) => (each === null ? [] : [each]));
      const heap = [...fought, job].reduce((sum, each) => sum + heapOf(each.request, each.combatants), 0);
      const idle = [...this.workers].find(([, each]) => each === null)?.[0];
      if ((fought.length > 0 && heap > HEAP) || (idle === undefined && this.workers.size >= this.most)) {
        return;
      }
      this.waiting = rest;
      this.busiest = Math.max(this.busiest, fought.length + 1);
      this.begin(idle ?? this.open(), job);
    }
  }

  private open(): Worker {
    const worker = new Worker(new URL('./combat-worker.ts', import.meta.url), { type: 'module' });
    this.workers.set(worker, null);
    worker.addEventListener('message', ({ data }: MessageEvent<CombatAnswer>) => {
      const job = this.workers.get(worker) ?? null;
      if (job === null) {
        return;
      }
      if (data.kind === 'standing') {
        job.onStanding(data.standing);
        return;
      }
      if (job.combatants >= LARGE && job.request.kind === 'tactical') {
        this.shut(worker);
      } else {
        this.workers.set(worker, null);
        this.fought.set(worker, this.foughtBy(worker) + 1);
      }
      if (data.kind === 'fought') {
        job.take({ result: data.result, ms: data.ms });
      } else {
        job.fail(new Error(data.message));
      }
      this.give();
    });
    worker.addEventListener('error', (event) => {
      const job = this.workers.get(worker) ?? null;
      this.shut(worker);
      job?.fail(new Error(workerFailure(event)));
      this.give();
    });
    return worker;
  }

  private shut(worker: Worker): void {
    worker.terminate();
    this.workers.delete(worker);
    this.fought.delete(worker);
  }
}
