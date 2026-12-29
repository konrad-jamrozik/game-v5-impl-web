/**
 * VARIANT: the game with some of its values changed, which a simulator or a command plays in place of the game as it is.
 * It is plain data, so that whatever was played with it holds it, and a file holds it as YAML. What can be changed so far
 * are the Tuning parameters of the Basic Autopilot AI. Nothing here reads a browser.
 */
import {
  BASIC_AI_THRESHOLDS,
  TUNING_PARAMETERS,
  type BasicAiThresholds,
  type TuningParameter,
} from '../../ai/index.ts';

/** Under which name the values of a Variant hold the Tuning parameters. */
const BASIC_AI = 'basic_autopilot_ai';

/** What a Variant changes: each other value by its name, e.g. `combat_margin`, and those left out stay as in the game. */
export interface VariantValues {
  readonly [BASIC_AI]?: Readonly<Record<string, number>>;
}

export interface Variant {
  /** Lowercase words and numbers joined by "-", e.g. "fewer-early-threats". */
  readonly name: string;
  /** What it is to show, in a few words; empty where whoever made it did not say. */
  readonly why: string;
  readonly values: VariantValues;
}

/** One value that a Variant changes, as a list tells of it. */
interface VariantChange {
  readonly name: string;
  readonly value: number;
  /** What it is in the game. */
  readonly was: number;
}

/** The name of a Tuning parameter in a Variant, e.g. `combat_margin`. */
const nameInValues = ({ name }: TuningParameter): string => name.toLowerCase().replaceAll(' ', '_');

/** The value of a Tuning parameter in a Variant, or in the game where there is none, or where it leaves it as it is. */
export const tuningValue = (values: VariantValues, parameter: TuningParameter): number =>
  values[BASIC_AI]?.[nameInValues(parameter)] ?? BASIC_AI_THRESHOLDS[parameter.key];

/** The same values with another one of a Tuning parameter; the one of the game is left out, since it changes nothing. */
export function withTuning(values: VariantValues, parameter: TuningParameter, value: number): VariantValues {
  const { [BASIC_AI]: tuning = {}, ...others } = values;
  const { [nameInValues(parameter)]: _was, ...rest } = tuning;
  const next =
    value === BASIC_AI_THRESHOLDS[parameter.key] ? rest : { ...rest, [nameInValues(parameter)]: value };
  return Object.keys(next).length === 0 ? others : { ...others, [BASIC_AI]: next };
}

/** BASICAI, Tuning parameters: those with which the Basic Autopilot AI plays a Variant, or the game where there is none. */
export const tuningOf = (variant: Variant | undefined): BasicAiThresholds => ({
  ...BASIC_AI_THRESHOLDS,
  ...Object.fromEntries(
    TUNING_PARAMETERS.map((parameter) => [parameter.key, tuningValue(variant?.values ?? {}, parameter)]),
  ),
});

/** What some values change, in the order in which the screens show them. */
export const changesIn = (values: VariantValues): readonly VariantChange[] =>
  TUNING_PARAMETERS.flatMap((parameter) => {
    const was = BASIC_AI_THRESHOLDS[parameter.key];
    const value = tuningValue(values, parameter);
    return value === was ? [] : [{ name: parameter.name, value, was }];
  });

/** What a name keeps of a text, e.g. "fewer-early-threats" of "Fewer early threats!". */
export const variantName = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll(/[^a-z0-9.]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');

/** A name for some values, for one who gives none, e.g. "combat-margin-110". */
export function nameOfValues(values: VariantValues): string {
  const [first, ...others] = changesIn(values);
  return first === undefined
    ? 'as-in-the-game'
    : variantName(`${first.name} ${first.value}${others.length === 0 ? '' : ` and ${others.length} more`}`);
}

const isRecord = (given: unknown): given is Readonly<Record<string, unknown>> =>
  typeof given === 'object' && given !== null && !Array.isArray(given);

function tuningIn(given: unknown): Readonly<Record<string, number>> {
  if (!isRecord(given)) {
    throw new Error(`${BASIC_AI} holds Tuning parameters by their names.`);
  }
  const known = new Map(TUNING_PARAMETERS.map((parameter) => [nameInValues(parameter), parameter]));
  return Object.fromEntries(
    Object.entries(given).map(([name, value]) => {
      const parameter = known.get(name);
      if (parameter === undefined) {
        throw new Error(`The Basic Autopilot AI has no ${name}. It has ${[...known.keys()].join(', ')}.`);
      }
      const { least, step } = parameter;
      if (typeof value !== 'number' || !Number.isInteger(value / step) || value < least) {
        throw new Error(`${name} is a multiple of ${step} from ${least} on, not ${JSON.stringify(value)}.`);
      }
      return [name, value];
    }),
  );
}

/**
 * The Variant that something holds, e.g. a file that somebody wrote by hand; it fails with what is wrong with it, so that
 * nothing is played with a value that was only mistyped.
 */
export function variantIn(given: unknown): Variant {
  if (!isRecord(given) || !isRecord(given['values'])) {
    throw new Error('A Variant holds its name, why it was made, and its values.');
  }
  const { name, why = '', values, ...others } = given;
  if (typeof name !== 'string' || name === '' || variantName(name) !== name) {
    throw new Error('The name of a Variant has lowercase words and numbers joined by "-".');
  }
  if (typeof why !== 'string') {
    throw new Error('Why a Variant was made is a text.');
  }
  const { [BASIC_AI]: tuning = {}, ...unknown } = values;
  const [first] = Object.keys({ ...unknown, ...others });
  if (first !== undefined) {
    throw new Error(`A Variant cannot change ${first}. It can change ${BASIC_AI}.`);
  }
  const held = tuningIn(tuning);
  return { name, why, values: Object.keys(held).length === 0 ? {} : { [BASIC_AI]: held } };
}
