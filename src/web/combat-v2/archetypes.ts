/**
 * CSIM2, Combatant archetypes: what the tab that tries other values for a whole kind of Combatant decides without
 * drawing, on the Combat simulator V2 and on the Tactics simulator: its columns, the values set in place of those of
 * the Game build, the Combatant archetypes a Tactical combat is then started with, and the text that "Copy as GDR text"
 * copies. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  ATTRIBUTE_KEYS,
  ATTRIBUTE_MAX,
  ATTRIBUTE_NAMES,
  TERROR_MAX,
  combatantArchetypesGdrText,
  type Attribute,
  type CombatantArchetypeGdr,
} from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import { gdrCopyText } from '../shooting/values.ts';

/** What each Attribute tells of a Combatant, as every tooltip of it says. */
export const ATTRIBUTE_NOTES: Readonly<Record<Attribute, string>> = {
  health: 'How much harm they take before they fall, and how much it takes to knock them out.',
  strength: 'How much they carry with ease, and how far they throw.',
  speed: 'How fast they go.',
  endurance: 'How long they keep up hard exertion, and how soon they have their breath back.',
  shootingAccuracy: 'How near to where they aim their shots go, and how fast they settle their weapon.',
  throwingAccuracy: 'How near to where they throw something that comes down.',
  meleeSkill: 'How well they strike hand to hand, and how well they ward off such a strike.',
  stealth: 'How long they go unnoticed.',
  composure: 'How little the fire of their opponents holds them down.',
  willpower: 'How little their own wounds and the fall of others shake their will to fight on.',
  reflexes: 'How soon they react to what happens around them.',
  perception: 'How soon they notice an opponent.',
};

/** CSIM2, Combatant archetypes: what a field of the table holds: an Attribute or the `terror`. */
export type ArchetypeValue = Attribute | 'terror';

/** CSIM2, Combatant archetypes: one column: its short form, and what the tooltip of that says. */
export interface ArchetypeColumn {
  readonly value: ArchetypeValue;
  /** The property of the CombatantArchetype that holds it, e.g. `shooting_accuracy`. */
  readonly key: string;
  readonly head: string;
  readonly name: string;
  readonly note: string;
}

const HEADS: Readonly<Record<Attribute, string>> = {
  health: 'Health',
  strength: 'Str.',
  speed: 'Speed',
  endurance: 'End.',
  shootingAccuracy: 'Shoot.',
  throwingAccuracy: 'Throw.',
  meleeSkill: 'Melee',
  stealth: 'Stealth',
  composure: 'Comp.',
  willpower: 'Will.',
  reflexes: 'Refl.',
  perception: 'Perc.',
};

const KEYS = new Map<Attribute, string>(ATTRIBUTE_KEYS);

/** CSIM2, Combatant archetypes: the columns: the twelve Attributes in their order, and then the `terror`. */
export const ARCHETYPE_COLUMNS: readonly ArchetypeColumn[] = [
  ...ATTRIBUTES.map((attribute): ArchetypeColumn => ({
    value: attribute,
    key: KEYS.get(attribute) ?? attribute,
    head: HEADS[attribute],
    name: ATTRIBUTE_NAMES[attribute],
    note: ATTRIBUTE_NOTES[attribute],
  })),
  {
    value: 'terror',
    key: 'terror',
    head: 'Terror',
    name: 'Terror',
    note: 'How much the first sight of them frightens each opponent.',
  },
];

/** The least and the greatest that a CombatantArchetype permits a value to be. */
export const permittedRange = (value: ArchetypeValue): { readonly least: number; readonly most: number } =>
  value === 'terror' ? { least: 0, most: TERROR_MAX } : { least: 1, most: ATTRIBUTE_MAX };

/** What a field takes, e.g. "A whole number from 1 to 1,000". */
export function permittedLine(value: ArchetypeValue): string {
  const { least, most } = permittedRange(value);
  return `A whole number from ${groupDigits(least)} to ${groupDigits(most)}`;
}

const isPermitted = (value: ArchetypeValue, number: number): boolean => {
  const { least, most } = permittedRange(value);
  return Number.isInteger(number) && number >= least && number <= most;
};

/** CSIM2, Combatant archetypes, Edits: the value that the text of a field is; null where none is permitted. */
export function archetypeValueOfText(value: ArchetypeValue, text: string): number | null {
  const number = text.trim() === '' ? Number.NaN : Number(text);
  return isPermitted(value, number) ? number : null;
}

/** What a Combatant archetype has of a value. */
export const archetypeValue = (archetype: CombatantArchetypeGdr, value: ArchetypeValue): number =>
  value === 'terror' ? archetype.terror : archetype.attributes[value];

