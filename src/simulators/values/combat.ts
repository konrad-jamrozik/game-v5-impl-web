/**
 * VALUES, The Test team: who fights at a Mission site, how they are rated, and what it takes to bring them there. People
 * are rated, and the Agency caps are worked out, by the rules of a Campaign. Nothing here reads a browser.
 */
import {
  agencyCaps,
  allAt,
  archetypeEnemiesCombatRating,
  combatantOfArchetype,
  damageBounds,
  initiativeOperationLevels,
  mostHealthOf,
  personsCombatRating,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
  type TacticalCombatantSetup,
} from '../../engine/index.ts';
import { countUntil } from './agents.ts';

/** Some Agents, all of them alike. */
export interface TestTeam {
  readonly agents: number;
  /** Their level in each of the twelve Attributes, in hundredths. */
  readonly level: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives each of them carries. */
  readonly explosives: Readonly<Record<string, number>>;
  readonly exhaustion: number;
}

type Member = Omit<TestTeam, 'agents'>;

/** One of the Test team, as a Combat takes them, before they have a name. */
export const memberOf = ({
  level,
  weapon,
  armor,
  explosives,
  exhaustion,
}: Member): Omit<TacticalCombatantSetup, 'name'> => ({
  attributes: allAt(level),
  weapon,
  armor,
  explosives,
  exhaustion,
});

/** So many Agents who are all alike, with a name for each. */
export const teamOf = (
  member: Omit<TacticalCombatantSetup, 'name'>,
  agents: number,
): readonly TacticalCombatantSetup[] =>
  Array.from({ length: agents }, (_, at) => ({ ...member, name: `Agent ${at + 1}` }));

/** The Combat rating of some Agents of the Test team taken as one side. */
export function ratingOfTeam(
  { level, weapon, armor, explosives, exhaustion }: Member,
  agents: number,
  gdrs: GdrCatalog,
): number {
  const health = mostHealthOf(gdrs.tacticalCombatParameters, level);
  const person = {
    attributes: allAt(level),
    mostHealthHundredths: health,
    healthHundredths: health,
    exactExhaustionHundredths: 100 * exhaustion,
    weapon,
    armor,
    explosives,
  };
  return personsCombatRating(
    Array.from({ length: agents }, () => person),
    gdrs,
  );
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
  { level, weapon, armor }: Pick<Member, 'level' | 'weapon' | 'armor'>,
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

/** The Mission sites: the Initiative ones and then the Response ones, each by their levels, and by their Combat rating. */
export function siteFigures(team: Pick<TestTeam, 'agents'>, gdrs: GdrCatalog): readonly SiteFigures[] {
  const levels = initiativeOperationLevels(gdrs).missionSiteArchetypes;
  return gdrs.missionSiteArchetypes
    .map((site) => ({
      site,
      level: site.kind === 'initiative' ? (levels.get(site.id) ?? null) : site.operationLevel,
      enemies: site.enemies.reduce((sum, [, count]) => sum + count, 0),
      rating: archetypeEnemiesCombatRating(site, gdrs),
      agents: Math.min(team.agents, site.teamLimit),
    }))
    .sort(
      (a, b) =>
        a.site.kind.localeCompare(b.site.kind) || (a.level ?? 0) - (b.level ?? 0) || a.rating - b.rating,
    );
}

/** The Enemies of a Mission site as a Combat takes them, in the order in which the game creates them. */
export const enemiesAt = (
  { enemies }: Pick<MissionSiteArchetypeGdr, 'enemies'>,
  { combatantArchetypes }: GdrCatalog,
): readonly TacticalCombatantSetup[] =>
  enemies.flatMap(([id, count]) => {
    const archetype = combatantArchetypes.find((each) => each.id === id);
    return archetype === undefined
      ? []
      : Array.from({ length: count }, (_, at) =>
          combatantOfArchetype(archetype, `${archetype.name} ${at + 1}`),
        );
  });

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
