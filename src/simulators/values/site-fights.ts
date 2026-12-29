/**
 * VALUES, The Test team: the Quick combats of the Test team at a Mission site, and which changed values they depend on, so
 * that only those are fought again of which something can come out otherwise. They are those by which the Odds of a Mission
 * are told, so as many as those tell the same. Nothing here reads a browser.
 */
import type { CombatTools, GdrCatalog, RulesVariant, TacticalCombatantSetup } from '../../engine/index.ts';
import { foughtForOdds, partsOf } from '../odds.ts';
import { agentsOf, enemiesAt, ratingOfTeam, setupSeedOf, type AlikeAgent, type Pairing } from '../teams.ts';
import type { Changes } from '../variants/variant.ts';
import { siteFigures, type TestTeam } from './combat.ts';
import { nextStep, type TeamSought, type TeamTried } from './team-search.ts';
import { valuesReadWith } from './values-read.ts';

/** Who fights at a Mission site, and on which Combat map. */
interface SiteSides {
  /** The identifier of the MissionSiteArchetype. */
  readonly site: string;
  readonly map: string;
  readonly enemies: readonly TacticalCombatantSetup[];
  /** One of the Test team, all of whom are alike. */
  readonly member: AlikeAgent;
}

/** What the Test team is to fight at a Mission site. */
export interface SiteFight extends SiteSides {
  /** How many of the Test team come. */
  readonly agents: number;
  readonly sought: TeamSought;
  /** Whether the smallest team is looked for that wins as often as asked. */
  readonly seeks: boolean;
}

/** What the Test team is to fight at each kind of Mission site, where it is to win so many of a hundred Quick combats. */
export function siteFights(
  gdrs: GdrCatalog,
  team: TestTeam,
  { combats, wins, seeks }: { readonly combats: number; readonly wins: number; readonly seeks: boolean },
): readonly SiteFight[] {
  const { agents: _agents, ...member } = team;
  // Somebody may be worth nothing at all, e.g. when they are too exhausted.
  const one = Math.max(ratingOfTeam([{ ...member, agents: 1 }], gdrs), Number.EPSILON);
  return siteFigures(team, gdrs).map(({ site, rating, agents }) => ({
    site: site.id,
    map: site.combatMap,
    enemies: enemiesAt(site, gdrs),
    member,
    agents,
    sought: {
      most: site.teamLimit,
      combats,
      needed: Math.max(1, Math.ceil((wins * combats) / 100 - 1e-9)),
      even: rating / one,
    },
    seeks,
  }));
}

/** What came of the Quick combats of a team at a Mission site. */
export interface TeamFought extends TeamTried {
  /** How many of its Agents died, over all of them. */
  readonly dead: number;
}

/** So many Quick combats are fought before it is asked whether the others can still change the answer. */
const AT_ONCE = 10;

/**
 * Has a team fight its Quick combats at a Mission site. Unless `whole`, it stops once it is certain whether the team wins
 * as often as asked. It fails with what is wrong where they cannot be fought.
 */
export function foughtBy(
  tools: Pick<CombatTools, 'fightQuickCombats'>,
  { map, enemies, member }: SiteSides,
  { combats, needed }: Pick<TeamSought, 'combats' | 'needed'>,
  agents: number,
  whole: boolean,
): TeamFought {
  const setup = { agents: agentsOf([{ ...member, agents }]), enemies, map };
  let fought = 0;
  let won = 0;
  let dead = 0;
  for (const part of partsOf(combats, AT_ONCE)) {
    const totals = foughtForOdds(tools, setup, part);
    fought += totals.fought;
    won += totals.outcomes.Won;
    dead += totals.fallen.agents.dead;
    if (!whole && (won >= needed || fought - won > combats - needed)) {
      break;
    }
  }
  return { agents, fought, won, dead, passes: won >= needed };
}

/** A team that is to fight at a Mission site: how many they are, and whether they fight all of their Quick combats. */
export interface Probe {
  readonly agents: number;
  readonly whole: boolean;
}

/** How far the Quick combats at a Mission site are. */
export interface SiteStanding {
  /** What came of those of the Test team; null while they are not over. */
  readonly team: TeamFought | null;
  /**
   * The smallest number of such Agents who win as often as asked, or null where even the Team limit is too few; undefined
   * while it is not known, and where nobody looks for it.
   */
  readonly need: number | null | undefined;
  /** What came of every team that has fought, the Test team first. */
  readonly tried: readonly TeamFought[];
  /** The teams that are to fight next, in any order. */
  readonly next: readonly Probe[];
}

/** How far the Quick combats at a Mission site are by what is known of its teams. */
export function siteStanding(
  { agents, sought, seeks }: Pick<SiteFight, 'agents' | 'sought' | 'seeks'>,
  known: (probe: Probe) => TeamFought | undefined,
): SiteStanding {
  const tried: TeamFought[] = [];
  let probes: readonly Probe[] = [{ agents, whole: true }];
  for (;;) {
    tried.push(...probes.flatMap((probe) => known(probe) ?? []));
    const [team = null] = tried;
    const next = probes.filter((probe) => known(probe) === undefined);
    // A round is over once all of its teams have fought, so that the next one does not hang on which was done first.
    if (next.length > 0 || !seeks) {
      return { team, need: undefined, tried, next };
    }
    const step = nextStep(sought, tried);
    if ('need' in step) {
      return { team, need: step.need, tried, next };
    }
    probes = step.tries.map((size) => ({ agents: size, whole: false }));
  }
}

/**
 * What the Combats of the Test team, and of the teams that are tried, at a Mission site depend on, as one text: as long as
 * it stays the same, each of them goes the same way. How many people a team has it does not say.
 */
export const keyOfFight = (
  { site, map, enemies, member, sought: { combats, needed } }: SiteFight,
  changes: Changes,
  kind: 'quick' | 'tactical',
): string =>
  JSON.stringify([
    site,
    map,
    enemies,
    member,
    // A team stops as soon as it is certain whether it wins as often as asked.
    ...(kind === 'quick' ? [combats, needed] : []),
    valuesReadWith(changes, kind)({ map, people: [member, ...enemies] }),
  ]);

/** The Test team and the Enemies of a Mission site, for their Tactical combats there. */
export const pairingAt = (fight: SiteFight, changes: Changes, variant: RulesVariant | null): Pairing => {
  const { site, map, enemies, member, agents } = fight;
  return {
    id: site,
    key: `${agents} ${keyOfFight(fight, changes, 'tactical')}`,
    people: agents + enemies.length,
    setupSeedOf: (n) =>
      setupSeedOf(
        { map, agents: agentsOf([{ ...member, agents }]), enemies, seed: `${site}|${agents}|${n}` },
        variant,
      ),
  };
};
