/**
 * ESTIM, What the rules decide: what the Spoils of war of a Won Mission are on average, and what of them a team would
 * rather carry than sell. Nothing here reads a browser.
 */
import { spoilsOf, worthOf, type GdrCatalog, type MissionSiteArchetypeGdr } from '../../engine/index.ts';
import { ratingOfKit, type Kit } from './kits.ts';

/** The Spoils of war of a Won Mission, by what they cost, in money. */
interface MeanSpoils {
  readonly all: number;
  /** Of that, what a team would carry: the Weapons that are better than its own, and the Explosives. */
  readonly wanted: number;
}

/** What the Spoils of war of each kind of Mission site are for a team with a kit; each is worked out once. */
export function spoilsByKit(gdrs: GdrCatalog): (site: MissionSiteArchetypeGdr, kit: Kit) => MeanSpoils {
  const { equipment, enemyArchetypes, weapons, aftermathModel } = gdrs;
  const known = new Map<Kit, Map<string, MeanSpoils>>();
  const meanRounds = (): number => equipment.spoilsAmmoMax / 2;

  const workedOut = (site: MissionSiteArchetypeGdr, kit: Kit): MeanSpoils => {
    const own = ratingOfKit(kit, gdrs);
    let all = 0;
    let wanted = 0;
    for (const [id, enemies] of site.enemies) {
      const enemy = enemyArchetypes.get(id);
      if (enemy === undefined) {
        continue;
      }
      for (const [item, count] of spoilsOf(enemy, meanRounds, gdrs)) {
        const { n, d } = worthOf({ id: item, count: 1 }, gdrs);
        // The Enemies use a part of their Explosives before they are defeated.
        const isExplosive = item in enemy.explosives;
        const left = isExplosive ? 1 - aftermathModel.explosives.enemies : 1;
        const cost = (enemies * count * left * Number(n)) / Number(d);
        all += cost;
        if (isExplosive || (weapons.has(item) && ratingOfKit({ ...kit, weapon: item }, gdrs) > own)) {
          wanted += cost;
        }
      }
    }
    return { all, wanted };
  };

  return (site, kit) => {
    const ofKit = known.get(kit) ?? new Map<string, MeanSpoils>();
    known.set(kit, ofKit);
    const spoils = ofKit.get(site.id) ?? workedOut(site, kit);
    ofKit.set(site.id, spoils);
    return spoils;
  };
}
