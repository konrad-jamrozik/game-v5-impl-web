/**
 * TAITEST, Test run: values that a script tries in place of those of the game while a Tactical AI or a rule is being
 * changed, each written as `strain.duckingThreshold=600`. What stands before the point says where the value belongs:
 *
 * - `ai`, `strain`, `detection`: a GDR property as a Tactical combat holds it, e.g. `strain.duckingThreshold=600` for a
 *   ducking_threshold of 6;
 * - `weigh`: a number of `WEIGHTS` in `tactical-ai/weigh.ts`, by which a Combatant weighs what they do;
 * - `forecast`: a number of `LOOK_AHEAD` in `tactical-ai/forecast.ts`, by which they look ahead in a Simultaneous Tactical combat.
 */
const TRIED_OF = ['ai', 'strain', 'detection', 'weigh', 'forecast'] as const;

export interface TriedValue {
  readonly of: (typeof TRIED_OF)[number];
  readonly property: string;
  readonly value: number;
}

export function triedValueOf(text: string): TriedValue {
  const [, name, property, value] = /^(\w+)\.(\w+)=(-?[\d.]+)$/.exec(text) ?? [];
  const of = TRIED_OF.find((each) => each === name);
  if (of === undefined || property === undefined) {
    throw new Error(
      `${text} is not of the form strain.duckingThreshold=600, with one of ${TRIED_OF.join(', ')}.`,
    );
  }
  return { of, property, value: Number(value) };
}
