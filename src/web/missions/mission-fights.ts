/**
 * MISSION, Mission resolution: fights the Tactical combats that an Advance turn needs, each in a Web Worker of its own,
 * so that several are fought at once and the screen answers meanwhile. The engine asks for them through
 * `EngineEnvironment.fightTacticalCombats` and goes on once it has every result.
 */
import { useSyncExternalStore } from 'react';
import type { TacticalCombatResult } from '../../engine/index.ts';
import { workerFailure } from '../worker-failure.ts';
import type { FightLook } from './fight-look.ts';
import type { MissionFightAnswer } from './mission-fight-worker.ts';

/** One of the Tactical combats that the engine waits for. */
export interface MissionFight {
  readonly setupSeed: string;
  /** How it stands; null before it has begun. */
  readonly look: FightLook | null;
  readonly result: TacticalCombatResult | null;
}

/** The most Tactical combats fought at once: each Worker holds some hundred megabytes. */
const MOST_WORKERS = 6;
/** How many Workers there are at most: a core stays free for the screen. */
const workerCount = (): number =>
  Math.max(1, Math.min(MOST_WORKERS, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1));
/** How long, in milliseconds, the Workers are kept once they have nothing to fight, so that the next Turn is quick. */
const REST_TIME = 60_000;

class MissionFights {
  /** Those that the engine waits for, in the order in which it asked for them; empty while it waits for none. */
  private fights: readonly MissionFight[] = [];
  private readonly listeners = new Set<() => void>();
  /** Each Worker with the place of what it fights in `fights`, or null. */
  private readonly workers = new Map<Worker, number | null>();
  /** The places of those that no Worker has begun yet. */
  private waiting: number[] = [];
  private asked: {
    readonly resolve: (results: readonly TacticalCombatResult[]) => void;
    readonly reject: (error: Error) => void;
  } | null = null;
  private rest: ReturnType<typeof setTimeout> | undefined;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): readonly MissionFight[] => this.fights;

  /** Fights the Tactical combat of each Tactical setup seed to its end; the results are in the order of the seeds. */
  fight(setupSeeds: readonly string[]): Promise<readonly TacticalCombatResult[]> {
    return new Promise((resolve, reject) => {
      this.asked = { resolve, reject };
      this.waiting = setupSeeds.map((_, place) => place);
      this.change(setupSeeds.map((setupSeed) => ({ setupSeed, look: null, result: null })));
      this.give();
    });
  }

  private give(): void {
    clearTimeout(this.rest);
    const idle = [...this.workers].flatMap(([worker, place]) => (place === null ? [worker] : []));
    while (this.waiting.length > 0) {
      const worker = idle.pop() ?? (this.workers.size < workerCount() ? this.open() : null);
      if (worker === null) {
        return;
      }
      const place = this.waiting.shift() as number;
      this.workers.set(worker, place);
      worker.postMessage(this.fights[place]?.setupSeed);
    }
    if (this.fights.every(({ result }) => result !== null)) {
      this.end();
    }
  }

  /** Hands the results to the engine once there is one for each. */
  private end(): void {
    const { asked } = this;
    const results = this.fights.flatMap(({ result }) => (result === null ? [] : [result]));
    this.asked = null;
    this.change([]);
    this.rest = setTimeout(() => {
      this.endWorkers();
    }, REST_TIME);
    asked?.resolve(results);
  }

  private fail(message: string): void {
    const { asked } = this;
    this.asked = null;
    this.waiting = [];
    this.endWorkers();
    this.change([]);
    asked?.reject(new Error(message));
  }

  private endWorkers(): void {
    for (const worker of this.workers.keys()) {
      worker.terminate();
    }
    this.workers.clear();
  }

  private open(): Worker {
    const worker = new Worker(new URL('./mission-fight-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<MissionFightAnswer>) => {
      const place = this.workers.get(worker) ?? null;
      if (place === null) {
        return;
      }
      if (data.kind === 'failed') {
        this.fail(data.message);
        return;
      }
      this.change(
        this.fights.map((fight, index) =>
          index !== place
            ? fight
            : data.kind === 'look'
              ? { ...fight, look: data.look }
              : { ...fight, result: data.result },
        ),
      );
      if (data.kind === 'fought') {
        this.workers.set(worker, null);
        this.give();
      }
    });
    worker.addEventListener('error', (event) => {
      this.fail(workerFailure(event));
    });
    return worker;
  }

  private change(fights: readonly MissionFight[]): void {
    this.fights = fights;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const missionFights = new MissionFights();

/** `EngineEnvironment.fightTacticalCombats` of the browser. */
export const fightTacticalCombats = (
  setupSeeds: readonly string[],
): Promise<readonly TacticalCombatResult[]> => missionFights.fight(setupSeeds);

/** The Tactical combats that an Advance turn waits for now, in the order of their Missions; empty while none does. */
export const useMissionFights = (): readonly MissionFight[] =>
  useSyncExternalStore(missionFights.subscribe, missionFights.now);
