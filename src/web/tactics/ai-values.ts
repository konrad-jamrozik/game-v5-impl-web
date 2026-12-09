/**
 * TSIM, AI values: the values of TacticalAiParameters that stand for each Tactical combat the Tactics simulator starts,
 * those of the Game build with the values the Game designer set in place of theirs, and how a field shows one and reads
 * one. Whether a value is permitted is the engine's to say. Nothing here reads a browser.
 */
import {
  TACTICAL_AI_PARAMETERS,
  tacticalAiParametersProblem,
  type TacticalAiRules,
} from '../../engine/index.ts';
import { AI_VALUE_NOTES } from './ai-notes.ts';

/** TSIM, AI values: one row: the property by its authored name, its value as authored, and its tooltip. */
export interface AiValueRow {
  readonly property: string;
  readonly key: string;
  readonly kind: 'whole' | 'hundredths';
  readonly shown: string;
  readonly edited: boolean;
  readonly note: string;
}

const valueOf = (rules: TacticalAiRules, property: string): number =>
  (rules as unknown as Readonly<Record<string, number>>)[property] ?? 0;

/** A value as a Tactical combat holds it, written as its GDR authors it, e.g. 20 hundredths as "0.2". */
export const authoredText = (value: number, kind: 'whole' | 'hundredths'): string =>
  kind === 'whole' ? String(value) : String(value / 100);

/** The value as a Tactical combat holds it of a text as its GDR authors it; null where the text is none. */
export function heldValueOf(text: string, kind: 'whole' | 'hundredths'): number | null {
  const trimmed = text.trim();
  const number = trimmed === '' ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(number)) {
    return null;
  }
  const held = kind === 'whole' ? number : number * 100;
  const whole = Math.round(held);
  return Math.abs(held - whole) < 1e-6 ? whole : null;
}

/** TSIM, AI values: those of the Game build, with each value set in place of its own; a value of no property is dropped. */
export function aiValuesOf(base: TacticalAiRules, edits: Readonly<Record<string, number>>): TacticalAiRules {
  const values: Record<string, number> = { ...(base as unknown as Readonly<Record<string, number>>) };
  for (const { property } of TACTICAL_AI_PARAMETERS) {
    const edit = edits[property];
    if (edit !== undefined) {
      values[property] = edit;
    }
  }
  return values as unknown as TacticalAiRules;
}

/** The edits that are values of properties, which the Game build permits together; the rest are dropped. */
export function keptAiEdits(
  base: TacticalAiRules,
  edits: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const kept = Object.fromEntries(
    TACTICAL_AI_PARAMETERS.flatMap(({ property }) => {
      const edit = edits[property];
      return edit === undefined || edit === valueOf(base, property) ? [] : [[property, edit] as const];
    }),
  );
  return tacticalAiParametersProblem(aiValuesOf(base, kept)) === null ? kept : {};
}

/** TSIM, AI values, Reset: the edits without that of one property. */
export const withoutAiEdit = (
  edits: Readonly<Record<string, number>>,
  property: string,
): Readonly<Record<string, number>> =>
  Object.fromEntries(Object.entries(edits).filter(([key]) => key !== property));

/** TSIM, AI values: the rows, in the order of the table of TacticalAiParameters. */
export function aiValueRows(base: TacticalAiRules, edits: Readonly<Record<string, number>>): AiValueRow[] {
  const values = aiValuesOf(base, edits);
  return TACTICAL_AI_PARAMETERS.map(({ property, key, kind }) => ({
    property,
    key,
    kind,
    shown: authoredText(valueOf(values, property), kind),
    edited: valueOf(values, property) !== valueOf(base, property),
    note: `${AI_VALUE_NOTES[key] ?? key}${kind === 'hundredths' ? '' : ' (a whole number)'}. Game build: ${authoredText(valueOf(base, property), kind)}.`,
  }));
}

/**
 * TSIM, AI values: the edits with the text of a field in place of the value of its property; the message of why it is
 * refused where the text is no value the property permits.
 */
export function withAiEdit(
  base: TacticalAiRules,
  edits: Readonly<Record<string, number>>,
  property: string,
  text: string,
): { readonly edits: Readonly<Record<string, number>> } | { readonly refused: string } {
  const row = TACTICAL_AI_PARAMETERS.find((item) => item.property === property);
  if (row === undefined) {
    return { refused: `${property} is no property of TacticalAiParameters.` };
  }
  const value = heldValueOf(text, row.kind);
  if (value === null) {
    return {
      refused: `${row.key}: ${row.kind === 'whole' ? 'a whole number' : 'a number with at most two decimal places'}.`,
    };
  }
  const next =
    value === valueOf(base, property) ? withoutAiEdit(edits, property) : { ...edits, [property]: value };
  const problem = tacticalAiParametersProblem(aiValuesOf(base, next));
  return problem === null ? { edits: next } : { refused: problem };
}
