/**
 * VARIANT: the game with some of its values changed, or with a Cheat, which a simulator or a command plays in place of the
 * game as it is. It is plain data, so that whatever was played with it holds the whole of it, and a file holds the same as
 * YAML; see `variant-text.ts`. Nothing here reads a browser.
 */
import { BASIC_AI_THRESHOLDS, TUNING_PARAMETERS, type BasicAiThresholds } from '../../ai/index.ts';
import {
  deepEqual,
  groupsNamed,
  problemOfVariant,
  type CombatantSide,
  type RulesVariant,
  type ValueGroups,
} from '../../engine/index.ts';
import {
  BASIC_AI,
  TUNING_BY_NAME,
  changesIn,
  nameOfPlace,
  placeOfTuning,
  valueAt,
  valueText,
} from './values.ts';

/**
 * How Agents fare in a Mission: how many of them are dead, Incapacitated, or hurt but able to fight, how much of their
 * Health the last two lost, and which part of the rounds and of the Explosives was used, all in percent, and the
 * exhaustion that everybody gained, in points.
 */
export interface Toll {
  readonly dead: number;
  readonly incapacitated: number;
  readonly hurt: number;
  readonly health_lost_incapacitated: number;
  readonly health_lost_hurt: number;
  readonly exhaustion: number;
  readonly rounds_used: number;
  readonly explosives_used: number;
}

/** What Missions take of the Agents by their Combat outcomes, and how many of the Lost ones end Wiped, in percent. */
export interface MissionLosses {
  readonly wiped_of_lost: number;
  readonly won: Toll;
  readonly retreated: Toll;
  readonly wiped: Toll;
}

/** VARIANT, Cheats, Assumed odds. */
export interface MissionsByDice {
  /** How many of the Missions are Won, in percent. */
  readonly won: number;
  /** How much of the Health of its Enemies a Lost Mission leaves, in percent; all of it where this does not say. */
  readonly enemies_left?: number;
  /** Absent where nothing happens to the Agents, Won or Lost. */
  readonly losses?: MissionLosses;
}

/** VARIANT, Cheats: with the names and the values that a Variant file has. */
export interface Cheats {
  readonly always_hit?: CombatantSide;
  readonly missions_by_dice?: MissionsByDice;
}

/** All in which a Variant is otherwise than the game. */
export interface Changes {
  readonly values: ValueGroups;
  readonly cheats?: Cheats;
}

export interface Variant extends Changes {
  /** Lowercase words and numbers joined by "-", e.g. "fewer-early-threats". */
  readonly name: string;
  /** What it is to show, in a few words; empty where whoever made it did not say. */
  readonly why: string;
}

/** The Assumed odds that decide the Missions of a Variant; undefined where it has none. */
export const diceOf = (variant: Changes | undefined): MissionsByDice | undefined =>
  variant?.cheats?.missions_by_dice;

/** Whether something is played otherwise than the game. */
export const changesAnything = ({ values, cheats }: Changes): boolean =>
  cheats !== undefined || changesIn(values).length > 0;

/** What the rules read of a Variant; undefined where they find nothing in it that is otherwise than in the game. */
export function rulesVariantOf(variant: Variant | undefined): RulesVariant | undefined {
  if (variant === undefined) {
    return undefined;
  }
  const { [BASIC_AI]: _tuning, ...values } = variant.values;
  const alwaysHit = variant.cheats?.always_hit;
  return Object.keys(values).length === 0 && alwaysHit === undefined
    ? undefined
    : { name: variant.name, values, ...(alwaysHit === undefined ? {} : { alwaysHit }) };
}

/** Whether the rules play two Variants in the same way, whatever they are called; null is the game as it is. */
export const isPlayedAlike = (a: RulesVariant | null, b: RulesVariant | null): boolean =>
  a === b || (a !== null && b !== null && deepEqual({ ...a, name: '' }, { ...b, name: '' }));

