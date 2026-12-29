/**
 * ODDS, Which teams fight: draws the teams of an Odds sample. The Mission sites take turns, so that they all have as many
 * fights at every moment. For each of them a stage, a kind of team, and a share of its Quick combats are drawn, and the team
 * gets as many Agents as it takes to win that share. So the teams lie on both sides of the Enemies, whatever they have.
 *
 * Nothing here asks for a Combat rating, for the Odds model, or for a team of an Autopilot AI, since the fights are there to
 * check all of them. A draw depends on the seed and on its number alone, so a sample can go on later. Nothing here reads a
 * browser.
 */
import {
  RATE_COMBATS,
  nextU32,
  seedRng,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
} from '../../engine/index.ts';
import type { QuickWins } from '../match-ups/match-up.ts';
import { sizesFound, type FightForRate, type SizeSearch } from '../match-ups/team-sizes.ts';
import type { RateSetup } from '../quick-rate.ts';
import { agentsOf, enemiesAt, type AlikeAgent, type AlikeAgents } from '../teams.ts';
import { levelOfSite } from '../values/combat.ts';
import { TEAM_KINDS, type SampleFight, type StageId, type TeamKindId } from './odds-sample.ts';
import { stageOf, stagesFor, type PartOfTeam } from './team-kinds.ts';

/** Of so many draws at a Mission site the last one is for the test. */
const TEST_EVERY = 5;
/** Between which shares of its Quick combats a team is to win. */
const WANTED = { least: 0.02, most: 0.99 } as const;
/** How often another team is drawn for a Mission site where the first one is no fight. */
const ATTEMPTS = 10;
/** By how many levels a part of a team may lie above or below its kind. */
const LEVELS_AROUND = 0.5;
/** Nobody is worse than a Recruit. */
const LEAST_LEVEL = 3;
/** How many of a hundred Agents of whom everything is drawn have nothing but a knife. */
const KNIVES = 5;
const MOST_GRENADES = 4;

/** Numbers from 0 to 1, 1 itself not among them, which are always the same for the same text. */
function rolls(text: string): () => number {
  const state = seedRng(text);
  return () => nextU32(state) / 2 ** 32;
}

const oneOf = <T>(list: readonly T[], roll: () => number): T => list[Math.floor(roll() * list.length)] as T;

/** A list in an order that a text decides. */
function shuffled<T>(list: readonly T[], text: string): readonly T[] {
  const roll = rolls(text);
  return list
    .map((each) => ({ each, at: roll() }))
    .sort((a, b) => a.at - b.at)
    .map(({ each }) => each);
}

const between = (least: number, most: number, roll: () => number): number => least + (most - least) * roll();

/* The teams */

/** Makes the team of so many Agents, everybody with one Weapon where it is given. */
type TeamOf = (agents: number, weapon?: string) => readonly AlikeAgents[];

const agentWith = (
  { weapon, armor }: Pick<PartOfTeam, 'weapon' | 'armor'>,
  level: number,
  grenades: number,
  exhaustion: number,
  { equipment }: Pick<GdrCatalog, 'equipment'>,
): AlikeAgent => ({
  level: Math.round(100 * Math.max(LEAST_LEVEL, level)),
  ...(exhaustion === 0 ? {} : { exhaustion }),
  weapon,
  armor: armor ?? equipment.fallbackArmor,
  explosives: grenades === 0 ? {} : { frag_grenade: grenades },
});

/** A team of parts, each a little better or worse than its kind says, and with a Frag grenade more or less. */
function teamOfParts(
  parts: readonly PartOfTeam[],
  { exhaustion, variesGrenades }: { readonly exhaustion: number; readonly variesGrenades: boolean },
  roll: () => number,
  gdrs: GdrCatalog,
): TeamOf {
  const luck = roll();
  const more = !variesGrenades || (luck >= 0.2 && luck < 0.8) ? 0 : luck < 0.2 ? -1 : 1;
  const agents = parts.map((part) =>
    agentWith(
      part,
      part.level + between(-LEVELS_AROUND, LEVELS_AROUND, roll),
      part.grenades === 0 ? 0 : Math.min(MOST_GRENADES, part.grenades + more),
      exhaustion,
      gdrs,
    ),
  );
  return (size, weapon) => {
    let left = size;
    let sharing = parts.filter((part) => part.agents === null).length;
    return parts.flatMap((part, at) => {
      const own = part.agents === null ? Math.ceil(left / sharing) : Math.min(part.agents, left);
      sharing -= part.agents === null ? 1 : 0;
      left -= own;
      const agent = agents[at] as AlikeAgent;
      return own === 0 ? [] : [{ ...agent, agents: own, ...(weapon === undefined ? {} : { weapon }) }];
    });
  };
}

