/**
 * VARIANT, Groups of values: the values of the GDRs of a Game build as whoever tries others reads and writes them. The
 * values of one GDR are a group, which has the name of its file and its `id`, e.g. `weapons.basic_pistol`, and each value
 * in it has the name and the form that its file gives it. So a value that was found right is written into the file as it
 * stands in the group.
 */
import { placeOfGdr, type RawGdrFile } from './catalog.ts';
import {
  COMBATANT_SIDES,
  type GroupValue,
  type GroupValues,
  type RulesVariant,
  type ValueGroups,
} from './types.ts';

/** A nested mapping and a decimal number, as `scripts/build-gdr.ts` writes them. */
interface RawMapping {
  readonly $entries: readonly (readonly [string, unknown])[];
}
interface RawDecimal {
  readonly $decimal: string;
}
type RawGdr = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isMapping = (value: unknown): value is RawMapping => isRecord(value) && '$entries' in value;
const isDecimal = (value: unknown): value is RawDecimal => isRecord(value) && '$decimal' in value;
const isNamed = (value: GroupValue): value is GroupValues => isRecord(value);

/** What tells a GDR from others, which nobody changes. */
const NAMES: readonly string[] = ['id', 'type'];

/**
 * The name that the groups of a GDR file begin with, where a directory of one file per GDR counts as one file, and whether
 * the file holds a single GDR.
 */
function named({ path, gdrs }: RawGdrFile): { readonly name: string; readonly alone: boolean } {
  const parts = path.split('/');
  return { name: (parts[1] ?? path).replace(/\.yaml$/, ''), alone: parts.length < 3 && gdrs.length === 1 };
}

/** One GDR among those of a Game build, with the name of its group. */
interface Placed {
  readonly group: string;
  readonly file: number;
  readonly gdr: number;
}

/** Each GDR by every name that its group may be given: a file that holds a single GDR needs no `id`. */
function placesOf(files: readonly RawGdrFile[]): ReadonlyMap<string, Placed> {
  const places = new Map<string, Placed>();
  files.forEach((read, file) => {
    const { name, alone } = named(read);
    read.gdrs.forEach((raw, gdr) => {
      const long = `${name}.${(raw as RawGdr)['id'] as string}`;
      const placed = { group: alone ? name : long, file, gdr };
      places.set(long, placed);
      places.set(placed.group, placed);
    });
  });
  return places;
}

/** The names of the groups of a Game build, by every name that each may be given. */
export const groupNamesOf = (files: readonly RawGdrFile[]): ReadonlyMap<string, string> =>
  new Map([...placesOf(files)].map(([name, { group }]) => [name, group]));

/** A value of a GDR as somebody writes it by hand. */
function valueOf(raw: unknown): GroupValue {
  if (Array.isArray(raw)) {
    return (raw as readonly unknown[]).map(valueOf);
  }
  if (isDecimal(raw)) {
    return Number(raw.$decimal);
  }
  return isMapping(raw)
    ? Object.fromEntries(raw.$entries.map(([name, value]) => [name, valueOf(value)]))
    : (raw as GroupValue);
}

/** The groups of the GDRs of some files, in the order in which these hold them, each with all its values. */
export function groupsOfFiles(files: readonly RawGdrFile[]): ValueGroups {
  const groups: Record<string, GroupValues> = {};
  for (const { group, file, gdr } of new Set(placesOf(files).values())) {
    const raw = files[file]?.gdrs[gdr] as RawGdr;
    groups[group] = Object.fromEntries(
      Object.entries(raw).flatMap(([name, value]) => (NAMES.includes(name) ? [] : [[name, valueOf(value)]])),
    );
  }
  return groups;
}

/** A value as a GDR file holds it; `where` names it for whoever wrote a number that no file can hold. */
function rawOf(value: GroupValue, where: string): unknown {
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value)) {
      return value;
    }
    const text = String(value);
    if (!/^-?\d+\.\d+$/.test(text)) {
      throw new Error(`${where} cannot be ${text}.`);
    }
    return { $decimal: text };
  }
  if (Array.isArray(value)) {
    return (value as readonly GroupValue[]).map((each) => rawOf(each, where));
  }
  return isNamed(value)
    ? { $entries: Object.entries(value).map(([name, each]) => [name, rawOf(each, `${where}.${name}`)]) }
    : value;
}

/**
 * A value of a GDR file with another one in its place. Of one that holds others by their names only the changed ones are
 * given, and `null` takes one out; any other value is given whole.
 */
