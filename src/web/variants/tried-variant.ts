/**
 * MENU, The Variant that is tried: which Variant the simulators play, and those that were changed and not kept, which stay
 * in the list for a while, so that nothing is lost once another one is chosen. Nothing here reads a browser.
 */
import { deepEqual } from '../../engine/index.ts';
import {
  changesAnything,
  nameOfChanges,
  variantIn,
  type Changes,
  type Variant,
} from '../../simulators/variants/variant.ts';

/** How many that were changed and not kept stay in the list. */
const UNKEPT_MOST = 5;

export interface Tried {
  /** The one that is played; null for the game as it is. */
  readonly chosen: Variant | null;
  /** Those that were changed and are not kept, the last one first. No two of the list have the same name. */
  readonly unkept: readonly Variant[];
}

export const NOTHING_TRIED: Tried = { chosen: null, unkept: [] };

/** A name that is not taken yet: `base`, or the first of `base-2`, `base-3`, and so on. */
export function freeName(base: string, taken: readonly string[]): string {
  let name = base;
  for (let place = 2; taken.includes(name); place += 1) {
    name = `${base}-${place}`;
  }
  return name;
}

const namesOf = (variants: readonly Variant[]): readonly string[] => variants.map(({ name }) => name);

/** Whether two Variants, or what they change, are played in the same way, whatever they are called. */
const isSame = (a: Changes, b: Changes): boolean =>
  deepEqual(a.values, b.values) && deepEqual(a.cheats ?? {}, b.cheats ?? {});

/** Whether a Variant has no name of its own, but one that was formed of what it changes. */
const isNamedByChanges = (variant: Variant): boolean => {
  const formed = nameOfChanges(variant);
  return variant.name === formed || variant.name.replace(/-\d+$/, '') === formed;
};

/**
 * Tries a Variant that somebody chooses or brings, e.g. that of a run: the one of the list that is played in the same way,
 * or else that one, which then is one that is not kept; or, with null, the game as it is.
 */
export function trying(tried: Tried, variant: Variant | null, kept: readonly Variant[]): Tried {
  const { unkept } = tried;
  if (variant === null) {
    return { chosen: null, unkept };
  }
  const known = [...kept, ...unkept].filter((each) => isSame(each, variant));
  const chosen = known.find(({ name }) => name === variant.name) ?? known[0];
  if (chosen !== undefined) {
    return { chosen, unkept };
  }
  const named = { ...variant, name: freeName(variant.name, [...namesOf(kept), ...namesOf(unkept)]) };
  return { chosen: named, unkept: [named, ...unkept].slice(0, UNKEPT_MOST) };
}

/**
 * Tries other changes in place of those of the Variant that is tried. One that is not kept is changed itself; one that is
 * kept stays as it is, and the changed one is another beside it.
 */
export function changedTo(tried: Tried, changes: Changes, kept: readonly Variant[]): Tried {
  const { chosen } = tried;
  const own = tried.unkept.find(({ name }) => name === chosen?.name);
  const rest = { chosen: null, unkept: tried.unkept.filter((each) => each !== own) };
  if (!changesAnything(changes)) {
    return rest;
  }
  const name =
    chosen === null || (own !== undefined && isNamedByChanges(own))
      ? nameOfChanges(changes)
      : own === undefined
        ? `${chosen.name}-changed`
        : own.name;
  return trying(rest, { name, why: chosen?.why ?? '', ...changes }, kept);
}

/** Whether the one that is tried is kept; the game as it is needs no keeping. */
export const isKept = ({ chosen, unkept }: Tried): boolean =>
  chosen !== null && !namesOf(unkept).includes(chosen.name);

/** The Variant that was tried as `was` is kept now, and is tried by the name that it was kept under. */
export const keptAs = (tried: Tried, was: Variant, kept: Variant): Tried => ({
  chosen: tried.chosen?.name === was.name ? kept : tried.chosen,
  unkept: tried.unkept.filter(({ name }) => name !== was.name),
});

/**
 * What is tried, beside those that are kept now: whatever is kept under the name of the one chosen counts, e.g. once
 * somebody has changed its file, and one that is kept no longer is one that is not.
 */
export function settled({ chosen, unkept }: Tried, kept: readonly Variant[]): Tried {
  const byName = new Map(kept.map((variant) => [variant.name, variant]));
  const taken = [...byName.keys(), ...namesOf(unkept)];
  const others = unkept
    .filter((each) => {
      const own = byName.get(each.name);
      return own === undefined || !isSame(own, each);
    })
    .map((each) => ({
      was: each.name,
      now: byName.has(each.name) ? { ...each, name: freeName(each.name, taken) } : each,
    }));
  const unkeptNow = others.map(({ now }) => now);
  if (chosen === null) {
    return { chosen, unkept: unkeptNow };
  }
  const own = others.find(({ was }) => was === chosen.name)?.now ?? byName.get(chosen.name);
  return own === undefined
    ? { chosen, unkept: [chosen, ...unkeptNow].slice(0, UNKEPT_MOST) }
    : { chosen: own, unkept: unkeptNow };
}

/** What the setting holds; a Variant that this Game build cannot read any more is let go of. */
export function triedOf(stored: unknown): Tried {
  let held: { chosen?: unknown; unkept?: unknown } = {};
  try {
    held = JSON.parse(typeof stored === 'string' && stored !== '' ? stored : '{}') as typeof held;
  } catch {
    // Then nothing is tried.
  }
  const read = (given: unknown): readonly Variant[] => {
    try {
      return [variantIn(given)];
    } catch {
      return [];
    }
  };
  return {
    chosen: read(held.chosen)[0] ?? null,
    unkept: (Array.isArray(held.unkept) ? (held.unkept as readonly unknown[]) : []).flatMap(read),
  };
}

/** The text of the setting that holds it; empty for the game as it is, with nothing else in the list. */
export const textOfTried = ({ chosen, unkept }: Tried): string =>
  chosen === null && unkept.length === 0 ? '' : JSON.stringify({ chosen, unkept });