/** A team of Agents of whom each is drawn alone. */
function teamDrawn(stage: StageId, most: number, roll: () => number, gdrs: GdrCatalog): TeamOf {
  const { weapons, armors, levels, teams } = stageOf(stage);
  const hasGrenades = Object.values(teams).some((parts) => parts.some(({ grenades }) => grenades > 0));
  const agents = Array.from({ length: most }, (): AlikeAgents => {
    const weapon = 100 * roll() < KNIVES ? 'knife' : oneOf(weapons, roll);
    const grenades = oneOf([0, 0, 0, 0, 1, 1, 1, 2, 2, 3, MOST_GRENADES], roll);
    const exhaustion = roll() < 0.5 ? 0 : Math.round(between(5, 75, roll));
    return {
      agents: 1,
      ...agentWith(
        { weapon, armor: oneOf(armors, roll) },
        between(levels[0], levels[1], roll),
        hasGrenades ? grenades : 0,
        exhaustion,
        gdrs,
      ),
    };
  });
  return (size) => agents.slice(0, size);
}

/** What is drawn for a Mission site, before anybody has fought. */
interface Plan {
  readonly draw: number;
  readonly site: MissionSiteArchetypeGdr;
  readonly part: SampleFight['part'];
  readonly stage: StageId;
  readonly kind: TeamKindId;
  /** The share of its Quick combats that the team is to win. */
  readonly wanted: number;
  /** As many Agents as can be sent. */
  readonly most: number;
  readonly teamOf: TeamOf;
  /** With which Weapons the same team fights, one after the other; its own where there is none. */
  readonly weapons: readonly string[];
}

function planOf(draw: number, attempt: number, seed: string, gdrs: GdrCatalog): Plan {
  const { missionSiteArchetypes: sites } = gdrs;
  const site = sites[(draw - 1) % sites.length] as MissionSiteArchetypeGdr;
  const round = Math.floor((draw - 1) / sites.length);
  const roll = rolls(`${seed}\u0000${draw}\u0000${attempt}`);
  const stages = stagesFor(levelOfSite(site, gdrs));
  /** The first team of a draw takes its turn among all, so that each comes about as often; another one is any. */
  const turnOf = <T>(list: readonly T[], what: string): T =>
    attempt > 0
      ? oneOf(list, roll)
      : (shuffled(list, `${seed}\u0000${site.id}\u0000${what}\u0000${Math.floor(round / list.length)}`)[
          round % list.length
        ] as T);
  const stage = turnOf(stages, 'stage');
  const kind = turnOf(TEAM_KINDS, 'kind');
  const { teams, transportCap, weapons } = stageOf(stage);
  const most = Math.min(site.teamLimit, transportCap);
  const isAlike = kind === 'oneWeapon' || kind === 'tired';
  const parts = isAlike ? teams.alike : teams[kind];
  // A stage that has no such team, e.g. since nobody has a Frag grenade yet, has one drawn in its place.
  const isDrawn = parts === undefined;
  return {
    draw,
    site,
    part: round % TEST_EVERY === TEST_EVERY - 1 ? 'test' : 'learn',
    stage,
    kind: isDrawn ? 'drawn' : kind,
    wanted: between(WANTED.least, WANTED.most, roll),
    most,
    teamOf: isDrawn
      ? teamDrawn(stage, most, roll, gdrs)
      : teamOfParts(
          parts,
          {
            exhaustion: kind === 'tired' ? Math.round(between(20, 90, roll)) : 0,
            variesGrenades: kind !== 'grenades',
          },
          roll,
          gdrs,
        ),
    weapons: kind === 'oneWeapon' ? weapons : [],
  };
}

