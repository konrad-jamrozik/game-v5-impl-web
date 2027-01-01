/**
 * CREVAL: the Combat ratings of two who meet in Rating duels, by whichever values are given. So the same fights judge the
 * formula of the game and any other one. Nothing here reads a browser.
 */
import { exactRatingOf, mostHealthOf, ratingRulesOf, type GdrCatalog } from '../../engine/index.ts';
import { ratingOfItem } from '../match-ups/comparing.ts';
import type { Both, Fighter } from './fighting.ts';
import type { MeetingToCome } from './rating-duel-run.ts';

/** The Combat rating of somebody who begins a Rating duel, unhurt and rested. */
function ratingOfFighter({ attributes, weapon, armor, explosives }: Fighter, gdrs: GdrCatalog): number {
  return exactRatingOf(
    {
      attributes,
      weapon,
      explosives,
      armorPoints: armorPointsOf({ armor }, gdrs),
      healthHundredths: mostHealthOf(gdrs.tacticalCombatParameters, attributes.toughness),
      exactExhaustionHundredths: 0,
    },
    ratingRulesOf(gdrs),
  );
}

export const armorPointsOf = ({ armor }: Pick<Fighter, 'armor'>, gdrs: GdrCatalog): number =>
  gdrs.armors.get(armor)?.armor ?? 0;

/** The Combat ratings of two who meet: those of their Items where an Item is judged, and else their own. */
export function ratingsOf(
  { differs, first, second }: Pick<MeetingToCome, 'differs' | 'first' | 'second'>,
  gdrs: GdrCatalog,
): Both {
  return 'first' in differs
    ? [ratingOfItem(differs.kind, differs.first, gdrs), ratingOfItem(differs.kind, differs.second, gdrs)]
    : [ratingOfFighter(first, gdrs), ratingOfFighter(second, gdrs)];
}

/** COMBAT, Combat rating: how many times as high the Weapon of somebody makes their Combat rating. */
export const weaponPartOf = ({ weapon }: Pick<Fighter, 'weapon'>, gdrs: GdrCatalog): number =>
  ratingOfItem('weapons', weapon, gdrs) / gdrs.combatRatingParameters.baseRating;

/** COMBAT, How the parts are put together: how many times as high their Explosives make it, i.e. 1 without any. */
export function explosivesPartOf({ explosives }: Pick<Fighter, 'explosives'>, gdrs: GdrCatalog): number {
  const { baseRating, itemForm } = gdrs.combatRatingParameters;
  return Object.entries(explosives).reduce((part, [explosive, count]) => {
    const times = ratingOfItem('explosives', explosive, gdrs) / baseRating;
    return itemForm === 'multiply' ? part * times ** count : part + count * (times - 1);
  }, 1);
}