function changed(raw: unknown, value: GroupValue, where: string): unknown {
  if (!isMapping(raw) || !isNamed(value)) {
    return rawOf(value, where);
  }
  const { $entries } = raw;
  const kept = $entries.flatMap(([name, own]) => {
    const given = Object.hasOwn(value, name) ? value[name] : undefined;
    if (given === undefined) {
      return [[name, own]];
    }
    return given === null ? [] : [[name, changed(own, given, `${where}.${name}`)]];
  });
  const added = Object.entries(value)
    .filter(([name, given]) => given !== null && !$entries.some(([own]) => own === name))
    .map(([name, given]) => [name, rawOf(given, `${where}.${name}`)]);
  return { $entries: [...kept, ...added] };
}

/** A GDR with some of its values changed, where `others` are the GDRs of its file. */
function changedGdr(gdr: RawGdr, values: GroupValues, group: string, others: readonly unknown[]): RawGdr {
  const made = new Map(Object.entries(gdr));
  for (const [name, value] of Object.entries(values)) {
    const where = `${group}.${name}`;
    if (NAMES.includes(name)) {
      throw new Error(`${where} cannot be changed.`);
    }
    // `null` is itself the value of some properties, e.g. of the `next` of the last FactionActivityLevel.
    if (value === null && !others.some((other) => (other as RawGdr)[name] === null)) {
      made.delete(name);
    } else {
      made.set(name, changed(made.get(name), value, where));
    }
  }
  return Object.fromEntries(made);
}

/** Why there is no group of some name, for whoever wrote it. */
function unknownGroup(name: string, places: ReadonlyMap<string, Placed>): Error {
  const file = name.split('.')[0] ?? name;
  const known = [...new Set([...places.values()].map(({ group }) => group))];
  const near = known.filter((group) => group === file || group.startsWith(`${file}.`));
  return new Error(
    near.length === 0
      ? `The game has no group of values ${name}: no GDR file is called ${file}.`
      : `The game has no group of values ${name}. It has ${near.slice(0, 30).join(', ')}${near.length > 30 ? ', …' : ''}.`,
  );
}

/**
 * The GDRs of some files with the values of some groups in place of their own, and where each changed GDR lies, with the
 * name of its group. It fails with what is wrong where there is no such group, or a value that no file can hold;
 * everything else is checked once a catalog is built of them.
 */
export function filesWithGroups(
  files: readonly RawGdrFile[],
  groups: ValueGroups,
): { readonly files: readonly RawGdrFile[]; readonly changed: ReadonlyMap<string, string> } {
  const places = placesOf(files);
  const made = files.map(({ path, gdrs }) => ({ path, gdrs: [...gdrs] }));
  const changed = new Map<string, string>();
  for (const [name, values] of Object.entries(groups)) {
    const placed = places.get(name);
    if (placed === undefined) {
      throw unknownGroup(name, places);
    }
    const { path, gdrs } = made[placed.file] as { readonly path: string; readonly gdrs: unknown[] };
    gdrs[placed.gdr] = changedGdr(gdrs[placed.gdr] as RawGdr, values, name, gdrs);
    changed.set(placeOfGdr(path, placed.gdr), name);
  }
  return { files: made, changed };
}

/** Whether something is a value that a group may hold. */
const isGroupValue = (value: unknown): value is GroupValue =>
  value === null ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  (Array.isArray(value)
    ? (value as readonly unknown[]).every(isGroupValue)
    : isRecord(value) && Object.values(value).every(isGroupValue));

const isGroup = (value: unknown): value is GroupValues => isRecord(value) && isGroupValue(value);

/** The groups of values that something holds, e.g. a file that somebody wrote by hand; it fails with what is wrong. */
export function groupsIn(given: unknown): ValueGroups {
  if (!isRecord(given)) {
    throw new Error(
      'The values of a Variant are groups of values by their names, e.g. weapons.basic_pistol.',
    );
  }
  const wrong = Object.entries(given).find(([, values]) => !isGroup(values));
  if (wrong !== undefined) {
    throw new Error(`${wrong[0]} holds values by their names.`);
  }
  return given as ValueGroups;
}

/** Whether something has the form of what the rules read of a Variant; its names and values are checked as it is used. */
export const isRulesVariant = (value: unknown): value is RulesVariant =>
  isRecord(value) &&
  typeof value['name'] === 'string' &&
  isRecord(value['values']) &&
  Object.values(value['values']).every(isGroup) &&
  (value['alwaysHit'] === undefined || COMBATANT_SIDES.some((side) => side === value['alwaysHit']));