/** BASICAI, Tuning parameters: those with which the Basic Autopilot AI plays a Variant, or the game where there is none. */
export const tuningOf = (variant: Changes | undefined): BasicAiThresholds => ({
  ...BASIC_AI_THRESHOLDS,
  ...Object.fromEntries(
    TUNING_PARAMETERS.flatMap((parameter) => {
      const value = valueAt(variant?.values ?? {}, placeOfTuning(parameter));
      return typeof value === 'number' ? [[parameter.key, value]] : [];
    }),
  ),
});

/** What a name keeps of a text, e.g. "fewer-early-threats" of "Fewer early threats!". */
export const variantName = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll(/[^a-z0-9.]+/g, '-')
    .replaceAll(/^[-.]+|[-.]+$/g, '');

/** What the Cheats of a Variant do, for a reader. */
const cheatLines = ({ always_hit: side, missions_by_dice: dice }: Cheats = {}): readonly string[] => [
  ...(side === undefined ? [] : [`Every shot of the ${side === 'agents' ? 'Agents' : 'Enemies'} hits`]),
  ...(dice === undefined
    ? []
    : [
        `Assumed odds of ${dice.won}% decide every Mission, and ${dice.losses === undefined ? 'nothing happens to the Agents' : 'the Agents fare as the Variant says'}`,
      ]),
];

/** All that is otherwise than in the game, one line each, for a reader. */
const changeLines = ({ values, cheats }: Changes): readonly string[] => [
  ...cheatLines(cheats),
  ...changesIn(values).map(
    (change) => `${nameOfPlace(change)}: ${valueText(change.value)} in place of ${valueText(change.was)}`,
  ),
];

/** A Variant for a reader, beside its name: why it was made, and all that is otherwise in it. */
export function variantLines(variant: Variant): readonly string[] {
  const changes = changeLines(variant);
  return [
    ...(variant.why === '' ? [] : [variant.why]),
    ...(changes.length === 0 ? ['Everything is as in the game'] : changes),
  ];
}

/** A name for some changes, for one who gives none, e.g. "combat-margin-110". */
export function nameOfChanges({
  values,
  cheats: { always_hit: side, missions_by_dice: dice } = {},
}: Changes): string {
  const [first, ...others] = [
    ...(side === undefined ? [] : [`${side} always hit`]),
    ...(dice === undefined ? [] : [`assumed odds ${dice.won}`]),
    ...changesIn(values).map((change) => {
      const { value } = change;
      return `${nameOfPlace(change)} ${typeof value === 'object' ? 'changed' : String(value)}`;
    }),
  ];
  return first === undefined
    ? 'as-in-the-game'
    : variantName(`${first}${others.length === 0 ? '' : ` and ${others.length} more`}`);
}

/* Reading one that somebody wrote */

const isRecord = (given: unknown): given is Readonly<Record<string, unknown>> =>
  typeof given === 'object' && given !== null && !Array.isArray(given);

/** Something that holds values by their names, of which only some are known. */
function recordOf(given: unknown, what: string, known: readonly string[]): Readonly<Record<string, unknown>> {
  if (!isRecord(given)) {
    throw new Error(`${what} holds ${known.join(', ')}.`);
  }
  const unknown = Object.keys(given).find((name) => !known.includes(name));
  if (unknown !== undefined) {
    throw new Error(`${what} has no ${unknown}. It has ${known.join(', ')}.`);
  }
  return given;
}

function numberOf(held: Readonly<Record<string, unknown>>, name: string, what: string, most: number): number {
  const value = held[name];
  if (typeof value !== 'number' || !(value >= 0 && value <= most)) {
    throw new Error(
      `${what} needs ${name}, a number from 0 to ${most}${value === undefined ? '' : `, not ${JSON.stringify(value)}`}.`,
    );
  }
  return value;
}

/** No Mission exhausts anybody by more points than this. */
const MOST_EXHAUSTION = 1000;