/** CSIM2, Combatant archetypes, Edits: the values set, by the identifier of their Combatant archetype. */
export type ArchetypeEdits = Readonly<
  Record<string, Readonly<Partial<Record<ArchetypeValue, number>>> | undefined>
>;

export const NO_ARCHETYPE_EDITS: ArchetypeEdits = {};

/** CSIM2, Combatant archetypes, Edits: the value a field holds: the one set, and otherwise that of the Game build. */
export const editedValue = (
  archetype: CombatantArchetypeGdr,
  edits: ArchetypeEdits,
  value: ArchetypeValue,
): number => edits[archetype.id]?.[value] ?? archetypeValue(archetype, value);

/**
 * CSIM2, Combatant archetypes: the Combatant archetypes that a Tactical combat is started with: those of the Game build,
 * with each value set in place of theirs.
 */
export const archetypesWith = (
  archetypes: readonly CombatantArchetypeGdr[],
  edits: ArchetypeEdits,
): readonly CombatantArchetypeGdr[] =>
  archetypes.map((archetype) => {
    const set = edits[archetype.id];
    if (set === undefined) {
      return archetype;
    }
    const { terror = archetype.terror, ...attributes } = set;
    return { ...archetype, terror, attributes: { ...archetype.attributes, ...attributes } };
  });

/** CSIM2, Combatant archetypes, Back to the Game build, Reset: the edits without those of a Combatant archetype. */
export const withoutArchetypeEdits = (edits: ArchetypeEdits, id: string): ArchetypeEdits =>
  Object.fromEntries(Object.entries(edits).filter(([key]) => key !== id));

/**
 * CSIM2, Combatant archetypes, Edits: the edits once a field of a Combatant archetype holds a permitted value; one that
 * is that of the Game build sets nothing.
 */
export function withArchetypeEdit(
  archetype: CombatantArchetypeGdr,
  edits: ArchetypeEdits,
  value: ArchetypeValue,
  number: number,
): ArchetypeEdits {
  const { [value]: _had, ...others } = edits[archetype.id] ?? {};
  const set = number === archetypeValue(archetype, value) ? others : { ...others, [value]: number };
  const rest = withoutArchetypeEdits(edits, archetype.id);
  return Object.keys(set).length === 0 ? rest : { ...rest, [archetype.id]: set };
}

/** CSIM2, Combatant archetypes: how many values are changed, of every Combatant archetype. */
export const archetypeEditCount = (edits: ArchetypeEdits): number =>
  Object.values(edits).reduce((sum, set) => sum + Object.keys(set ?? {}).length, 0);

/** CSIM2, Combatant archetypes, Copy as GDR text: the line beside the button, e.g. "3 values are changed." */
export function archetypeCountLine(count: number): string {
  return count === 0
    ? 'No value is changed.'
    : `${groupDigits(count)} ${count === 1 ? 'value is' : 'values are'} changed.`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** CSIM2, View options: the values set that a kept value holds; one that its field would not take is dropped. */
export function archetypeEditsOf(held: unknown): ArchetypeEdits {
  return Object.fromEntries(
    Object.entries(isRecord(held) ? held : {}).flatMap(([id, set]) => {
      const kept = ARCHETYPE_COLUMNS.flatMap(({ value }): [ArchetypeValue, number][] => {
        const number = isRecord(set) ? set[value] : undefined;
        return typeof number === 'number' && isPermitted(value, number) ? [[value, number]] : [];
      });
      return kept.length === 0 ? [] : [[id, Object.fromEntries(kept)] as const];
    }),
  );
}

/**
 * CSIM2, View options: the values set that still change something: those of a Combatant archetype the Game build has, and
 * of these each that is not that of the Game build, e.g. after a value found right became content.
 */
export const keptArchetypeEdits = (
  archetypes: readonly CombatantArchetypeGdr[],
  edits: ArchetypeEdits,
): ArchetypeEdits =>
  archetypes.reduce<ArchetypeEdits>(
    (kept, archetype) =>
      ARCHETYPE_COLUMNS.reduce(
        (held, { value }) => withArchetypeEdit(archetype, held, value, editedValue(archetype, edits, value)),
        kept,
      ),
    NO_ARCHETYPE_EDITS,
  );

/**
 * CSIM2, Combatant archetypes, Copy as GDR text: the GDR file of the Combatant archetypes with the values set in it,
 * after a line that names the file.
 */
export const archetypesCopyText = (
  archetypes: readonly CombatantArchetypeGdr[],
  edits: ArchetypeEdits,
): string => gdrCopyText([combatantArchetypesGdrText(archetypesWith(archetypes, edits))]);
