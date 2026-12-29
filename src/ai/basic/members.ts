/**
 * ODDS, Odds strength, of Agents as they would be, e.g. rested or in the kit that the Equipping plan of the Basic
 * Autopilot AI gives them, which no Player API query previews: as whom the function takes them by which the game works out
 * the odds (REUSE).
 */
import type { AgentView, RatedPerson } from '../../engine/player-api.ts';

/** What somebody has on them, as far as the odds read it. */
type Kit = Pick<RatedPerson, 'weapon' | 'armorPoints' | 'explosives'>;

/** An Agent unhurt, with an exhaustion and a kit. */
export const memberOf = (agent: AgentView, exhaustion: number, kit: Kit): RatedPerson => ({
  attributes: agent.attributes,
  healthHundredths: agent.mostHealthHundredths,
  exactExhaustionHundredths: 100 * exhaustion,
  ...kit,
});

/** What an Agent has on them now. */
export const kitOn = ({ weapon, armorPoints, explosives }: AgentView): Kit => ({
  weapon,
  armorPoints,
  explosives,
});
