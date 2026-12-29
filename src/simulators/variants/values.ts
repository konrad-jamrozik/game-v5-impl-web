/**
 * VARIANT, Groups of values: every value that a Variant can change, each at its place: the name of its group, and the
 * names that lead to it there. The screens and the commands read what a Variant changes, and change it, by these places
 * alone, whatever the values are about. Nothing here reads a browser.
 */
import { BASIC_AI_THRESHOLDS, TUNING_PARAMETERS, type TuningParameter } from '../../ai/index.ts';
import {
  deepEqual,
  groupsOfTheGame,
  type GroupValue,
  type GroupValues,
  type ValueGroups,
} from '../../engine/index.ts';

/** The group with the Tuning parameters of the Basic Autopilot AI, the only one that the rules do not read. */
export const BASIC_AI = 'basic_autopilot_ai';

/** Where a value is found: in which group, and by which names in it, e.g. `['spread_cone_aimed']`. */
export interface ValuePlace {
  readonly group: string;
  readonly path: readonly string[];
}

/** One value that a Variant changes, with what it is in the game; undefined for one that the game does not have. */
interface ValueChange extends ValuePlace {
  readonly value: GroupValue;
  readonly was: GroupValue | undefined;
}

/** The name of a Tuning parameter in its group, e.g. `combat_margin`. */
const nameInGroup = ({ name }: TuningParameter): string => name.toLowerCase().replaceAll(' ', '_');

/** The Tuning parameters by their names in their group. */
export const TUNING_BY_NAME: ReadonlyMap<string, TuningParameter> = new Map(
  TUNING_PARAMETERS.map((parameter) => [nameInGroup(parameter), parameter]),
);

/** Where a Variant holds a Tuning parameter. */
export const placeOfTuning = (parameter: TuningParameter): ValuePlace => ({
  group: BASIC_AI,
  path: [nameInGroup(parameter)],
});

let all: ValueGroups | null = null;

/** Every group that a Variant can change, each with all its values as they are in the game. */
export function groupsInGame(): ValueGroups {
  all ??= {
    ...groupsOfTheGame(),
    [BASIC_AI]: Object.fromEntries(
      [...TUNING_BY_NAME].map(([name, { key }]) => [name, BASIC_AI_THRESHOLDS[key]]),
    ),
  };
  return all;
}

/** The group of one thing of a kind, e.g. `enemy_archetypes.soldier`; that of the kind where the game has only one. */
export function groupOf(kind: string, id: string): string {
  const own = `${kind}.${id}`;
  return Object.hasOwn(groupsInGame(), own) ? own : kind;
}

/** Whether a value holds others by their names. */
const holdsValues = (value: GroupValue | undefined): value is GroupValues =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What some groups hold at a place; undefined where they hold nothing there. */
export const valueAt = (groups: ValueGroups, { group, path }: ValuePlace): GroupValue | undefined =>
  path.reduce<GroupValue | undefined>(
    (held, name) => (holdsValues(held) && Object.hasOwn(held, name) ? held[name] : undefined),
    Object.hasOwn(groups, group) ? groups[group] : undefined,
  );

/** The value at a place with which a Variant is played: its own, or that of the game where it changes none. */
export function valueIn(values: ValueGroups, place: ValuePlace): GroupValue | undefined {
  const own = valueAt(values, place);
  return own === undefined ? valueAt(groupsInGame(), place) : own;
}

/** Whether a value is the one that the game has, where null stands for none. */
const isAsInGame = (value: GroupValue, was: GroupValue | undefined): boolean =>
  deepEqual(value, was) || (value === null && was === undefined);

/** The same values with another one at a place, or with none there; whatever holds nothing any more is left out. */
function placed(
  held: GroupValues,
  [name, ...rest]: readonly string[],
  value: GroupValue | undefined,
): GroupValues {
  if (name === undefined) {
    return held;
  }
  const { [name]: own, ...others } = held;
  if (rest.length === 0) {
    return value === undefined ? others : { ...others, [name]: value };
  }
  const within = placed(holdsValues(own) ? own : {}, rest, value);
  return Object.keys(within).length === 0 ? others : { ...others, [name]: within };
}

/** The values of a Variant with another one at a place; that of the game is left out, since it changes nothing. */
export function withValue(values: ValueGroups, place: ValuePlace, value: GroupValue): ValueGroups {
  const own = valueAt(groupsInGame(), place);
  const { group, path } = place;
  return placed(values, [group, ...path], isAsInGame(value, own) ? undefined : value) as ValueGroups;
}

/** The values of a Variant with those of the game at a place again, be it one value, or all of a group. */
export const withoutValue = (values: ValueGroups, { group, path }: ValuePlace): ValueGroups =>
  placed(values, [group, ...path], undefined) as ValueGroups;

function changesWithin(place: ValuePlace, value: GroupValue, was: GroupValue | undefined): ValueChange[] {
  return holdsValues(value) && (was === undefined || holdsValues(was))
    ? Object.entries(value).flatMap(([name, each]) =>
        changesWithin(
          { group: place.group, path: [...place.path, name] },
          each,
          was !== undefined && Object.hasOwn(was, name) ? was[name] : undefined,
        ),
      )
    : isAsInGame(value, was)
      ? []
      : [{ ...place, value, was }];
}

