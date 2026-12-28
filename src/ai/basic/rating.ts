/**
 * COMBAT, Combat rating, as the Basic Autopilot AI works it out for Agents as they would be, e.g. rested or in the kit
 * that its Equipping plan gives them, which no Player API query previews. That of a team is the sum over its members.
 */
import type { AgentView, GameDataView } from '../../engine/player-api.ts';

/** What somebody has on them, as far as a Combat rating reads it. */
export interface RatedKit {
  readonly weapon: string;
  /** The `base_armor` of their Armor. */
  readonly armor: number;
  readonly explosives: Readonly<Record<string, number>>;
}

/** Somebody as a Combat rating reads them. */
export interface RatedMember {
  readonly attributes: AgentView['attributes'];
  readonly healthHundredths: number;
  readonly exhaustion: number;
  readonly kit: RatedKit;
}

type LevelGrowth = GameDataView['combatRatingParameters']['levelGrowth'];

/** The values of a Combat rating, with the rating factor of each Weapon and each Explosive by its identifier. */
export interface RatingParameters extends Omit<GameDataView['combatRatingParameters'], 'levelGrowth'> {
  readonly growth: readonly (readonly [keyof LevelGrowth, number])[];
  readonly factors: ReadonlyMap<string, number>;
}

export function ratingParameters(data: GameDataView): RatingParameters {
  const { levelGrowth, ...parameters } = data.combatRatingParameters;
  return {
    ...parameters,
    growth: (Object.entries(levelGrowth) as [keyof LevelGrowth, number][]).map(([attribute, hundredths]) => [
      attribute,
      hundredths / 100,
    ]),
    factors: new Map(
      [...data.weapons, ...data.explosives].map(({ id, ratingFactorHundredths }) => [
        id,
        ratingFactorHundredths / 100,
      ]),
    ),
  };
}

/** COMBAT, Combat rating: that of one person, before it is rounded. */
export function ratingOf(
  { attributes, healthHundredths, exhaustion, kit }: RatedMember,
  p: RatingParameters,
): number {
  let rating =
    p.baseRating *
    (p.factors.get(kit.weapon) ?? 1) *
    Math.sqrt((healthHundredths / 100 + kit.armor) / p.baseHealth) *
    Math.max(0, 1 - Math.max(0, exhaustion - p.exhaustionFreePoints) / p.exhaustionSpan);
  for (const [attribute, growth] of p.growth) {
    rating *= growth ** ((attributes[attribute] - p.baseLevel) / 100);
  }
  for (const [explosive, count] of Object.entries(kit.explosives)) {
    rating *= (p.factors.get(explosive) ?? 1) ** count;
  }
  return rating;
}

/** An Agent unhurt, with an exhaustion and a kit. */
export const memberOf = (agent: AgentView, exhaustion: number, kit: RatedKit): RatedMember => ({
  attributes: agent.attributes,
  healthHundredths: agent.mostHealthHundredths,
  exhaustion,
  kit,
});

/** What an Agent has on them now. */
export const kitOn = ({ weapon, armorPoints, explosives }: AgentView): RatedKit => ({
  weapon,
  armor: armorPoints,
  explosives,
});
