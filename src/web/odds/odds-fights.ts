/**
 * QCOMBAT, Odds of a Mission: has the Quick combats fought by which the odds of two teams are told, in some Web Workers at
 * once, whenever the teams change. Only the newest teams count. What came of some teams is kept until the page is left, so
 * that a change which is taken back shows at once.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { ODDS_COMBATS, type QuickCombatTotals, type RulesVariant } from '../../engine/index.ts';
import { partsOf, together, type OddsSetup, type QuickPart } from '../../simulators/odds.ts';
import { WorkerCrew } from '../worker-crew.ts';
import type { WorkerAnswer } from '../worker-tools.ts';
import type { OddsAsk } from './odds-worker.ts';

/** What is known of the odds of two teams. */
export interface OddsKnown {
  /** How the Quick combats ended; null where they cannot be fought, and until the first are over. */
  readonly totals: QuickCombatTotals | null;
  /** Whether `totals` are of the teams as they are now, and not as they were just before. */
  readonly settled: boolean;
  /** Why the Quick combats cannot be fought; null where they can. */
  readonly failure: string | null;
}

/** The two teams of which the odds are asked, and how far their Quick combats are. */
interface Asked {
  readonly key: string;
  readonly setup: OddsSetup;
  readonly variant: RulesVariant | null;
  readonly open: QuickPart[];
  readonly fought: QuickCombatTotals[];
}

/** More Workers were hardly faster: the largest Mission takes all of these a fifth of a second. */
const MOST_WORKERS = 4;
/** So few Quick combats are given to a Worker at once that it soon turns to newer teams. */
const AT_ONCE = 10;
/** Of so many teams the odds are kept. */
const MOST_KEPT = 200;

const NOTHING: OddsKnown = { totals: null, settled: false, failure: null };
const NOBODY: OddsKnown = { totals: null, settled: true, failure: null };

class OddsFights {
  private asked: Asked | null = null;
  private readonly kept = new Map<string, QuickCombatTotals>();
  private readonly crew = new WorkerCrew<OddsAsk, QuickCombatTotals>(
    () => new Worker(new URL('./odds-worker.ts', import.meta.url), { type: 'module' }),
    MOST_WORKERS,
  );
  private readonly listeners = new Set<() => void>();
  private known: OddsKnown = NOTHING;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): OddsKnown => this.known;

  /** From now on the odds are those of these teams, or of nobody, with a Variant or the game as it is. */
  want(setup: OddsSetup | null, variant: RulesVariant | null): void {
    const key = JSON.stringify([setup, variant]);
    if (this.asked?.key === key) {
      return;
    }
    if (setup === null) {
      this.asked = null;
      this.show(NOBODY);
      return;
    }
    this.asked = { key, setup, variant, open: [...partsOf(ODDS_COMBATS, AT_ONCE)], fought: [] };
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
        if (totals.fought === ODDS_COMBATS) {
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

  private show(known: OddsKnown): void {
    this.known = known;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const oddsFights = new OddsFights();

/**
 * The odds of two teams, which follow every change of them; of nobody for null. `setup` must stay the same object while the
 * teams do.
 */
export function useOdds(setup: OddsSetup | null, variant: RulesVariant | null): OddsKnown {
  useEffect(() => {
    oddsFights.want(setup, variant);
  }, [setup, variant]);
  useEffect(
    () => () => {
      oddsFights.close();
    },
    [],
  );
  return useSyncExternalStore(oddsFights.subscribe, oddsFights.now);
}