/** All that some values change, in the order in which they name it; what is as in the game is no change. */
export const changesIn = (values: ValueGroups): readonly ValueChange[] =>
  Object.entries(values).flatMap(([group, held]) =>
    changesWithin(
      { group, path: [] },
      held,
      Object.hasOwn(groupsInGame(), group) ? groupsInGame()[group] : undefined,
    ),
  );

const spoken = (name: string): string => name.replaceAll('_', ' ');
const capitalized = (text: string): string => text.slice(0, 1).toUpperCase() + text.slice(1);

/** What a group is about, for a reader, e.g. "Basic pistol" for `weapons.basic_pistol`. */
function nameOfGroup(group: string): string {
  const name = valueAt(groupsInGame(), { group, path: ['name'] });
  return typeof name === 'string' ? name : capitalized(spoken(group.slice(group.indexOf('.') + 1)));
}

/** Whether what a group holds is no value of one thing, e.g. of a Weapon, but holds for the whole game. */
const isOfWholeGame = (group: string): boolean => /_(?:parameters|model)$/.test(group);

/** What a value is called for a reader, e.g. "Combat margin", "Rethink time", or "Basic pistol, base weapon damage". */
export function nameOfPlace({ group, path }: ValuePlace): string {
  const value = path.map(spoken).join(' ');
  if (value === '') {
    return nameOfGroup(group);
  }
  return group === BASIC_AI
    ? (TUNING_BY_NAME.get(path[0] ?? '')?.name ?? value)
    : isOfWholeGame(group)
      ? capitalized(value)
      : `${nameOfGroup(group)}, ${value}`;
}

/** The value that somebody types where the game has `was`: none for an empty text, and a list as JSON. */
export function valueOfText(text: string, was: GroupValue | undefined): GroupValue {
  const typed = text.trim();
  if (typed === '') {
    return null;
  }
  const number = Number(typed);
  if (typeof was === 'string' || Number.isFinite(number)) {
    return typeof was === 'string' ? typed : number;
  }
  try {
    return JSON.parse(typed) as GroupValue;
  } catch {
    // The game says what it needs in place of this text.
    return typed;
  }
}

/** A value as a line of text has it: a list or a value that holds others as JSON. */
export const valueText = (value: GroupValue | undefined): string =>
  value === undefined || value === null
    ? 'none'
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);

/**
 * Which part of a list a field shows: its place there, or the name of the one value that a part of the list holds, e.g.
 * `money` in `[{ money: 50 }, { funding: 5 }]`.
 */
export type ListPart = number | string;

/** The parts of the list that a line of text has as JSON; none where it has no list. */
function partsOf(list: string): readonly GroupValue[] {
  try {
    const value: unknown = JSON.parse(list);
    return Array.isArray(value) ? (value as readonly GroupValue[]) : [];
  } catch {
    return [];
  }
}

const placeOfPart = (parts: readonly GroupValue[], part: ListPart): number =>
  typeof part === 'number' ? part : parts.findIndex((each) => holdsValues(each) && Object.hasOwn(each, part));

/** The text of a part of a list that a line of text has as JSON; empty where the list has no such part. */
export function textOfPart(list: string, part: ListPart): string {
  const parts = partsOf(list);
  const own = parts[placeOfPart(parts, part)];
  const value = typeof part === 'string' && holdsValues(own) ? own[part] : own;
  return value === undefined || value === null ? '' : valueText(value);
}

/**
 * The same list with what somebody types for a part of it. An empty text takes a part that has a name out of the list, and
 * one that is not there yet comes last.
 */
export function withPart(list: string, part: ListPart, text: string): string {
  const parts = partsOf(list);
  const own = placeOfPart(parts, part);
  const typed = valueOfText(text, undefined);
  const next = typeof part === 'number' ? typed : { [part]: typed };
  return JSON.stringify(
    own < 0 || own >= parts.length
      ? typed === null
        ? parts
        : [...parts, next]
      : typeof part === 'string' && typed === null
        ? parts.filter((_, at) => at !== own)
        : parts.map((each, at) => (at === own ? next : each)),
  );
}

/**
 * A number some steps up, or down where they are below 0, each step 1 at the last decimal place that it or `was`, the
 * number of the game, has; null for a text that is no number.
 */
export function stepped(text: string, was: string, steps: number): string | null {
  const number = Number(text);
  if (text.trim() === '' || !Number.isFinite(number)) {
    return null;
  }
  const places = Math.max(...[text, was].map((each) => each.split('.')[1]?.length ?? 0));
  return String(Number((number + steps / 10 ** places).toFixed(places)));
}

/** Every value that a group of the game holds, and every list, each at its place. */
export function valuesOf(group: string): readonly ValuePlace[] {
  const within = (path: readonly string[], value: GroupValue): readonly ValuePlace[] =>
    holdsValues(value)
      ? Object.entries(value).flatMap(([name, each]) => within([...path, name], each))
      : [{ group, path }];
  return within([], groupsInGame()[group] ?? {});
}

const holdsNumber = (value: GroupValue | undefined): boolean =>
  typeof value === 'number' ||
  (typeof value === 'object' && value !== null && Object.values(value).some(holdsNumber));

/** The same without the values that are no numbers and hold none. */
export const numbersOf = (group: string): readonly ValuePlace[] =>
  valuesOf(group).filter((place) => holdsNumber(valueAt(groupsInGame(), place)));
