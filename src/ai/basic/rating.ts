/**
 * COMBAT, Combat rating, of Agents as they would be, e.g. rested or in the kit that the Equipping plan of the Basic
 * Autopilot AI gives them, which no Player API query previews. It is worked out by the function by which the game rates
 * everybody (REUSE). That of a team is the sum over its members.
 */
import {
  ratingRulesFrom,
  type AgentView,
  type GameDataView,
  type RatedPerson,
  type RatingRules,
} from '../../engine/player-api.ts';

/** What somebody has on them, as far as a Combat rating reads it. */
type RatedKit = Pick<RatedPerson, 'weapon' | 'armorPoints' | 'explosives'>;

/** The values of the Combat rating by which the game that an Autopilot AI plays rates everybody. */
export const ratingRulesIn = (data: GameDataView): RatingRules =>
  ratingRulesFrom(data.combatRatingParameters, [...data.weapons, ...data.explosives]);

/** An Agent unhurt, with an exhaustion and a kit. */
export const memberOf = (agent: AgentView, exhaustion: number, kit: RatedKit): RatedPerson => ({
  attributes: agent.attributes,
  healthHundredths: agent.mostHealthHundredths,
  exactExhaustionHundredths: 100 * exhaustion,
  ...kit,
});

/** What an Agent has on them now. */
export const kitOn = ({ weapon, armorPoints, explosives }: AgentView): RatedKit => ({
  weapon,
  armorPoints,
  explosives,
});
