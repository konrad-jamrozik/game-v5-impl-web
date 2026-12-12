/**
 * CSIM2, Setup, Attributes: the Attributes that a row of the setup gives its Combatant: those of its Attribute profile,
 * and in place of them each single one that the Game designer set in its field. The two other Attributes, `health` and
 * `shooting_accuracy`, are the effective max health and the base skill of the row.
 */
import {
  ATTRIBUTE_NAMES,
  DEFAULT_ATTRIBUTES,
  PROFILE_ATTRIBUTES,
  type AttributeProfileGdr,
  type ProfileAttribute,
  type SuppliedAttributes,
} from '../../engine/index.ts';
import type { AgentRow, EnemyRow, SetAttributes } from '../combat-simulator.ts';

/** CSIM2, Setup, Attributes: the fields of the line under a row, one for each Attribute that a profile holds. */
export const ATTRIBUTE_FIELDS: readonly { readonly key: ProfileAttribute; readonly label: string }[] =
  PROFILE_ATTRIBUTES.map((key) => ({ key, label: ATTRIBUTE_NAMES[key] }));

/** CSIM2, Setup, Attributes: the Attribute profiles that the select of an Agent offers: those of no EnemyArchetype. */
export const agentProfiles = (profiles: readonly AttributeProfileGdr[]): readonly AttributeProfileGdr[] =>
  profiles.filter((profile) => profile.enemyArchetype === null);

/**
 * CSIM2, Setup, Attributes: the Attribute profile of a row: that of the EnemyArchetype of an Enemy, and for an Agent
 * the one its select holds, which is the first offered until another is selected. Null where the Game build has none.
 */
export function profileOfRow(
  profiles: readonly AttributeProfileGdr[],
  row: AgentRow | EnemyRow,
): AttributeProfileGdr | null {
  if ('archetype' in row) {
    return profiles.find((profile) => profile.enemyArchetype === row.archetype) ?? null;
  }
  const offered = agentProfiles(profiles);
  return offered.find((profile) => profile.id === row.profile) ?? offered[0] ?? null;
}

/** What the Attribute profile of a row gives an Attribute, as its field shows it. */
const textOfProfile = (
  profiles: readonly AttributeProfileGdr[],
  row: AgentRow | EnemyRow,
  attribute: ProfileAttribute,
): string => String((profileOfRow(profiles, row)?.attributes ?? DEFAULT_ATTRIBUTES)[attribute]);

/** CSIM2, Setup, Attributes: what the field of an Attribute of a row holds. */
export const attributeText = (
  profiles: readonly AttributeProfileGdr[],
  row: AgentRow | EnemyRow,
  attribute: ProfileAttribute,
): string => row.attributes?.[attribute] ?? textOfProfile(profiles, row, attribute);

/** CSIM2, Setup, Attributes: how many Attributes of a row were set to another value than its Attribute profile has. */
export const attributesSet = (row: AgentRow | EnemyRow): number => Object.keys(row.attributes ?? {}).length;

/** CSIM2, Setup, Attributes: whether the field of an Attribute holds another value than the Attribute profile has. */
export const isAttributeSet = (row: AgentRow | EnemyRow, attribute: ProfileAttribute): boolean =>
  row.attributes?.[attribute] !== undefined;

/** A row without the single Attributes set in it. */
export function withoutAttributes<Row extends AgentRow | EnemyRow>(row: Row): Row {
  const { attributes: _set, ...rest } = row;
  return rest as Row;
}

/** CSIM2, Setup, Attributes: the row once its Attribute profile is selected, which takes every Attribute from it. */
export const withProfile = (row: AgentRow, profile: string): AgentRow => ({
  ...withoutAttributes(row),
  profile,
});

/** CSIM2, Setup, Attributes: the row once the field of an Attribute holds a text; that of its profile sets nothing. */
export function withAttribute<Row extends AgentRow | EnemyRow>(
  profiles: readonly AttributeProfileGdr[],
  row: Row,
  attribute: ProfileAttribute,
  text: string,
): Row {
  const { [attribute]: _had, ...others } = row.attributes ?? {};
  const attributes =
    text === textOfProfile(profiles, row, attribute) ? others : { ...others, [attribute]: text };
  return Object.keys(attributes).length === 0 ? withoutAttributes(row) : { ...row, attributes };
}

/**
 * CSIM2, Setup, Place: what a row supplies of its Combatant besides the values of a Combat. A field that holds no
 * number supplies one that the engine rejects by its range.
 */
export function suppliedOf(
  profiles: readonly AttributeProfileGdr[],
  row: AgentRow | EnemyRow,
): { readonly attributes: SuppliedAttributes; readonly terror: number } {
  const numberOf = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));
  return {
    attributes: Object.fromEntries(
      PROFILE_ATTRIBUTES.map((attribute) => [attribute, numberOf(attributeText(profiles, row, attribute))]),
    ) as Record<ProfileAttribute, number>,
    terror: profileOfRow(profiles, row)?.terror ?? 0,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * CSIM2, View options: the single Attributes that the `attributes` of a kept row holds: each that is the text of a
 * field.
 */
export function keptAttributes(value: unknown): { readonly attributes?: SetAttributes } {
  const held = isRecord(value) ? value : {};
  const attributes: SetAttributes = Object.fromEntries(
    PROFILE_ATTRIBUTES.flatMap((attribute): [ProfileAttribute, string][] => {
      const text = held[attribute];
      return typeof text === 'string' ? [[attribute, text]] : [];
    }),
  );
  return Object.keys(attributes).length === 0 ? {} : { attributes };
}
