/**
 * VALUES, The Test team, Quick combats: has the Test team, and the teams by which the smallest one is found that wins as
 * often as asked, fight at every Mission site, several at once, each in a Web Worker. What came of a team is kept until the
 * page is left, by everything on which it depends, so after a change only those fight again whose Combats can go otherwise.
 */
import type { RulesVariant } from '../../engine/index.ts';
import {
  keyOfFight,
  siteStanding,
  type Probe,
  type SiteFight,
  type SiteStanding,
  type TeamFought,
} from '../../simulators/values/site-fights.ts';
import type { Changes } from '../../simulators/variants/variant.ts';
import { workerFailure } from '../worker-failure.ts';
import type { ProbeAnswer, ProbeAsk } from './quick-worker.ts';

/** What is known of the Quick combats at the Mission sites. */
export interface QuickKnown {
  /** How far those at each Mission site are, by its identifier. */
  readonly sites: ReadonlyMap<string, SiteStanding>;
  readonly goesOn: boolean;
  /** How many were fought since something changed last, and how long that took, in milliseconds. */
  readonly fought: number;
  readonly ms: number;
  /** Why some could not be fought; null where all could. */
  readonly failure: string | null;
}

/** A Mission site at which the Test team fights, and the key of what is known of it. */
interface Wanted {
  readonly fight: SiteFight;
  readonly key: string;
}

/** What a Worker is at. */
interface UnderWay {
  readonly key: string;
  readonly probe: Probe;
}

/** More Workers were no faster: all the Quick combats together take a thread only a few seconds. */
const MOST_WORKERS = 8;
/** Of so many Mission sites, each with all on which its Combats depend, it is kept what came of the teams. */
const MOST_KEPT = 500;
/** What is known is shown at most so often while it still grows, in milliseconds, so that the screen stays quick. */
const SHOWN_EVERY = 60;

/** How many Workers there are at most: two threads of the computer stay free for the screen and for everything else. */
const workerCount = (): number =>
  Math.max(1, Math.min(MOST_WORKERS, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2));

const probeKey = ({ agents, whole }: Probe): string => `${agents}${whole ? ' whole' : ''}`;

class QuickFights {
  private wanted: readonly Wanted[] = [];
  private variant: RulesVariant | null = null;
  /** What came of the teams at each Mission site, by the key of the site and then by the team; the oldest first. */
  private readonly known = new Map<string, Map<string, TeamFought>>();
  private readonly workers = new Map<Worker, UnderWay | null>();
  private readonly listeners = new Set<() => void>();
  private shown: QuickKnown = { sites: new Map(), goesOn: false, fought: 0, ms: 0, failure: null };
  private showing: ReturnType<typeof setTimeout> | undefined;
  private begunAt = 0;
  private fought = 0;
  private failure: string | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): QuickKnown => this.shown;

  /** Has the Test team fight at some Mission sites from now on, and at no others, with a Variant or the game as it is. */
  want(fights: readonly SiteFight[], changes: Changes, variant: RulesVariant | null): void {
    this.wanted = fights.map((fight) => ({ fight, key: keyOfFight(fight, changes, 'quick') }));
    this.variant = variant;
    for (const { key } of this.wanted) {
      const teams = this.known.get(key) ?? new Map<string, TeamFought>();
      this.known.delete(key);
      this.known.set(key, teams);
    }
    for (const key of [...this.known.keys()].slice(0, Math.max(0, this.known.size - MOST_KEPT))) {
      this.known.delete(key);
    }
    this.failure = null;
    this.fought = 0;
    this.begunAt = performance.now();
    this.give();
    this.show();
  }

  /** Ends the Workers, e.g. when the screen closes. What is known stays. */
  close(): void {
    this.wanted = [];
    for (const worker of this.workers.keys()) {
      worker.terminate();
    }
    this.workers.clear();
    clearTimeout(this.showing);
    this.showing = undefined;
  }

  private standingOf({ fight, key }: Wanted): SiteStanding {
    const teams = this.known.get(key);
    return siteStanding(fight, (probe) => teams?.get(probeKey(probe)));
  }

  /** Gives the teams that are to fight next to the Workers that have none: the Test team first, at every Mission site. */
  private give(): void {
    if (this.failure !== null) {
      return;
    }
    const underWay = new Set(
      [...this.workers.values()].flatMap((at) => (at === null ? [] : [`${probeKey(at.probe)} ${at.key}`])),
    );
    const next = this.wanted
      .flatMap(({ fight, key }) =>
        this.standingOf({ fight, key }).next.map((probe) => ({ fight, key, probe })),
      )
      .filter(({ key, probe }) => !underWay.has(`${probeKey(probe)} ${key}`))
      .sort((a, b) => Number(b.probe.whole) - Number(a.probe.whole));
    const idle = [...this.workers].flatMap(([worker, at]) => (at === null ? [worker] : []));
    for (const { fight, key, probe } of next) {
      const worker = idle.pop() ?? (this.workers.size < workerCount() ? this.open() : null);
      if (worker === null) {
        return;
      }
      this.workers.set(worker, { key, probe });
      worker.postMessage({ fight, probe, variant: this.variant } satisfies ProbeAsk);
    }
  }

  private open(): Worker {
    const worker = new Worker(new URL('./quick-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<ProbeAnswer>) => {
      const at = this.workers.get(worker) ?? null;
      this.workers.set(worker, null);
      if (data.ok) {
        if (at !== null) {
          this.known.get(at.key)?.set(probeKey(at.probe), data.fought);
        }
        this.fought += data.fought.fought;
      } else if (at !== null && this.wanted.some(({ key }) => key === at.key)) {
        this.failure = data.message;
      }
      this.give();
      this.show();
    });
    worker.addEventListener('error', (event) => {
      worker.terminate();
      this.workers.delete(worker);
      this.failure = workerFailure(event);
      this.show();
    });
    return worker;
  }

  private goesOn(): boolean {
    return [...this.workers.values()].some((at) => at !== null);
  }

  /** Shows what is known now: at once when nothing goes on any more, and otherwise in a moment, together with the next. */
  private show(): void {
    const now = () => {
      clearTimeout(this.showing);
      this.showing = undefined;
      const goesOn = this.goesOn();
      this.shown = {
        sites: new Map(this.wanted.map((wanted) => [wanted.fight.site, this.standingOf(wanted)])),
        goesOn,
        fought: this.fought,
        ms: this.fought === 0 ? 0 : performance.now() - this.begunAt,
        failure: this.failure,
      };
      for (const listener of this.listeners) {
        listener();
      }
    };
    if (!this.goesOn()) {
      now();
    } else {
      this.showing ??= setTimeout(now, SHOWN_EVERY);
    }
  }
}

/** One for the whole page, so that what is known is still known when the screen is opened again. */
export const quickFights = new QuickFights();
