/**
 * VALUES, The Test team, Tactical combats: has the Test team fight Tactical combats at the Mission sites once the Game
 * designer asks for them, as many at once as the computer allows. What came of each is kept until the page is left, by
 * everything on which it depends, so after a change only those of the Mission sites that it concerns are asked for again.
 */
import type { RulesVariant } from '../../engine/index.ts';
import { endOfResult, CONDITIONS } from '../../simulators/runs/run.ts';
import { keyOfFight, tacticalSeedOf, type SiteFight } from '../../simulators/values/site-fights.ts';
import type { Changes } from '../../simulators/variants/variant.ts';
import { CombatStopped } from '../autopilot-runs/combat-pool.ts';
import { combatPool } from '../autopilot-runs/launching.ts';

/** What came of the Tactical combats of the Test team at a Mission site so far. */
export interface TacticalStanding {
  readonly fought: number;
  readonly won: number;
  /** How many of its Agents died, over all of them. */
  readonly dead: number;
  /** How many more are asked for. */
  readonly open: number;
}

interface TacticalKnown {
  /** By the identifier of the Mission site. */
  readonly sites: ReadonlyMap<string, TacticalStanding>;
  /** How many of those that are asked for are not over yet, at all Mission sites together. */
  readonly open: number;
  /** Why some could not be fought; null where all could. */
  readonly failure: string | null;
}

interface Wanted {
  readonly fight: SiteFight;
  readonly key: string;
}

/** What came of one Tactical combat. */
interface Fought {
  readonly won: boolean;
  readonly dead: number;
}

/** Of so many Mission sites, each with all on which its Combats depend, it is kept what came of them. */
const MOST_KEPT = 500;

class TacticalFights {
  private wanted: readonly Wanted[] = [];
  private variant: RulesVariant | null = null;
  /** What came of the Tactical combats by the key of their Mission site and by their number; the oldest key first. */
  private readonly known = new Map<string, Map<number, Fought>>();
  /** What stops each of those that are not over, by the same. */
  private readonly open = new Map<string, Map<number, () => void>>();
  private readonly listeners = new Set<() => void>();
  private shown: TacticalKnown = { sites: new Map(), open: 0, failure: null };
  private failure: string | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): TacticalKnown => this.shown;

  /** From now on it is about these Mission sites; whatever goes on elsewhere, or with other values, is stopped. */
  want(fights: readonly SiteFight[], changes: Changes, variant: RulesVariant | null): void {
    this.wanted = fights.map((fight) => ({
      fight,
      key: `${fight.agents} ${keyOfFight(fight, changes, 'tactical')}`,
    }));
    this.variant = variant;
    const keys = new Set(this.wanted.map(({ key }) => key));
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
   * Has the Test team fight so many Tactical combats at a Mission site, or for null at each of them, those that were fought
   * before included. The Combats with the fewest people come first, since they are over soonest.
   */
  fight(count: number, site: string | null): void {
    this.failure = null;
    const people = ({ fight }: Wanted): number => fight.agents + fight.enemies.length;
    for (const { fight, key } of [...this.wanted].sort((a, b) => people(a) - people(b))) {
      if (site === null || fight.site === site) {
        for (let n = 1; n <= count; n += 1) {
          this.begin(fight, key, n);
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

  private begin(fight: SiteFight, key: string, n: number): void {
    const open = this.open.get(key) ?? new Map<number, () => void>();
    if (open.has(n) || this.known.get(key)?.has(n) === true) {
      return;
    }
    const asked = combatPool().fight({
      setupSeed: tacticalSeedOf(fight, n, this.variant),
      kind: 'tactical',
    });
    this.open.set(key, open.set(n, asked.stop));
    void asked.fought
      .then(
        ({ result }) => {
          const { outcome, agents } = endOfResult(result);
          const dead = agents.filter(([condition]) => CONDITIONS[condition] === 'dead').length;
          const fought = this.known.get(key) ?? new Map<number, Fought>();
          this.known.set(key, fought.set(n, { won: outcome === 'Won', dead }));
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
    const sites = new Map(
      this.wanted.map(({ fight, key }) => {
        const fought = [...(this.known.get(key)?.values() ?? [])];
        return [
          fight.site,
          {
            fought: fought.length,
            won: fought.filter(({ won }) => won).length,
            dead: fought.reduce((sum, { dead }) => sum + dead, 0),
            open: this.open.get(key)?.size ?? 0,
          },
        ];
      }),
    );
    this.shown = {
      sites,
      open: [...sites.values()].reduce((sum, { open }) => sum + open, 0),
      failure: this.failure,
    };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** One for the whole page, so that what is known is still known when the screen is opened again. */
export const tacticalFights = new TacticalFights();
