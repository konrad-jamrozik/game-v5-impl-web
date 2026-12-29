/**
 * Some Web Workers of one kind that share the work: each is asked one thing at a time, and answers it once. They are opened
 * as they are needed, and stay open until the crew is closed.
 */
import { workerFailure } from './worker-failure.ts';
import type { WorkerAnswer } from './worker-tools.ts';

export class WorkerCrew<Ask, T> {
  /** Whom each Worker is to answer; null for one that has nothing to do. */
  private readonly workers = new Map<Worker, ((answer: WorkerAnswer<T>) => void) | null>();
  private readonly open: () => Worker;
  private readonly most: number;

  /** At most so many of them, and two fewer than the computer has threads, which stay free for everything else. */
  constructor(open: () => Worker, most: number) {
    this.open = open;
    this.most = Math.max(1, Math.min(most, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2));
  }

  /** Whether one of them can take more work. */
  get isFree(): boolean {
    return this.idle() !== undefined || this.workers.size < this.most;
  }

  /** Has one of them that is free do a piece of work. Where it crashes, the answer is what to tell of that. */
  ask(work: Ask): Promise<WorkerAnswer<T>> {
    const worker = this.idle() ?? this.another();
    return new Promise((resolve) => {
      this.workers.set(worker, resolve);
      worker.postMessage(work);
    });
  }

  /** Ends them all, at once. Whoever still waits for an answer gets none. */
  close(): void {
    for (const worker of this.workers.keys()) {
      worker.terminate();
    }
    this.workers.clear();
  }

  private idle(): Worker | undefined {
    return [...this.workers].find(([, asker]) => asker === null)?.[0];
  }

  private another(): Worker {
    const worker = this.open();
    worker.addEventListener('message', ({ data }: MessageEvent<WorkerAnswer<T>>) => {
      const answer = this.workers.get(worker);
      this.workers.set(worker, null);
      answer?.(data);
    });
    worker.addEventListener('error', (event) => {
      const answer = this.workers.get(worker);
      worker.terminate();
      this.workers.delete(worker);
      answer?.({ ok: false, message: workerFailure(event) });
    });
    return worker;
  }
}
