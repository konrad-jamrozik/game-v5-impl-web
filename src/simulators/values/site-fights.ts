/**
 * VALUES, The Test team: the Quick combats of the Test team at a Mission site, and which changed values they depend on, so
 * that only those are fought again of which something can come out otherwise. Their seeds are always the same. Nothing here
 * reads a browser.
 */
import {
  GAME_BUILD,
  encodeTacticalSetupSeed,
  type CombatantSide,
  type GdrCatalog,
  type QuickCombatTotals,
  type QuickSetup,
  type Result,
  type RulesVariant,
  type TacticalCombatantSetup,
} from '../../engine/index.ts';
import { changesIn, groupsInGame, valueAt, type ValuePlace } from '../variants/values.ts';
import type { Changes } from '../variants/variant.ts';
import { enemiesAt, memberOf, ratingOfTeam, siteFigures, teamOf, type TestTeam } from './combat.ts';
import { nextStep, type TeamSought, type TeamTried } from './team-search.ts';

/** Who fights at a Mission site, and on which Combat map. */
interface SiteSides {
  /** The identifier of the MissionSiteArchetype. */
  readonly site: string;
  readonly map: string;
  readonly enemies: readonly TacticalCombatantSetup[];
  /** One of the Test team, all of whom are alike. */
  readonly member: Omit<TacticalCombatantSetup, 'name'>;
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
  const member = memberOf(team);
  // Somebody may be worth nothing at all, e.g. when they are too exhausted.
  const one = Math.max(ratingOfTeam(team, 1, gdrs), Number.EPSILON);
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
 * Has a team fight its Quick combats at a Mission site. Each ten of them have a seed of their own, made of the Mission
 * site, the size of the team, and which ten they are. Unless `whole`, it stops once it is certain whether the team wins as
 * often as asked. It fails with what is wrong where they cannot be fought.
 */
export function foughtBy(
  tools: { readonly fightQuickCombats: (setup: QuickSetup, count: number) => Result<QuickCombatTotals> },
  { site, map, enemies, member }: SiteSides,
  { combats, needed }: Pick<TeamSought, 'combats' | 'needed'>,
  agents: number,
  whole: boolean,
): TeamFought {
  const team = teamOf(member, agents);
  let fought = 0;
  let won = 0;
  let dead = 0;
  for (let ten = 1; fought < combats; ten += 1) {
    const result = tools.fightQuickCombats(
      { agents: team, enemies, map, seed: `${site}|${agents}|${ten}` },
      Math.min(AT_ONCE, combats - fought),
    );
    if (!result.ok) {
      throw new Error(result.error.message);
    }
    fought += result.value.fought;
    won += result.value.outcomes.Won;
    dead += result.value.fallen.agents.dead;
    if (!whole && (won >= needed || fought - won > combats - needed)) {
      break;
    }
  }
  return { agents, fought, won, dead, passes: won >= needed };
}

/**
 * The Tactical setup seed of a Tactical combat of the Test team at a Mission site, by its number: it is set up and
 * auto-resolved as that of a Mission is.
 */
export const tacticalSeedOf = (
  { site, map, enemies, member, agents }: SiteFight,
  n: number,
  variant: RulesVariant | null,
): string =>
  encodeTacticalSetupSeed({
    gameBuild: GAME_BUILD,
    map,
    agents: teamOf(member, agents),
    enemies,
    seed: `${site}|${agents}|${n}`,
    mode: 'simultaneous',
    plainView: false,
    ...(variant === null ? {} : { variant }),
    values: {},
    inputs: [{ time: 0, input: { kind: 'begin' } }],
  });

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

/** The kinds of values that no Combat reads, or only through who fights and where, which `SiteSides` tells anyway. */
const NOT_READ: ReadonlySet<string> = new Set([
  'agency_archetypes',
  'agent_archetypes',
  'agent_parameters',
  'attribute_parameters',
  'background_artworks',
  'basic_autopilot_ai',
  'campaign_configurations',
  'compendium_articles',
  'configuration_parameters',
  'economy_parameters',
  'ending_parameters',
  'enemy_archetypes',
  'equipment_parameters',
  'faction_activity_levels',
  'faction_archetypes',
  'faction_operation_levels',
  'investigation_archetypes',
  'investigation_parameters',
  'leads',
  'mission_archetypes',
  'mission_site_archetypes',
  'name_lists',
  'ranks',
  'recovery_parameters',
  'scheduled_mission_sites',
  'special_events',
  'tactical_combat_teams',
  'tutorial_bubbles',
  'upgrades',
]);
/**
 * The kinds that only one of the two kinds of Combat reads. A Quick combat knows nothing of the Tactical AI, of what
 * somebody notices, or of the Combat map but its ground, which in turn no Tactical combat needs.
 */
const NOT_READ_BY: Readonly<Record<'quick' | 'tactical', ReadonlySet<string>>> = {
  quick: new Set([
    'biomes',
    'combat_maps',
    'piece_kinds',
    'piece_materials',
    'tactical_ai',
    'tactical_detection_parameters',
  ]),
  tactical: new Set(['quick_combat_grounds']),
};
/** The kinds whose values count only where the thing is: a Weapon with whoever has it, a ground on its Combat map. */
const OF_THINGS: ReadonlySet<string> = new Set([
  'weapons',
  'armors',
  'explosives',
  'weapon_handlings',
  'quick_combat_grounds',
]);
/** What a thing costs and when it can be bought changes no Combat. */
const NOT_READ_OF_THINGS: ReadonlySet<string> = new Set(['price', 'ammo_type', 'unlocked_by']);

const kindOf = (group: string): string => group.split('.')[0] ?? group;

/** Which thing a group is about, by its identifier: a Weapon handling is about its Weapon, a ground about its Combat map. */
function thingOf({ group }: ValuePlace): string {
  const named = ['weapon', 'combat_map']
    .map((name) => valueAt(groupsInGame(), { group, path: [name] }))
    .find((id) => typeof id === 'string');
  return named ?? group.slice(group.indexOf('.') + 1);
}

/** All of the changed values, and of the Cheats, that the Combats of some people can read. */
function valuesRead(
  { values, cheats }: Changes,
  { enemies, member, map }: SiteSides,
  kind: 'quick' | 'tactical',
): readonly unknown[] {
  const there = new Set([
    map,
    ...[member, ...enemies].flatMap(({ weapon, armor, explosives = {} }) => [
      weapon,
      armor,
      ...Object.keys(explosives),
    ]),
  ]);
  const read = changesIn(values).filter((change) => {
    const of = kindOf(change.group);
    return (
      !NOT_READ.has(of) &&
      !NOT_READ_BY[kind].has(of) &&
      (!OF_THINGS.has(of) || (there.has(thingOf(change)) && !NOT_READ_OF_THINGS.has(change.path[0] ?? '')))
    );
  });
  const alwaysHit: CombatantSide | null = cheats?.always_hit ?? null;
  return [alwaysHit, read.map(({ group, path, value }) => [group, path, value])];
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
    valuesRead(changes, { site, map, enemies, member }, kind),
  ]);