function tollIn(given: unknown, what: string): Toll {
  const held = recordOf(given, what, [
    'dead',
    'incapacitated',
    'hurt',
    'health_lost_incapacitated',
    'health_lost_hurt',
    'exhaustion',
    'rounds_used',
    'explosives_used',
  ]);
  const percent = (name: keyof Toll): number => numberOf(held, name, what, 100);
  const toll: Toll = {
    dead: percent('dead'),
    incapacitated: percent('incapacitated'),
    hurt: percent('hurt'),
    health_lost_incapacitated: percent('health_lost_incapacitated'),
    health_lost_hurt: percent('health_lost_hurt'),
    exhaustion: numberOf(held, 'exhaustion', what, MOST_EXHAUSTION),
    rounds_used: percent('rounds_used'),
    explosives_used: percent('explosives_used'),
  };
  if (toll.dead + toll.incapacitated + toll.hurt > 100) {
    throw new Error(`${what} has more dead, incapacitated, and hurt than there are Agents.`);
  }
  return toll;
}

function diceIn(given: unknown): MissionsByDice {
  const held = recordOf(given, 'missions_by_dice', ['won', 'enemies_left', 'losses']);
  const { enemies_left: left, losses } = held;
  const dice = {
    won: numberOf(held, 'won', 'missions_by_dice', 100),
    ...(left === undefined ? {} : { enemies_left: numberOf(held, 'enemies_left', 'missions_by_dice', 100) }),
  };
  if (losses === undefined) {
    return dice;
  }
  const by = recordOf(losses, 'losses', ['wiped_of_lost', 'won', 'retreated', 'wiped']);
  return {
    ...dice,
    losses: {
      wiped_of_lost: numberOf(by, 'wiped_of_lost', 'losses', 100),
      won: tollIn(by['won'], 'losses.won'),
      retreated: tollIn(by['retreated'], 'losses.retreated'),
      wiped: tollIn(by['wiped'], 'losses.wiped'),
    },
  };
}

function cheatsIn(given: unknown): Cheats {
  const { always_hit: side, missions_by_dice: dice } = recordOf(given, 'cheats', [
    'always_hit',
    'missions_by_dice',
  ]);
  if (side !== undefined && side !== 'agents' && side !== 'enemies') {
    throw new Error(`always_hit is agents or enemies, not ${JSON.stringify(side)}.`);
  }
  return {
    ...(side === undefined ? {} : { always_hit: side }),
    ...(dice === undefined ? {} : { missions_by_dice: diceIn(dice) }),
  };
}

function checkTuning(values: ValueGroups): void {
  for (const [name, value] of Object.entries(values[BASIC_AI] ?? {})) {
    const parameter = TUNING_BY_NAME.get(name);
    if (parameter === undefined) {
      throw new Error(
        `The Basic Autopilot AI has no ${name}. It has ${[...TUNING_BY_NAME.keys()].join(', ')}.`,
      );
    }
    const { least, step } = parameter;
    if (typeof value !== 'number' || !Number.isInteger(value / step) || value < least) {
      throw new Error(`${name} is a multiple of ${step} from ${least} on, not ${JSON.stringify(value)}.`);
    }
  }
}

/**
 * The Variant that something holds, e.g. a file that somebody wrote by hand; it fails with what is wrong with it, so that
 * nothing is played with a name that was only mistyped. Whether the game can have its values is told by `refusalOf`.
 */
export function variantIn(given: unknown): Variant {
  const { name, why, values, cheats } = recordOf(given, 'A Variant', ['name', 'why', 'values', 'cheats']);
  if (typeof name !== 'string' || name === '' || variantName(name) !== name) {
    throw new Error('The name of a Variant has lowercase words and numbers joined by "-".');
  }
  if (why !== undefined && typeof why !== 'string') {
    throw new Error('Why a Variant was made is a text.');
  }
  if (values === undefined && cheats === undefined) {
    throw new Error('A Variant holds the values that it changes, its Cheats, or both.');
  }
  const held = cheats === undefined ? {} : cheatsIn(cheats);
  const variant: Variant = {
    name,
    why: why ?? '',
    values: groupsNamed(values ?? {}),
    ...(Object.keys(held).length === 0 ? {} : { cheats: held }),
  };
  checkTuning(variant.values);
  return variant;
}

/**
 * What is wrong with a Variant with which the game cannot be played, e.g. "enemy_archetypes.elite: terror must be a
 * number"; null where it can.
 */
export function refusalOf(variant: Variant): string | null {
  try {
    checkTuning(variant.values);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const rules = rulesVariantOf(variant);
  return rules === undefined ? null : problemOfVariant(rules);
}
