/**
 * VARIANT, Groups of values: the numbers of the Tactical AI that are in no GDR, by the names by which a Variant changes
 * them, e.g. `tactical_ai.weigh` with its `to_post`. The Tactical AI reads them everywhere, so they are not handed to it:
 * whoever takes a Tactical combat on says first by which of them it is to go on.
 */
import type { GroupValues, ValueGroups } from '../../../../gdr/index.ts';
import { LOOK_AHEAD } from './forecast.ts';
import { WEIGHTS } from './weigh.ts';

const GROUPS = { 'tactical_ai.weigh': WEIGHTS, 'tactical_ai.forecast': LOOK_AHEAD } as const;

type NumberGroup = keyof typeof GROUPS;

/** What a Variant changes of the numbers of each group, by their names in the code. */
export type TacticalAiNumbers = Readonly<Record<NumberGroup, Readonly<Record<string, number>>>>;

const numbersOf = (group: NumberGroup): Readonly<Record<string, number>> => ({ ...GROUPS[group] });

/** The numbers of the game. */
const OF_THE_GAME: TacticalAiNumbers = {
  'tactical_ai.weigh': numbersOf('tactical_ai.weigh'),
  'tactical_ai.forecast': numbersOf('tactical_ai.forecast'),
};

/** The name of a number in a Variant, e.g. `to_post` for `toPost`. */
const nameInGroup = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** The groups of the numbers of the Tactical AI, each with all that it has in the game. */
export const TACTICAL_AI_GROUPS: ValueGroups = Object.fromEntries(
  Object.entries(OF_THE_GAME).map(([group, numbers]) => [
    group,
    Object.fromEntries(Object.entries(numbers).map(([name, value]) => [nameInGroup(name), value])),
  ]),
);

function changedNumbers(group: NumberGroup, values: GroupValues): Readonly<Record<string, number>> {
  const names = new Map(Object.keys(OF_THE_GAME[group]).map((name) => [nameInGroup(name), name]));
  return Object.fromEntries(
    Object.entries(values).map(([given, value]) => {
      const name = names.get(given);
      if (name === undefined) {
        throw new Error(`${group} has no ${given}. It has ${[...names.keys()].join(', ')}.`);
      }
      if (typeof value !== 'number') {
        throw new Error(`${group}.${given} is a number, not ${JSON.stringify(value)}.`);
      }
      return [name, value];
    }),
  );
}

/** Whether a group of values is one of these numbers, by its name; every other one is that of a GDR. */
export const isTacticalAiGroup = (name: string): boolean => name.startsWith('tactical_ai.');

/** The numbers that some groups change; undefined where they change none. It fails with what is wrong with them. */
export function tacticalAiNumbersOf(groups: ValueGroups): TacticalAiNumbers | undefined {
  const unknown = Object.keys(groups).find((name) => isTacticalAiGroup(name) && !Object.hasOwn(GROUPS, name));
  if (unknown !== undefined) {
    throw new Error(`The game has no group of values ${unknown}. It has ${Object.keys(GROUPS).join(', ')}.`);
  }
  const { 'tactical_ai.weigh': weigh, 'tactical_ai.forecast': forecast } = groups;
  return weigh === undefined && forecast === undefined
    ? undefined
    : {
        'tactical_ai.weigh': changedNumbers('tactical_ai.weigh', weigh ?? {}),
        'tactical_ai.forecast': changedNumbers('tactical_ai.forecast', forecast ?? {}),
      };
}

/** Those by which the Tactical AI decides now; undefined for those of the game. */
let inForce: TacticalAiNumbers | undefined;

/**
 * Has the Tactical AI decide by other numbers from now on, or by those of the game where none are given. What it keeps
 * from one fight to the next belongs to the ground of a fight, and each Variant has grounds of its own; see
 * `pieceCatalogOfGdrs`.
 */
export function decideWith(numbers: TacticalAiNumbers | undefined): void {
  if (numbers === inForce) {
    return;
  }
  inForce = numbers;
  for (const group of ['tactical_ai.weigh', 'tactical_ai.forecast'] as const) {
    Object.assign(GROUPS[group], OF_THE_GAME[group], numbers?.[group]);
  }
}