/* How many Agents */

const setupOf = (
  { site }: Pick<Plan, 'site'>,
  team: readonly AlikeAgents[],
  gdrs: GdrCatalog,
): RateSetup => ({
  map: site.combatMap,
  agents: agentsOf(team),
  enemies: enemiesAt(site, gdrs),
});

/** The Weapon with which the size of a team is found that fights with several: the one in the middle. */
const weaponSoughtWith = ({ weapons }: Pick<Plan, 'weapons'>): string | undefined =>
  weapons[Math.floor(weapons.length / 2)];

const searchOf = (plan: Plan, gdrs: GdrCatalog): SizeSearch => ({
  sought: {
    most: plan.most,
    combats: RATE_COMBATS,
    needed: plan.wanted * RATE_COMBATS,
    // It is only where the search begins, so a Combat rating is not needed for it.
    even: plan.site.enemies.reduce((sum, [, count]) => sum + count, 0),
  },
  tried: [],
  setupOf: (agents) => setupOf(plan, plan.teamOf(agents, weaponSoughtWith(plan)), gdrs),
});

/** How many Agents the team of a plan has; null where even the most seldom win, or where one alone wins nearly always. */
function sizeOf({ most }: Plan, { tried }: SizeSearch, need: number | null): number | null {
  const agents = need ?? most;
  const { won = 0 } = tried.find((team) => team.agents === agents) ?? {};
  const isHopeless = need === null && won < WANTED.least * RATE_COMBATS;
  const isSettled = agents === 1 && won > WANTED.most * RATE_COMBATS;
  return isHopeless || isSettled ? null : agents;
}

/** The teams of one draw: several where they fight with one Weapon after the other. */
interface Drawn extends Pick<SampleFight, 'draw' | 'site' | 'part' | 'stage' | 'kind'> {
  readonly teams: readonly Pick<SampleFight, 'team' | 'quick'>[];
}

/**
 * The teams of some draws, given by their numbers, from 1 on, in the same order. A draw for which no team is worth a fight
 * has none.
 */
export async function teamsDrawn(
  gdrs: GdrCatalog,
  seed: string,
  draws: readonly number[],
  fight: FightForRate,
): Promise<readonly Drawn[]> {
  const found = new Map<
    number,
    { readonly plan: Plan; readonly teams: readonly (readonly AlikeAgents[])[] }
  >();
  let plans: readonly Plan[] = [];
  for (let attempt = 0; attempt < ATTEMPTS && found.size < draws.length; attempt += 1) {
    plans = draws.filter((draw) => !found.has(draw)).map((draw) => planOf(draw, attempt, seed, gdrs));
    const searches = plans.map((plan) => searchOf(plan, gdrs));
    const needs = await sizesFound(searches, fight);
    plans.forEach((plan, at) => {
      const size = sizeOf(plan, searches[at] as SizeSearch, needs[at] ?? null);
      if (size !== null) {
        const weapons = plan.weapons.length === 0 ? [undefined] : plan.weapons;
        found.set(plan.draw, { plan, teams: weapons.map((weapon) => plan.teamOf(size, weapon)) });
      }
    });
  }
  const left = new Map(plans.map((plan) => [plan.draw, plan]));
  const all = draws.flatMap((draw) => {
    const { plan, teams = [] } = found.get(draw) ?? { plan: left.get(draw) };
    return plan === undefined ? [] : [{ plan, teams }];
  });
  const wins = await fight(all.flatMap(({ plan, teams }) => teams.map((team) => setupOf(plan, team, gdrs))));
  let first = 0;
  return all.map(({ plan: { draw, site, part, stage, kind }, teams }): Drawn => {
    const own = wins.slice(first, first + teams.length);
    first += teams.length;
    return {
      draw,
      site: site.id,
      part,
      stage,
      kind,
      teams: teams.map((team, at) => ({ team, quick: own[at] as QuickWins })),
    };
  });
}
