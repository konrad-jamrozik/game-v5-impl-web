import { buildGdrCatalog, type ReadGdrs } from './catalog.ts';
import { RAW_GDR_TEXTS } from './generated/raw-gdrs.ts';
import type { GdrCatalog, ValueGroups } from './types.ts';
import { filesWithGroups } from './values.ts';

export {
  buildGdrCatalog,
  LEVEL_MAX,
  MAP_GENERATOR_DOORWAY,
  MAP_GENERATOR_WALL,
  tacticalCombatParametersOfValue,
  tacticalAiParametersOfValue,
  tacticalDetectionParametersOfValue,
  tacticalStrainParametersOfValue,
  weaponHandlingsOfValues,
  type RawGdrFile,
} from './catalog.ts';
export { type TutorialAnchor } from './tutorial-bubbles.ts';
export { groupNamesOf, groupsIn, groupsOfFiles, isRulesVariant } from './values.ts';
export { LISTED_UNDER_SECTIONS, MECHANICS_SECTIONS } from './compendium-articles.ts';
export {
  ATTRIBUTES,
  BIOME_SITES,
  BLAST_LOOKS,
  DELIVERIES,
  PARCEL_KINDS,
  RATING_FORMS,
  TILE_OBJECT_SITES,
  ROOF_SHAPES,
  SHOT_TYPES,
  SHOT_TYPE_KEYS,
} from './types.ts';
export type * from './types.ts';

/**
 * The GDRs of each file under `content/`, as the files author them. Each call reads them anew from their text and
 * nothing keeps them: once the catalog is built they are needed no more, and they would take more memory than the
 * rest of the engine, once for the page and once for each of its Web Workers.
 */
export function rawGdrFiles(): { path: string; gdrs: Record<string, unknown>[] }[] {
  return RAW_GDR_TEXTS.map(({ path, json }) => ({
    path,
    gdrs: JSON.parse(json) as Record<string, unknown>[],
  }));
}

let bootstrap: GdrCatalog | null = null;
/** The GDRs that it was built of, each as it was read and checked. */
const ofBootstrap: ReadGdrs = new Map();

/** The catalog of the GDRs this Game build supplies. Reports a data defect when they are invalid. */
export function bootstrapGdrCatalog(): GdrCatalog {
  bootstrap ??= buildGdrCatalog(rawGdrFiles(), ofBootstrap);
  return bootstrap;
}

const haveSameItems = (a: unknown, b: unknown): boolean =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  (a as unknown[]).every((item, at) => item === (b as unknown[])[at]);

/** What the schemas of the GDRs say of a value, and how whoever entered the value is told it. */
const PLAIN_WORDS: readonly (readonly [RegExp, string])[] = [
  // Where only a whole number is taken, one with a decimal point comes as the object that holds its text.
  [/Invalid input: expected number, received object/g, 'must be a whole number'],
  [/Invalid input: expected (\w+), received \w+/g, 'must be a $1'],
  [/Too small: expected number to be >=(\S+)/g, 'must be at least $1'],
  [/Too small: expected number to be >(\S+)/g, 'must be more than $1'],
  [/Too big: expected number to be <=(\S+)/g, 'must be at most $1'],
  [/Too big: expected number to be <(\S+)/g, 'must be less than $1'],
  [/At most two digits/g, 'must have at most two digits'],
  [/Unrecognized key: /g, 'has no '],
  [/Invalid input/g, 'cannot have this value'],
];

/**
 * What `buildGdrCatalog` told of changed GDRs, for whoever changed them: each problem names the group instead of where it
 * lies, and where a value of a group cannot be read, nothing is told of what follows from that.
 */
function problemsByGroups(message: string, changed: ReadonlyMap<string, string>): string {
  const problems = message.replace(/^The GDRs [^:]*: /, '').split('; ');
  const own = problems.flatMap((problem) => {
    const [where = ''] = problem.split(' ');
    const group = changed.get(where);
    return group === undefined ? [] : [problem.replace(/^\S+ \(\w+\): +/, `${group}: `)];
  });
  return PLAIN_WORDS.reduce(
    (told, [said, plainly]) => told.replace(said, plainly),
    (own.length > 0 ? own : problems).join('; '),
  );
}

/**
 * VARIANT: the catalog of this Game build with the values of some groups in place of its own. Every GDR that they leave as
 * it is is the very one of the game, and so is every list of only such GDRs, so that what was formed of them is found
 * again. It fails with what is wrong with the values, which it names by their groups, for whoever wrote them.
 */
export function gdrCatalogWith(groups: ValueGroups): GdrCatalog {
  const game = bootstrapGdrCatalog();
  const { files, changed } = filesWithGroups(rawGdrFiles(), groups);
  let catalog: GdrCatalog;
  try {
    catalog = buildGdrCatalog(files, new Map([...ofBootstrap].filter(([where]) => !changed.has(where))));
  } catch (error) {
    throw new Error(problemsByGroups(error instanceof Error ? error.message : String(error), changed), {
      cause: error,
    });
  }
  const lists = Object.entries(game).filter(([name, list]) =>
    haveSameItems(list, catalog[name as keyof GdrCatalog]),
  );
  return { ...catalog, ...Object.fromEntries(lists) };
}
