/**
 * QCOMBAT, Quick win rate: has the Quick combats fought that the Quick win rate of two teams counts, in some Web Workers at
 * once, whenever the teams change. Only the newest teams count. What came of some teams is kept until the page is left, so
 * that a change which is taken back shows at once.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { RATE_COMBATS, type QuickCombatTotals, type RulesVariant } from '../../engine/index.ts';
import { partsOf, together, type RateSetup, type QuickPart } from '../../simulators/quick-rate.ts';
import { WorkerCrew } from '../worker-crew.ts';
import type { WorkerAnswer } from '../worker-tools.ts';
import type { RateAsk } from './rate-worker.ts';

/** What is known of the Quick win rate of two teams. */
export interface RateKnown {
  /** How the Quick combats ended; null where they cannot be fought, and until the first are over. */
  readonly totals: QuickCombatTotals | null;
  /** Whether `totals` are of the teams as they are now, and not as they were just before. */
  readonly settled: boolean;
  /** Why the Quick combats cannot be fought; null where they can. */
  readonly failure: string | null;
}

/** The two teams of which it is asked, and how far their Quick combats are. */
interface Asked {
  readonly key: string;
  readonly setup: RateSetup;
  readonly variant: RulesVariant | null;
  readonly open: QuickPart[];
  readonly fought: QuickCombatTotals[];
}

/** More Workers were hardly faster: the largest Mission takes all of these a fifth of a second. */
const MOST_WORKERS = 4;
/** So few Quick combats are given to a Worker at once that it soon turns to newer teams. */
const AT_ONCE = 10;
/** Of so many teams it is kept. */
const MOST_KEPT = 200;

const NOTHING: RateKnown = { totals: null, settled: false, failure: null };
const NOBODY: RateKnown = { totals: null, settled: true, failure: null };

class RateFights {
  private asked: Asked | null = null;
  private readonly kept = new Map<string, QuickCombatTotals>();
  private readonly crew = new WorkerCrew<RateAsk, QuickCombatTotals>(
    () => new Worker(new URL('./rate-worker.ts', import.meta.url), { type: 'module' }),
    MOST_WORKERS,
  );
  private readonly listeners = new Set<() => void>();
  private known: RateKnown = NOTHING;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): RateKnown => this.known;

  /** From now on it is about these teams, or nobody, with a Variant or the game as it is. */
  want(setup: RateSetup | null, variant: RulesVariant | null): void {
    const key = JSON.stringify([setup, variant]);
    if (this.asked?.key === key) {
      return;
    }
    if (setup === null) {
      this.asked = null;
      this.show(NOBODY);
      return;
    }
    this.asked = { key, setup, variant, open: [...partsOf(RATE_COMBATS, AT_ONCE)], fought: [] };
    const totals = this.kept.get(key);
    if (totals !== undefined) {
      this.asked.open.length = 0;
      this.show({ totals, settled: true, failure: null });
      return;
    }
    this.show({ ...this.known, settled: false, failure: null });
    this.give();
  }

  /** Ends the Workers, e.g. when the teams are no longer shown. */
  close(): void {
    this.asked = null;
    this.crew.close();
    this.known = NOTHING;
  }

  private give(): void {
    while (this.crew.isFree) {
      const { asked } = this;
      const part = asked?.open.shift();
      if (asked === null || part === undefined) {
        return;
      }
      void this.crew.ask({ setup: asked.setup, variant: asked.variant, part }).then((answer) => {
        this.take(asked, answer);
      });
    }
  }

  private take(asked: Asked, answer: WorkerAnswer<QuickCombatTotals>): void {
    // What was fought for teams that have changed since tells nothing.
    if (asked === this.asked) {
      if (answer.ok) {
        asked.fought.push(answer.value);
        const totals = together(asked.fought);
        if (totals.fought === RATE_COMBATS) {
          this.keep(asked.key, totals);
          this.show({ totals, settled: true, failure: null });
        }
      } else {
        asked.open.length = 0;
        this.show({ totals: null, settled: true, failure: answer.message });
      }
    }
    this.give();
  }

  private keep(key: string, totals: QuickCombatTotals): void {
    this.kept.set(key, totals);
    for (const old of [...this.kept.keys()].slice(0, Math.max(0, this.kept.size - MOST_KEPT))) {
      this.kept.delete(old);
    }
  }

  private show(known: RateKnown): void {
    this.known = known;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const rateFights = new RateFights();

/**
 * The Quick win rate of two teams, which follows every change of them; of nobody for null. `setup` must stay the same object
 * while the teams do.
 */
export function useQuickRate(setup: RateSetup | null, variant: RulesVariant | null): RateKnown {
  useEffect(() => {
    rateFights.want(setup, variant);
  }, [setup, variant]);
  useEffect(
    () => () => {
      rateFights.close();
    },
    [],
  );
  return useSyncExternalStore(rateFights.subscribe, rateFights.now);
}
