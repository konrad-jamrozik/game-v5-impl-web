/**
 * MAPGEN: the random outcomes of the Map generator. Each is a whole number drawn exactly from the counter-based
 * generator of the kernel, keyed by the Map seed, so that the same Map seed makes the same Combat map on every machine.
 */
import { EngineDefect, nextU32, seedRng, type RngState } from '../../../../kernel/index.ts';

/** How many values one 32-bit draw has. */
const SPAN = 0x100000000;

export class MapRandom {
  private readonly state: RngState;

  /** The outcomes of one generation, keyed by a text made of its Map seed and, for a Draft, its number. */
  constructor(key: string) {
    this.state = seedRng(key);
  }

  /** A whole number from 0 up to, and not including, `range`, each with the same Probability. */
  below(range: number): number {
    if (!Number.isInteger(range) || range < 1 || range > SPAN) {
      throw new EngineDefect(`Invalid range for a Map generator outcome: ${range}`);
    }
    // Rejection sampling makes every value equally likely for every range.
    const limit = SPAN - (SPAN % range);
    for (;;) {
      const value = nextU32(this.state);
      if (value < limit) {
        return value % range;
      }
    }
  }

  /** A whole number from `lo` to `hi`, both included, each with the same Probability. */
  int(lo: number, hi: number): number {
    return lo + this.below(hi - lo + 1);
  }

  /** Whether an outcome with the Probability `numerator` over `denominator` takes place. */
  chance(numerator: number, denominator: number): boolean {
    return this.below(denominator) < numerator;
  }

  /** A number from 0 up to, and not including, 1: a value of a smooth random field. */
  fraction(): number {
    return nextU32(this.state) / SPAN;
  }

  /** One item of a list, each with the same Probability; null for an empty list. */
  pick<T>(list: readonly T[]): T | null {
    return list.length === 0 ? null : (list[this.below(list.length)] ?? null);
  }

  /**
   * MAPGEN, Biomes: one item of a list, each with the Probability of its weight over the sum of the weights; null where
   * no item has a weight.
   */
  weighted<T>(list: readonly T[], weight: (item: T) => number): T | null {
    let total = 0;
    for (const item of list) {
      total += weight(item);
    }
    if (total <= 0) {
      return null;
    }
    let roll = this.below(total);
    for (const item of list) {
      roll -= weight(item);
      if (roll < 0) {
        return item;
      }
    }
    return null;
  }

  /** The list in a random order, each order with the same Probability; the list itself is reordered. */
  shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = this.below(i + 1);
      const item = list[i] as T;
      list[i] = list[j] as T;
      list[j] = item;
    }
    return list;
  }
}
