/** Random outcomes whose values a test gives, in place of those that the Campaign seed gives. */
import type { Random } from '../../src/engine/random.ts';
import { EngineDefect } from '../../src/kernel/index.ts';

/**
 * Random outcomes fixed by a test: each named outcome takes the next injected value for that name. An outcome with
 * no injected value falls back to the given source, or is a defect when there is none.
 */
export function injectedRandom(
  injected: Readonly<Record<string, readonly (number | boolean | string)[]>>,
  fallback: Random | null = null,
): Random & { readonly used: string[] } {
  const queues = new Map(Object.entries(injected).map(([key, values]) => [key, [...values]]));
  const used: string[] = [];
  const next = (outcome: string): number | boolean | string | undefined => {
    used.push(outcome);
    return queues.get(outcome)?.shift();
  };
  const missing = (outcome: string): never => {
    throw new EngineDefect(`No injected value for the random outcome ${outcome}`);
  };
  return {
    used,
    uniform(outcome, lo, hi) {
      const value = next(outcome);
      if (typeof value === 'number') {
        if (value < lo || value > hi) {
          throw new EngineDefect(`Injected ${outcome} = ${value} is outside ${lo} to ${hi}`);
        }
        return value;
      }
      return fallback ? fallback.uniform(outcome, lo, hi) : missing(outcome);
    },
    chance(outcome, p) {
      const value = next(outcome);
      if (typeof value === 'boolean') {
        return value;
      }
      return fallback ? fallback.chance(outcome, p) : missing(outcome);
    },
    weighted(outcome, entries) {
      const value = next(outcome);
      if (value !== undefined) {
        return String(value);
      }
      return fallback ? fallback.weighted(outcome, entries) : missing(outcome);
    },
  };
}
