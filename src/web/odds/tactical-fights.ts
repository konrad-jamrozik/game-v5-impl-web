/**
 * VALUES, The Test team, and CSIM, Many Tactical combats: has two sides meet in Tactical combats as often as the Game
 * designer asks for, as many at once as the computer allows. What came of each is kept until the page is left, by all on
 * which it depends, so after a change only those are asked for again that it concerns.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { endOfResult, CONDITIONS } from '../../simulators/runs/run.ts';
import type { Pairing } from '../../simulators/teams.ts';
import { CombatStopped } from '../autopilot-runs/combat-pool.ts';
import { combatPool } from '../autopilot-runs/launching.ts';

/** What came of one Tactical combat. */
interface Fought {
  readonly outcome: CombatOutcome;
  /** How many of the Agents died. */
  readonly dead: number;
}

/** What came of the Tactical combats of a Pairing so far. */
export interface TacticalStanding {
  readonly fought: number;
  readonly won: number;
  /** How many of the Agents died, over all of them. */
  readonly dead: number;
  /** How many more are asked for. */
  readonly open: number;
  /** Each of them by its number, the lowest first. */
  readonly combats: readonly (Fought & { readonly n: number })[];
}

interface TacticalKnown {
  /** By the `id` of the Pairing. */
  readonly standings: ReadonlyMap<string, TacticalStanding>;
  /** How many of those that are asked for are not over yet, of all of them together. */
  readonly open: number;
  /** Why some could not be fought; null where all could, and once it is about others. */
  readonly failure: string | null;
}

/** Of so many Pairings it is kept what came of their Combats. */
const MOST_KEPT = 500;

class TacticalFights {
  private wanted: readonly Pairing[] = [];
  /** What came of the Tactical combats by the key of their Pairing and by their number; the oldest key first. */
  private readonly known = new Map<string, Map<number, Fought>>();
  /** What stops each of those that are not over, by the same. */
  private readonly open = new Map<string, Map<number, () => void>>();
  private readonly listeners = new Set<() => void>();
  private shown: TacticalKnown = { standings: new Map(), open: 0, failure: null };
  private failure: string | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): TacticalKnown => this.shown;

  /** From now on it is about these alone; the Combats of any other that are not over are stopped. */
  want(pairings: readonly Pairing[]): void {
    this.wanted = pairings;
    this.failure = null;
    const keys = new Set(pairings.map(({ key }) => key));
    this.stopWhere((key) => !keys.has(key));
    for (const key of keys) {
      const fought = this.known.get(key);
      if (fought !== undefined) {
        this.known.delete(key);
        this.known.set(key, fought);
      }
    }
    for (const key of [...this.known.keys()].slice(0, Math.max(0, this.known.size - MOST_KEPT))) {
      this.known.delete(key);
    }
    this.show();
  }

  /**
   * Has one of them, or for null each of them, fight so many Tactical combats, those that were fought before included. The
   * Combats with the fewest people come first, since they are over soonest.
   */
  fight(count: number, id: string | null): void {
    this.failure = null;
    for (const pairing of [...this.wanted].sort((a, b) => a.people - b.people)) {
      if (id === null || pairing.id === id) {
        for (let n = 1; n <= count; n += 1) {
          this.begin(pairing, n);
        }
      }
    }
    this.show();
  }

  /** Stops all that are not over. */
  stop(): void {
    this.stopWhere(() => true);
    this.show();
  }

  /** Stops them, and lets go of what they are fought with, e.g. when the screen closes. What is known stays. */
  close(): void {
    this.stopWhere(() => true);
    this.wanted = [];
    combatPool().close();
  }

  private begin({ key, setupSeedOf }: Pairing, n: number): void {
    const open = this.open.get(key) ?? new Map<number, () => void>();
    if (open.has(n) || this.known.get(key)?.has(n) === true) {
      return;
    }
    const asked = combatPool().fight({ setupSeed: setupSeedOf(n), kind: 'tactical' });
    this.open.set(key, open.set(n, asked.stop));
    void asked.fought
      .then(
        ({ result }) => {
          const { outcome, agents } = endOfResult(result);
          const dead = agents.filter(([condition]) => CONDITIONS[condition] === 'dead').length;
          const fought = this.known.get(key) ?? new Map<number, Fought>();
          this.known.set(key, fought.set(n, { outcome, dead }));
        },
        (failure: unknown) => {
          if (!(failure instanceof CombatStopped)) {
            this.failure = failure instanceof Error ? failure.message : String(failure);
          }
        },
      )
      .then(() => {
        if (this.open.get(key) === open) {
          open.delete(n);
        }
        this.show();
      });
  }

  private stopWhere(isToStop: (key: string) => boolean): void {
    for (const [key, open] of [...this.open]) {
      if (isToStop(key)) {
        // First of all, so that those that are asked for anew are not taken for these.
        this.open.delete(key);
        for (const stop of open.values()) {
          stop();
        }
      }
    }
  }

  private show(): void {
    const standings = new Map(
      this.wanted.map(({ id, key }) => {
        const combats = [...(this.known.get(key) ?? [])]
          .map(([n, fought]) => ({ n, ...fought }))
          .sort((a, b) => a.n - b.n);
        return [
          id,
          {
            fought: combats.length,
            won: combats.filter(({ outcome }) => outcome === 'Won').length,
            dead: combats.reduce((sum, { dead }) => sum + dead, 0),
            open: this.open.get(key)?.size ?? 0,
            combats,
          },
        ];
      }),
    );
    this.shown = {
      standings,
      open: [...standings.values()].reduce((sum, { open }) => sum + open, 0),
      failure: this.failure,
    };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** One for the whole page, so that what is known is still known when the screen is opened again. */
export const tacticalFights = new TacticalFights();
