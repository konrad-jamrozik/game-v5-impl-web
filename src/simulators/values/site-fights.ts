/**
 * VALUES, The Test team: what the Test team meets at each kind of Mission site, what the Odds of a Mission tell of it at
 * once, and on which changed values its Tactical combats there depend, so that only those are fought again of which something
 * can come out otherwise. Nothing here reads a browser.
 */
import type { GdrCatalog, RulesVariant, TacticalCombatantSetup } from '../../engine/index.ts';
import { countingWith } from '../match-ups/still-counts.ts';
import {
  agentsOf,
  doOddsKnow,
  enemiesAt,
  fewestFor,
  oddsOfAlike,
  setupSeedOf,
  type AlikeAgent,
  type Pairing,
} from '../teams.ts';
import { changesIn } from '../variants/values.ts';
import type { Changes } from '../variants/variant.ts';
import { siteFigures, type TestTeam } from './combat.ts';
import { valuesReadWith } from './values-read.ts';

/** Whom the Test team meets at a Mission site, and on which Combat map. */
export interface SiteFight {
  /** The identifier of the MissionSiteArchetype. */
  readonly site: string;
  readonly map: string;
  readonly enemies: readonly TacticalCombatantSetup[];
  /** One of the Test team, all of whom are alike, and how many of them come. */
  readonly member: AlikeAgent;
  readonly agents: number;
  /** The Team limit. */
  readonly most: number;
}

export function siteFights(gdrs: GdrCatalog, { agents: wanted, ...member }: TestTeam): readonly SiteFight[] {
  return siteFigures({ agents: wanted }, gdrs).map(({ site, agents }) => ({
    site: site.id,
    map: site.combatMap,
    enemies: enemiesAt(site, gdrs),
    member,
    agents,
    most: site.teamLimit,
  }));
}

/** What the Odds of a Mission tell of the Test team at a Mission site. */
export interface SiteOdds {
  /** Those of as many of the Test team as come, from 0 to 1. */
  readonly odds: number;
  /** The smallest number of such Agents whose odds are as good as asked; null where even the Team limit is too few. */
  readonly need: number | null;
}

/**
 * Tells of each Mission site what the odds are, and the team that has those that are asked for, given from 0 to 1; null
 * where the odds know nothing of what is tried there, e.g. of another damage of a Weapon, or of what the team has.
 */
export function siteOddsWith(
  gdrs: GdrCatalog,
  changes: Changes,
  asked: number,
): (fight: SiteFight) => SiteOdds | null {
  const hasOwnOdds = changesIn(changes.values).some(({ group }) => group === 'odds_model');
  const counts = countingWith({ head: {} }, changes, gdrs);
  return ({ site, member, agents, most }) => {
    const oddsWith = (count: number): number => oddsOfAlike([{ ...member, agents: count }], site, gdrs);
    const team = [{ ...member, agents }];
    return doOddsKnow(team, gdrs) && (hasOwnOdds || counts({ site }, { team }))
      ? { odds: oddsWith(agents), need: fewestFor(asked, { least: 1, most }, oddsWith) }
      : null;
  };
}

/**
 * What the Tactical combats of the Test team at a Mission site depend on, as one text: as long as it stays the same, each
 * of them goes the same way.
 */
export const keyOfFight = ({ site, map, enemies, member, agents }: SiteFight, changes: Changes): string =>
  JSON.stringify([
    site,
    map,
    enemies,
    member,
    agents,
    valuesReadWith(changes)({ map, people: [member, ...enemies] }),
  ]);

/** The Test team and the Enemies of a Mission site, for their Tactical combats there. */
export const pairingAt = (fight: SiteFight, changes: Changes, variant: RulesVariant | null): Pairing => {
  const { site, map, enemies, member, agents } = fight;
  return {
    id: site,
    key: keyOfFight(fight, changes),
    people: agents + enemies.length,
    setupSeedOf: (n) =>
      setupSeedOf(
        { map, agents: agentsOf([{ ...member, agents }]), enemies, seed: `${site}|${agents}|${n}` },
        variant,
      ),
  };
};
