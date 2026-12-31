/**
 * RBASIS, What every result says: how a result about the game came about, in the five answers that stand beside every chart
 * and every table of results, on the screens and in what the commands print. Each answer begins with one of the names that
 * RBASIS has, so that nobody has to ask what a number rests on. Nothing here reads a browser.
 */
import { shortRunId, type DecidedBy, type PlayedWith, decidedBy } from './runs/run.ts';
import { isOfRating } from './values/values-read.ts';
import { changesIn } from './variants/values.ts';
import { diceOf, type Changes, type MissionsByDice, type Variant } from './variants/variant.ts';

/** RBASIS, Combat modes: the name of each, with the section that says what it leaves out. */
export const COMBAT_MODES = {
  'Tactical – Simultaneous': 'tactical',
  'Tactical – Turn-based': 'tactical',
  'Modeled odds': 'modeled-odds',
  'Assumed odds': 'assumed-odds',
  Averages: 'averages',
} as const;
export type CombatModeName = keyof typeof COMBAT_MODES;

/** A name of RBASIS, and whatever has to be known beside it. */
type Answer<Name extends string> = readonly [name: Name, ...beside: readonly string[]];
type Played = 'Baseline' | 'Variant';

/** How a part of a chart or of a table came about. What does not apply is absent, and shows as "–". */
export interface ResultBasis {
  /** Which part it is, e.g. "k3f9" or "The grey lines". */
  readonly part: string;
  readonly campaignMode?: Answer<'Autopilot run' | 'Campaign estimator' | 'Player'>;
  readonly ai?: Answer<'Basic'>;
  /** Quick combats are none, but they decided the Missions of runs that an earlier Game build kept. */
  readonly combatMode?: Answer<CombatModeName | 'Quick combats'>;
  /** Whose formula the Combat rating has. */
  readonly rating?: Answer<Played>;
  readonly values: Answer<Played>;
}

/** The five questions, each with what it asks. */
export const BASIS_QUESTIONS: readonly {
  readonly key: Exclude<keyof ResultBasis, 'part'>;
  readonly name: string;
  readonly asks: string;
}[] = [
  { key: 'campaignMode', name: 'Campaign mode', asks: 'Who or what played the Campaigns' },
  { key: 'ai', name: 'Autopilot AI', asks: 'Which one, and by what it chooses its Missions' },
  { key: 'combatMode', name: 'Combat mode', asks: 'What decided the Missions or the Combats' },
  { key: 'rating', name: 'Combat rating', asks: 'By which formula' },
  { key: 'values', name: 'Values', asks: 'Which game it was, with the Game build that played it' },
];

export const answerText = (answer: readonly string[] | undefined): string => answer?.join(', ') ?? '–';

/** The Result bases as rows of texts, the first of which names the columns. */
export const basisTable = (bases: readonly ResultBasis[]): readonly (readonly string[])[] => [
  ['Result basis', ...BASIS_QUESTIONS.map(({ name }) => name)],
  ...bases.map((basis) => [basis.part, ...BASIS_QUESTIONS.map(({ key }) => answerText(basis[key]))]),
];

/** Which game it was: with some values or Cheats changed, or as it is. */
export const valuesAnswer = (
  variant: Pick<Variant, 'name'> | null | undefined,
  gameBuild: string,
): Answer<Played> =>
  variant === null || variant === undefined ? ['Baseline', gameBuild] : ['Variant', variant.name, gameBuild];

/** Whose formula the Combat rating has: that of the game, unless a value of it is changed. */
export const ratingAnswer = (changes: Pick<Changes, 'values'> | null | undefined): Answer<Played> => [
  changesIn(changes?.values ?? {}).some(isOfRating) ? 'Variant' : 'Baseline',
];

const assumedOdds = ({ won, losses }: MissionsByDice): Answer<CombatModeName> => [
  'Assumed odds',
  `${won}%`,
  losses === undefined ? 'no losses' : 'with losses',
];

/** What decided the Missions of Autopilot runs; `combats` is how many Tactical combats they had. */
export function decidedAnswer(
  by: DecidedBy,
  { variant, combats }: { readonly variant?: Variant | undefined; readonly combats?: string },
): NonNullable<ResultBasis['combatMode']> {
  const dice = diceOf(variant);
  switch (by) {
    case 'tactical':
      return ['Tactical – Simultaneous', ...(combats === undefined ? [] : [combats])];
    case 'settled':
      return ['Modeled odds'];
    case 'dice':
      return dice === undefined ? ['Assumed odds'] : assumedOdds(dice);
    case 'quick':
      return ['Quick combats'];
  }
}

/** The Result basis of one or more Autopilot runs that were played alike. */
export function basisOfRuns({
  id,
  played,
  gameBuild,
  runs,
  combats,
  leastOddsPct,
}: {
  /** The identifier of the run or of the launch. */
  readonly id: string;
  readonly played: PlayedWith;
  readonly gameBuild: string;
  /** How many Campaigns, e.g. "12 Campaigns". */
  readonly runs?: string;
  /** How many Tactical combats. */
  readonly combats?: string;
  /** BASICAI, Tuning parameters: the Least odds. */
  readonly leastOddsPct?: number | undefined;
}): ResultBasis {
  const { variant } = played;
  return {
    part: shortRunId(id),
    campaignMode: ['Autopilot run', ...(runs === undefined ? [] : [runs])],
    ai: ['Basic', ...(leastOddsPct === undefined ? [] : [`by odds of ${leastOddsPct}%`])],
    combatMode: decidedAnswer(decidedBy(played), { variant, ...(combats === undefined ? {} : { combats }) }),
    rating: ratingAnswer(variant),
    values: valuesAnswer(variant, gameBuild),
  };
}
