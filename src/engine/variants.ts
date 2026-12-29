/**
 * VARIANT: the game with some of its values changed, as the rules read it. Each Variant has a catalog of GDRs of its own,
 * which is kept with all that is formed of it, since a fight asks for it at every step. The values that a Variant does
 * not name are those of the Game build, so it stays what it says, whatever else is tried beside it.
 */
import {
  bootstrapGdrCatalog,
  gdrCatalogWith,
  groupNamesOf,
  groupsIn,
  groupsOfFiles,
  isRulesVariant,
  rawGdrFiles,
  type GdrCatalog,
  type RulesVariant,
  type ValueGroups,
} from '../gdr/index.ts';
import { tacticalBuildOf } from './mechanics/missions/mission-fight.ts';
import {
  TACTICAL_AI_GROUPS,
  isTacticalAiGroup,
  tacticalAiNumbersOf,
} from './mechanics/tactical-combat/tactical-ai/numbers.ts';
import { isRejection, reject, type Rejection } from './result.ts';

/** How many catalogs are kept of Variants that nobody holds any more, e.g. each once a value was changed again. */
const KEPT_MOST = 6;

/** The catalogs of the Variants asked for last, by all that each holds, and that of each one that is still held. */
const byText = new Map<string, GdrCatalog>();
const byVariant = new WeakMap<object, GdrCatalog>();

const refused = (message: string): Rejection => reject('variant_refused', message, 'invalid_input');

/** What stands before the problem in a rejection of a Variant. */
const introOf = ({ name }: RulesVariant): string => `The game cannot be played with ${name}: `;

/** The catalog of the game with the values of a Variant, or why the game cannot have them. */
function catalogOf(variant: RulesVariant): GdrCatalog | Rejection {
  try {
    const { values } = variant;
    tacticalAiNumbersOf(values);
    const ofGdrs = Object.entries(values).filter(([name]) => !isTacticalAiGroup(name));
    const catalog = {
      ...(ofGdrs.length === 0 ? bootstrapGdrCatalog() : gdrCatalogWith(Object.fromEntries(ofGdrs))),
      variant,
    };
    // What only a Tactical combat reads, e.g. whether a Combat map is a valid one, is told now and not in its midst.
    tacticalBuildOf(catalog);
    return catalog;
  } catch (error) {
    return refused(introOf(variant) + (error instanceof Error ? error.message : String(error)));
  }
}

/**
 * The catalog by which a call is answered that names a Variant, where `own` is the one of whoever is called: that of the
 * Variant, that of the game for null, and `own` for undefined; or a rejection of a Variant that the game cannot be played
 * with.
 */
export function catalogFor(own: GdrCatalog, variant: unknown): GdrCatalog | Rejection {
  if (variant === undefined || variant === own.variant) {
    return own;
  }
  if (variant === null) {
    return own.variant === undefined ? own : bootstrapGdrCatalog();
  }
  if (!isRulesVariant(variant)) {
    return refused('A Variant has a name and groups of values, and it may have one side always hit.');
  }
  const held = byVariant.get(variant);
  if (held !== undefined) {
    return held;
  }
  const text = JSON.stringify(variant);
  const catalog = byText.get(text) ?? catalogOf(variant);
  if (!isRejection(catalog)) {
    byText.delete(text);
    byText.set(text, catalog);
    for (const [oldest] of [...byText].slice(0, -KEPT_MOST)) {
      byText.delete(oldest);
    }
    byVariant.set(variant, catalog);
  }
  return catalog;
}

/** VARIANT: what is wrong with a Variant with which the game cannot be played; null where it can. */
export function problemOfVariant(variant: RulesVariant): string | null {
  const catalog = catalogFor(bootstrapGdrCatalog(), variant);
  return isRejection(catalog) ? catalog.message.replace(introOf(variant), '') : null;
}

let ofTheGame: ValueGroups | null = null;

/** VARIANT, Groups of values: every group of the game by its name, each with all its values. */
export function groupsOfTheGame(): ValueGroups {
  ofTheGame ??= { ...groupsOfFiles(rawGdrFiles()), ...TACTICAL_AI_GROUPS };
  return ofTheGame;
}

/**
 * VARIANT, Groups of values: the groups that something holds, e.g. a file that somebody wrote by hand, each by the name that
 * `groupsOfTheGame` gives it. It fails with what is wrong with its form; whether the game has such values is told by
 * `problemOfVariant`.
 */
export function groupsNamed(given: unknown): ValueGroups {
  const groups = groupsIn(given);
  const names = groupNamesOf(rawGdrFiles());
  const named = Object.entries(groups).map(([name, values]) => [names.get(name) ?? name, values] as const);
  const twice = named.find(([name], at) => named.findIndex(([other]) => other === name) !== at);
  if (twice !== undefined) {
    throw new Error(`The group ${twice[0]} is given twice.`);
  }
  return Object.fromEntries(named);
}
