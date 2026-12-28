/**
 * MISSION, Mission resolution: fights the Tactical combats of Missions, each in a Web Worker of its own, so that several
 * are fought at once and the screen answers meanwhile. The Missions dialog has them fought as the Player decides, and the
 * engine asks for all that an Advance turn needs through `EngineEnvironment.fightTacticalCombats`. Each is known by the
 * text of its Tactical setup seed and fought once: whoever asks for it again gets what is known.
 */
import { useSyncExternalStore } from 'react';
import {
  playedSetupSeedOf,
  tacticalCombatResultOf,
  type Result,
  type TacticalCombatResult,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { workerFailure } from '../worker-failure.ts';
import { lookOf, type FightLook } from './fight-look.ts';
import type { MissionFightAnswer } from './mission-fight-worker.ts';

/** One Tactical combat, as far as it is fought. */
export interface MissionFight {
  /** How it stands, or how it ended; null before it has begun. */
  readonly look: FightLook | null;
  /** Null until it is fought. */
  readonly result: TacticalCombatResult | null;
  /** Why it could not be fought; null where nothing went wrong. */
  readonly failure: string | null;
}

export interface MissionFightsNow {
  /** Those that are fought, or wait for it, or were fought lately, by the texts of their Tactical setup seeds. */
  readonly fights: ReadonlyMap<string, MissionFight>;
  /** The Tactical setup seeds that an Advance turn waits for, in the order of their Missions; empty while none waits. */
  readonly awaited: readonly string[];
}

/** The most Tactical combats fought at once: each Worker holds some hundred megabytes. */
const MOST_WORKERS = 6;
/** How many Workers there are at most: a core stays free for the screen. */
const workerCount = (): number =>
  Math.max(1, Math.min(MOST_WORKERS, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1));
/** How long, in milliseconds, the Workers are kept once they have nothing to fight, so that the next Turn is quick. */
const REST_TIME = 60_000;
/** How many fought Tactical combats are known at most; the one that was fought first is forgotten first. */
const MOST_KNOWN = 40;

const WAITING: MissionFight = { look: null, result: null, failure: null };

class MissionFights {
  private current: MissionFightsNow = { fights: new Map(), awaited: [] };
  private readonly listeners = new Set<() => void>();
  /** Each Worker with the Tactical setup seed that it fights, or null. */
  private readonly workers = new Map<Worker, string | null>();
  /** The Tactical setup seeds that no Worker has begun yet, the next one first. */
  private waiting: readonly string[] = [];
  private rest: ReturnType<typeof setTimeout> | undefined;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): MissionFightsNow => this.current;

  /** Has a Tactical combat fought, unless it is or was. */
  begin(setupSeed: string): void {
    const known = this.current.fights.get(setupSeed);
    if (known === undefined || known.failure !== null) {
      this.waiting = [...this.waiting, setupSeed];
      this.tell(setupSeed, WAITING);
      this.give();
    }
  }

  /** Stops a Tactical combat that is not fought to its end yet, and forgets it. */
  stop(setupSeed: string): void {
    if (this.current.fights.get(setupSeed)?.result !== null) {
      return;
    }
    this.waiting = this.waiting.filter((seed) => seed !== setupSeed);
    for (const [worker, seed] of this.workers) {
      if (seed === setupSeed) {
        this.close(worker);
      }
    }
    const fights = new Map(this.current.fights);
    fights.delete(setupSeed);
    this.change({ ...this.current, fights });
    this.give();
  }

  /** What is known of a Tactical combat, or now is, e.g. since the Player fought it themselves. */
  tell(setupSeed: string, fight: MissionFight): void {
    const fights = new Map(this.current.fights);
    if (fight.result !== null) {
      // It is the last of the fought ones now.
      fights.delete(setupSeed);
    }
    fights.set(setupSeed, fight);
    const fought = [...fights].filter(
      ([seed, { result }]) => result !== null && !this.current.awaited.includes(seed),
    );
    for (const [seed] of fought.slice(0, Math.max(0, fought.length - MOST_KNOWN))) {
      fights.delete(seed);
    }
    this.change({ ...this.current, fights });
  }

  /** Has every Tactical combat fought that is not, and tells the Results in the order of the Tactical setup seeds. */
  resultsOf(setupSeeds: readonly string[]): Promise<readonly TacticalCombatResult[]> {
    this.change({ ...this.current, awaited: setupSeeds });
    for (const setupSeed of setupSeeds) {
      this.begin(setupSeed);
    }
    return new Promise((resolve, reject) => {
      const look = () => {
        const fights = setupSeeds.map((seed) => this.current.fights.get(seed) ?? WAITING);
        const results = fights.flatMap(({ result }) => (result === null ? [] : [result]));
        const failure = fights.find((fight) => fight.failure !== null)?.failure ?? null;
        if (failure === null && results.length < fights.length) {
          return;
        }
        end();
        this.change({ ...this.current, awaited: [] });
        if (failure === null) {
          resolve(results);
        } else {
          reject(new Error(failure));
        }
      };
      const end = this.subscribe(look);
      look();
    });
  }

  /** Gives what waits to the Workers that have nothing to fight. */
  private give(): void {
    clearTimeout(this.rest);
    const idle = [...this.workers].flatMap(([worker, seed]) => (seed === null ? [worker] : []));
    while (this.waiting.length > 0) {
      const worker = idle.pop() ?? (this.workers.size < workerCount() ? this.open() : null);
      const [setupSeed, ...rest] = this.waiting;
      if (worker === null || setupSeed === undefined) {
        return;
      }
      this.waiting = rest;
      this.workers.set(worker, setupSeed);
      worker.postMessage(setupSeed);
    }
    if (idle.length === this.workers.size) {
      this.rest = setTimeout(() => {
        idle.forEach((worker) => {
          this.close(worker);
        });
      }, REST_TIME);
    }
  }

  private open(): Worker {
    const worker = new Worker(new URL('./mission-fight-worker.ts', import.meta.url), { type: 'module' });
    this.workers.set(worker, null);
    worker.addEventListener('message', ({ data }: MessageEvent<MissionFightAnswer>) => {
      const setupSeed = this.workers.get(worker);
      if (setupSeed === undefined || setupSeed === null) {
        return;
      }
      const fight = this.current.fights.get(setupSeed) ?? WAITING;
      if (data.kind === 'look') {
        this.tell(setupSeed, { ...fight, look: data.look });
        return;
      }
      this.workers.set(worker, null);
      this.tell(
        setupSeed,
        data.kind === 'fought' ? { ...fight, result: data.result } : { ...WAITING, failure: data.message },
      );
      this.give();
    });
    worker.addEventListener('error', (event) => {
      const setupSeed = this.workers.get(worker) ?? null;
      this.close(worker);
      if (setupSeed !== null) {
        this.tell(setupSeed, { ...WAITING, failure: workerFailure(event) });
      }
      this.give();
    });
    return worker;
  }

  private close(worker: Worker): void {
    worker.terminate();
    this.workers.delete(worker);
  }

  private change(current: MissionFightsNow): void {
    this.current = current;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const missionFights = new MissionFights();

/** Has the Tactical combat of a Tactical setup seed fought, unless it is or was. */
export const beginFight = (setupSeed: string): void => {
  missionFights.begin(setupSeed);
};

/** Stops a Tactical combat that is not fought to its end yet. */
export const stopFight = (setupSeed: string): void => {
  missionFights.stop(setupSeed);
};

/**
 * Keeps how a Tactical combat ended that the Player fought themselves, so that nobody fights it again to know. Returns
 * its Tactical setup seed, with all that the Player ordered; `setupSeed` is what the Mission is auto-resolved from.
 */
export function keepFought(setupSeed: string, fought: TacticalCombatState): Result<string> {
  const played = playedSetupSeedOf(setupSeed, fought);
  if (played.ok) {
    missionFights.tell(played.value, {
      look: lookOf(fought, fought.log.length),
      result: tacticalCombatResultOf(fought),
      failure: null,
    });
  }
  return played;
}

/** `EngineEnvironment.fightTacticalCombats` of the browser. */
export const fightTacticalCombats = (
  setupSeeds: readonly string[],
): Promise<readonly TacticalCombatResult[]> => missionFights.resultsOf(setupSeeds);

/** What is fought now, and for what an Advance turn waits. */
export const useMissionFights = (): MissionFightsNow =>
  useSyncExternalStore(missionFights.subscribe, missionFights.now);
