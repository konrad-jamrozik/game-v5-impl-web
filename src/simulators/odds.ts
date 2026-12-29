/**
 * QCOMBAT, Odds of a Mission: the Quick combats by which they are told, which have the same luck for whoever asks. Any part
 * of them can be fought by itself, so that several threads share them. Nothing here reads a browser.
 */
import {
  ODDS_SEED,
  SIDES,
  type CombatTools,
  type QuickCombatTotals,
  type QuickSetup,
} from '../engine/index.ts';

/** Who meets whom on which Combat map. Their luck is the same whatever they are, so it says nothing of a seed. */
export type OddsSetup = Omit<QuickSetup, 'seed'>;

/** Some of the Quick combats, one after the other: how many, and the number of the first, counted from 1. */
export interface QuickPart {
  readonly first: number;
  readonly count: number;
}

/** So many Quick combats in parts of at most `most`. */
export const partsOf = (count: number, most: number): readonly QuickPart[] =>
  Array.from({ length: Math.ceil(count / most) }, (_, at) => ({
    first: at * most + 1,
    count: Math.min(most, count - at * most),
  }));

/** How a part of them ended. It fails with what is wrong where they cannot be fought. */
export function foughtForOdds(
  tools: Pick<CombatTools, 'fightQuickCombats'>,
  setup: OddsSetup,
  { first, count }: QuickPart,
): QuickCombatTotals {
  const fought = tools.fightQuickCombats({ ...setup, seed: ODDS_SEED }, count, first);
  if (!fought.ok) {
    throw new Error(fought.error.message);
  }
  return fought.value;
}

/** What several parts came to together. */
export function together(parts: readonly QuickCombatTotals[]): QuickCombatTotals {
  const sum = (of: (part: QuickCombatTotals) => number): number =>
    parts.reduce((all, part) => all + of(part), 0);
  const [agents, enemies] = SIDES.map((side) => ({
    dead: sum(({ fallen }) => fallen[side].dead),
    incapacitated: sum(({ fallen }) => fallen[side].incapacitated),
  })) as [QuickCombatTotals['fallen']['agents'], QuickCombatTotals['fallen']['enemies']];
  return {
    fought: sum(({ fought }) => fought),
    outcomes: {
      Won: sum(({ outcomes }) => outcomes.Won),
      Retreated: sum(({ outcomes }) => outcomes.Retreated),
      Wiped: sum(({ outcomes }) => outcomes.Wiped),
    },
    fallen: { agents, enemies },
  };
}
