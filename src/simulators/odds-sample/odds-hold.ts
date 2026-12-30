/**
 * ODDS, When it has to learn anew: whether the odds hold with a Variant. The Odds model knows only the game in which its
 * Tactical combats were fought. So it knows nothing of another damage of a Weapon, of more Enemies, or of a Cheat, and
 * Missions that are settled quickly would end as if nothing were otherwise. Nothing here reads a browser.
 */
import { gdrsOfVariant } from '../../engine/index.ts';
import { countingWith } from '../match-ups/still-counts.ts';
import type { AlikeAgents } from '../teams.ts';
import { changesIn } from '../variants/values.ts';
import { rulesVariantOf, type Variant } from '../variants/variant.ts';

/**
 * Whether no Tactical combat of a Campaign goes otherwise with a Variant than in the game, or whether the Variant has numbers
 * of its own for the Odds model.
 */
export const doOddsHold = (variant: Variant): boolean =>
  changesIn(variant.values).some(({ group }) => group === 'odds_model') || isFoughtAsInGame(variant);

/** Whether no Tactical combat of a Campaign goes otherwise with a Variant than in the game. */
export function isFoughtAsInGame(variant: Variant): boolean {
  const loaded = gdrsOfVariant(rulesVariantOf(variant) ?? null);
  if (!loaded.ok) {
    // Whoever plays it is told why it cannot be played.
    return true;
  }
  const gdrs = loaded.value;
  const armors = [...gdrs.armors.keys()];
  const weapons = Object.keys(gdrs.oddsModel.weapons);
  const explosives = Object.fromEntries(Object.keys(gdrs.oddsModel.explosives).map((id) => [id, 1]));
  /** A team that has everything that an Agent can have in a Campaign. */
  const team = Array.from({ length: Math.max(armors.length, weapons.length) }, (_, place): AlikeAgents[] => {
    const [weapon, armor] = [weapons, armors].map((all) => all[place % all.length]);
    return weapon === undefined || armor === undefined
      ? []
      : [{ agents: 1, level: 0, weapon, armor, explosives }];
  }).flat();
  const counts = countingWith({ head: {} }, variant, gdrs);
  return gdrs.missionSiteArchetypes.every(({ id }) => counts({ site: id }, { team }).combats);
}
