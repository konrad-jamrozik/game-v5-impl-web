/**
 * ESTIM, What it assumes: what those who fight carry for so much money: a Weapon, an Armor, and at most one Explosive, by
 * their Combat rating alone. Nothing here reads a browser.
 */
import type { GdrCatalog } from '../../engine/index.ts';
import { boughtBy } from '../match-ups/moments.ts';
import { ratingOfTeam, type AlikeAgent } from '../teams.ts';

/** What one of those who fight has on them, and what it costs. */
export interface Kit extends Pick<AlikeAgent, 'weapon' | 'armor' | 'explosives'> {
  readonly price: number;
}

/** Kits that each give a higher Combat rating than all that cost less, the cheapest first, which costs nothing. */
type Kits = readonly [Kit, ...Kit[]];

/** The Combat rating of one Agent of a level, in hundredths, with a kit. */
const ratingOf = ({ weapon, armor, explosives }: Kit, level: number, gdrs: GdrCatalog): number =>
  ratingOfTeam([{ agents: 1, level, weapon, armor, explosives }], gdrs);

/** The Combat rating of an average new Agent with a kit, by which one kit is better than another. */
export const ratingOfKit = (kit: Kit, gdrs: GdrCatalog): number =>
  ratingOf(kit, gdrs.agentArchetype.level, gdrs);

/** The kits that there are once the Initiative Missions up to an Initiative operation level are Won. */
export function kitsBy(operationLevel: number, gdrs: GdrCatalog): Kits {
  const { agentArchetype, weapons, armors, explosives } = gdrs;
  const bought = { levels: [0, operationLevel] } as const;
  const first: Kit = {
    weapon: agentArchetype.weapon,
    armor: agentArchetype.armor,
    explosives: {},
    price: 0,
  };
  const all = [{ id: first.weapon, price: 0 }, ...boughtBy(weapons.values(), bought, gdrs)].flatMap(
    (weapon) =>
      [{ id: first.armor, price: 0 }, ...boughtBy(armors.values(), bought, gdrs)].flatMap((armor) =>
        [null, ...boughtBy(explosives, bought, gdrs)].map((explosive) => ({
          weapon: weapon.id,
          armor: armor.id,
          explosives: explosive === null ? {} : { [explosive.id]: 1 },
          price: (weapon.price ?? 0) + (armor.price ?? 0) + (explosive?.price ?? 0),
        })),
      ),
  );
  const kits: [Kit, ...Kit[]] = [first];
  let most = ratingOfKit(first, gdrs);
  for (const kit of all.sort((a, b) => a.price - b.price)) {
    const rating = ratingOfKit(kit, gdrs);
    if (rating > most) {
      most = rating;
      kits.push(kit);
    }
  }
  return kits;
}

/**
 * What so much money for each of them buys: some have the better one of two kits already, and the others not yet. It tells
 * the kit that most of them have, and their mean Combat rating.
 */
export function carriedFor(
  money: number,
  kits: Kits,
  level: number,
  gdrs: GdrCatalog,
): { readonly kit: Kit; readonly rating: number } {
  const at = Math.max(
    0,
    kits.findLastIndex(({ price }) => price <= money),
  );
  const kit = kits[at] ?? kits[0];
  const better = kits[at + 1];
  const rating = ratingOf(kit, level, gdrs);
  if (better === undefined) {
    return { kit, rating };
  }
  const part = (money - kit.price) / (better.price - kit.price);
  return {
    kit: part < 0.5 ? kit : better,
    rating: rating + part * (ratingOf(better, level, gdrs) - rating),
  };
}
