/**
 * CSIM, Setup: how the two sides of a Tactical combat measure up before anybody fights: the Combat rating of each, the one
 * as a share of the other, and the Odds of a Mission. All of them follow every change of the teams.
 */
import { useMemo } from 'react';
import { ODDS_SEED, type CombatTools, type RulesVariant } from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import { useOdds } from '../odds/odds-fights.ts';
import { ODDS_TOOLTIP, OddsTold } from '../odds/OddsTold.tsx';
import { ratingsRatioText } from '../quick-combat/replay.ts';
import { combatantsOfTeams, type SetupContent, type TeamsSetup } from '../tactical-combat/team-rows.ts';

export function SidesCompared(props: {
  tools: CombatTools;
  /** VARIANT: what is tried, whose the tools and the content are; null for the game as it is. */
  rules: RulesVariant | null;
  content: SetupContent;
  teams: TeamsSetup;
  /** The `id` of the Combat map. */
  map: string;
}) {
  const { tools, rules, content, teams, map } = props;
  const setup = useMemo(() => ({ ...combatantsOfTeams(content, teams), map }), [content, teams, map]);
  const ratings = useMemo(() => {
    const rated = tools.rateSides({ ...setup, seed: ODDS_SEED });
    return rated.ok ? rated.value : null;
  }, [tools, setup]);
  const odds = useOdds(setup, rules);
  return (
    <div className="sides-compared" data-testid="combat-compared">
      <span
        className="sides-compared-ratings"
        title="The Combat rating of the Agents' side, that of the Enemies' side on this Combat map, and the first as a share of the second"
      >
        <span className="label">Combat ratings</span>
        <span className="figure tone-good" data-testid="combat-rating-agents">
          {ratings === null ? '–' : groupDigits(ratings.agents)}
        </span>
        /
        <span className="figure tone-bad" data-testid="combat-rating-enemies">
          {ratings === null ? '–' : groupDigits(ratings.enemies)}
        </span>
        <span className="figure" data-testid="combat-rating-ratio">
          {ratings === null ? '–' : ratingsRatioText(ratings)}
        </span>
      </span>
      <span>
        <span className="label" title={ODDS_TOOLTIP}>
          Odds of a Mission
        </span>
        <OddsTold known={odds} />
      </span>
    </div>
  );
}
