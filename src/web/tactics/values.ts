/**
 * TSIM, Values: the Tactics values, i.e. the TacticalAiParameters, the TacticalDetectionParameters, and the
 * TacticalStrainParameters that stand for each Tactical combat the Tactics simulator starts: those of the Game build
 * with the values the Game designer set in place of theirs, how a field shows one and reads one, and the text that
 * "Copy as GDR text" copies. Whether a value is permitted is the engine's to say. Nothing here reads a browser.
 */
import {
  TACTICAL_PARAMETERS,
  type TacticalAiRules,
  type TacticalDetectionRules,
  type TacticalParametersKind,
  type TacticalStrainRules,
} from '../../engine/index.ts';
import { gdrCopyText } from '../shooting/values.ts';
import { VALUE_NOTES } from './value-notes.ts';

/** TSIM, Values: the select of the GDR whose properties the rows hold. */
export const VALUES_CHOICES: readonly { readonly kind: TacticalParametersKind; readonly label: string }[] = [
  { kind: 'ai', label: 'Tactical AI' },
  { kind: 'detection', label: 'Detection' },
  { kind: 'strain', label: 'Strain' },
];

/** TSIM, Values: the three GDRs, each as a Tactical combat holds it. */
export interface TacticsValues {
  readonly ai: TacticalAiRules;
  readonly detection: TacticalDetectionRules;
  readonly strain: TacticalStrainRules;
}

/**
 * TSIM, Values: the values that differ from those of the Game build, of each GDR by the name of the property as a
 * Tactical combat holds it, each as a Tactical combat holds it.
 */
export type ValueEdits = Readonly<Record<TacticalParametersKind, Readonly<Record<string, number>>>>;

export const NO_VALUE_EDITS: ValueEdits = { ai: {}, detection: {}, strain: {} };

/** TSIM, Values: one row: the property by its authored name, its value as authored, and its tooltip. */
export interface ValueRow {
  readonly property: string;
  readonly key: string;
  readonly kind: 'whole' | 'hundredths';
  readonly shown: string;
  readonly edited: boolean;
  readonly note: string;
}

const valueOf = (rules: object, property: string): number =>
  (rules as Readonly<Record<string, number>>)[property] ?? 0;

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

/** The values of one GDR, with each value set in place of its own; a value of no property is dropped. */
function withEdits<Rules extends object>(
  kind: TacticalParametersKind,
  base: Rules,
  edits: Readonly<Record<string, number>>,
): Rules {
  const values: Record<string, number> = { ...(base as Readonly<Record<string, number>>) };
  for (const { property } of TACTICAL_PARAMETERS[kind].properties) {
    const edit = edits[property];
    if (edit !== undefined) {
      values[property] = edit;
    }
  }
  return values as Rules;
}

/** TSIM, Values: the Tactics values: those of the Game build, with each value set in place of its own. */
export const tacticsValuesOf = (base: TacticsValues, edits: ValueEdits): TacticsValues => ({
  ai: withEdits('ai', base.ai, edits.ai),
  detection: withEdits('detection', base.detection, edits.detection),
  strain: withEdits('strain', base.strain, edits.strain),
});

/**
 * The edits that are values of properties, where the Game build permits those of a GDR together; the rest are dropped.
 */
export function keptValueEdits(base: TacticsValues, edits: ValueEdits): ValueEdits {
  const keptOf = (kind: TacticalParametersKind): Readonly<Record<string, number>> => {
    const kept = Object.fromEntries(
      TACTICAL_PARAMETERS[kind].properties.flatMap(({ property }) => {
        const edit = edits[kind][property];
        return edit === undefined || edit === valueOf(base[kind], property)
          ? []
          : [[property, edit] as const];
      }),
    );
    return TACTICAL_PARAMETERS[kind].problem(withEdits(kind, base[kind], kept)) === null ? kept : {};
  };
  return { ai: keptOf('ai'), detection: keptOf('detection'), strain: keptOf('strain') };
}

/** TSIM, Values, Reset: the edits without that of one property. */
export const withoutValueEdit = (
  edits: ValueEdits,
  kind: TacticalParametersKind,
  property: string,
): ValueEdits => ({
  ...edits,
  [kind]: Object.fromEntries(Object.entries(edits[kind]).filter(([key]) => key !== property)),
});

/** How many values of one GDR differ from those of the Game build. */
export const editCount = (edits: ValueEdits, kind: TacticalParametersKind): number =>
  Object.keys(edits[kind]).length;

/** TSIM, Values: the rows of one GDR, in the order of its table. */
export function valueRows(base: TacticsValues, edits: ValueEdits, kind: TacticalParametersKind): ValueRow[] {
  const values = tacticsValuesOf(base, edits)[kind];
  return TACTICAL_PARAMETERS[kind].properties.map(({ property, key, kind: unit }) => ({
    property,
    key,
    kind: unit,
    shown: authoredText(valueOf(values, property), unit),
    edited: valueOf(values, property) !== valueOf(base[kind], property),
    note: `${VALUE_NOTES[kind][key] ?? key}${unit === 'hundredths' ? '' : ' (a whole number)'}. Game build: ${authoredText(valueOf(base[kind], property), unit)}.`,
  }));
}

/**
 * TSIM, Values: the edits with the text of a field in place of the value of its property; the message of why it is
 * refused where the text is no value the property permits.
 */
export function withValueEdit(
  base: TacticsValues,
  edits: ValueEdits,
  kind: TacticalParametersKind,
  property: string,
  text: string,
): { readonly edits: ValueEdits } | { readonly refused: string } {
  const parameters = TACTICAL_PARAMETERS[kind];
  const row = parameters.properties.find((item) => item.property === property);
  if (row === undefined) {
    return { refused: `${property} is no property of ${parameters.type}.` };
  }
  const value = heldValueOf(text, row.kind);
  if (value === null) {
    return {
      refused: `${row.key}: ${row.kind === 'whole' ? 'a whole number' : 'a number with at most two decimal places'}.`,
    };
  }
  const without = withoutValueEdit(edits, kind, property);
  const next =
    value === valueOf(base[kind], property)
      ? without
      : { ...without, [kind]: { ...without[kind], [property]: value } };
  const problem = parameters.problem(tacticsValuesOf(base, next)[kind]);
  return problem === null ? { edits: next } : { refused: problem };
}

/** TSIM, Values, Copy as GDR text: the three GDR files with the Tactics values, each after a line naming its file. */
export const tacticsValuesGdrText = (values: TacticsValues): string =>
  gdrCopyText(VALUES_CHOICES.map(({ kind }) => TACTICAL_PARAMETERS[kind].gdrText(values[kind])));
