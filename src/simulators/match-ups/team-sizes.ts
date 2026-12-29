/**
 * BPASS, Which Match-ups count, and ODDS, Which teams fight: how many Agents each of many teams needs to win as many of its
 * Quick combats as asked. All of them are looked for at once, so that several threads share the Quick combats. Nothing here
 * reads a browser.
 */
import type { OddsSetup } from '../odds.ts';
import { nextStep, type TeamSought, type TeamTried } from '../values/team-search.ts';
import type { QuickWins } from './match-up.ts';

/** Fights the Quick combats by which the Odds of a Mission are told, for each of several setups. */
export type FightForOdds = (setups: readonly OddsSetup[]) => Promise<readonly QuickWins[]>;

export interface SizeSearch {
  readonly sought: TeamSought;
  /** What is known already, to which whatever is tried is added. */
  readonly tried: TeamTried[];
  /** The Combat of the team of so many Agents. */
  readonly setupOf: (agents: number) => OddsSetup;
}

/** For each search the fewest Agents who win as often as asked; null where as many as can be sent do not. */
export async function sizesFound(
  searches: readonly SizeSearch[],
  fight: FightForOdds,
): Promise<readonly (number | null)[]> {
  for (;;) {
    const asked = searches.flatMap((search) => {
      const { sought, tried } = search;
      // Where nothing is known yet, as many as can be sent tell whether there is such a team at all.
      const step = tried.length === 0 ? { tries: [sought.most] } : nextStep(sought, tried);
      return 'need' in step ? [] : step.tries.map((agents) => ({ search, agents }));
    });
    if (asked.length === 0) {
      break;
    }
    const wins = await fight(asked.map(({ search, agents }) => search.setupOf(agents)));
    asked.forEach(({ search: { sought, tried }, agents }, at) => {
      const { fought, won } = wins[at] as QuickWins;
      tried.push({ agents, fought, won, passes: won >= sought.needed });
    });
  }
  return searches.map(({ sought, tried }) => {
    const step = nextStep(sought, tried);
    return 'need' in step ? step.need : null;
  });
}
