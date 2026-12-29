/**
 * VALUES, The Test team: what somebody of it is worth in a Combat, what waits for it at a Mission site, and what it takes
 * to bring it there. People are rated, and the Agency caps are worked out, by the rules of a Campaign. Nothing here reads
 * a browser.
 */
import {
  agencyCaps,
  archetypeEnemiesCombatRating,
  damageBounds,
  initiativeOperationLevels,
  mostHealthOf,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
} from '../../engine/index.ts';
import type { AlikeAgents } from '../teams.ts';
import { countUntil } from './agents.ts';

/** The Test team: Agents who are all alike, each with one level in all twelve Attributes. */
export interface TestTeam extends AlikeAgents {
  readonly exhaustion: number;
}

/** What somebody who has a level, a Weapon, and an Armor is worth in a fight, beside their Combat rating. */
export interface PersonFigures {
  readonly health: number;
  readonly armor: number;
  /** The least and the most damage of a hit. */
  readonly damage: { readonly lo: number; readonly hi: number };
}

/** The damage of a hit with a Weapon. */
export const damageOf = (weapon: string, gdrs: GdrCatalog): PersonFigures['damage'] =>
  damageBounds(gdrs.weapons.get(weapon)?.damage ?? 0, gdrs.combatParameters);

export const figuresOf = (
  { level, weapon, armor }: Pick<TestTeam, 'level' | 'weapon' | 'armor'>,
  gdrs: GdrCatalog,
): PersonFigures => ({
  health: mostHealthOf(gdrs.tacticalCombatParameters, level) / 100,
  armor: gdrs.armors.get(armor)?.armor ?? 0,
  damage: damageOf(weapon, gdrs),
});

/** A kind of Mission site as the Test team finds it. */
export interface SiteFigures {
  readonly site: MissionSiteArchetypeGdr;
  /** Its Initiative operation level, or the Faction operation level of a Response Mission site; null where it has none. */
  readonly level: number | null;
  readonly enemies: number;
  /** The Combat rating of its Enemies on their ground. */
  readonly rating: number;
  /** How many of the Test team come: all of them, or as many as its Team limit lets come. */
  readonly agents: number;
}

/** The Initiative operation level of a kind of Mission site, or the Faction operation level of a Response one. */
export const levelOfSite = (site: MissionSiteArchetypeGdr, gdrs: GdrCatalog): number | null =>
  site.kind === 'initiative'
    ? (initiativeOperationLevels(gdrs).missionSiteArchetypes.get(site.id) ?? null)
    : site.operationLevel;

/** The Mission sites: the Initiative ones and then the Response ones, each by their levels, and by their Combat rating. */
export function siteFigures(team: Pick<TestTeam, 'agents'>, gdrs: GdrCatalog): readonly SiteFigures[] {
  return gdrs.missionSiteArchetypes
    .map((site) => ({
      site,
      level: levelOfSite(site, gdrs),
      enemies: site.enemies.reduce((sum, [, count]) => sum + count, 0),
      rating: archetypeEnemiesCombatRating(site, gdrs),
      agents: Math.min(team.agents, site.teamLimit),
    }))
    .sort(
      (a, b) =>
        a.site.kind.localeCompare(b.site.kind) || (a.level ?? 0) - (b.level ?? 0) || a.rating - b.rating,
    );
}

/**
 * How many Upgrades of the Transport cap the Agency needs so that so many Agents can be Deployed at once, and what they
 * cost together; null where no number of them is enough.
 */
export function transportFor(
  agents: number,
  { economy, upgrades }: GdrCatalog,
): { readonly upgrades: number; readonly price: number } | null {
  const upgrade = upgrades.find(({ effect }) => effect === 'transport_cap');
  const capWith = (count: number): number =>
    agencyCaps(economy, upgrades, upgrade === undefined ? {} : { [upgrade.id]: count }).transportCap;
  if (capWith(0) >= agents) {
    return { upgrades: 0, price: 0 };
  }
  const count = countUntil((bought) => capWith(bought) >= agents);
  return count === null || upgrade === undefined ? null : { upgrades: count, price: count * upgrade.price };
}
