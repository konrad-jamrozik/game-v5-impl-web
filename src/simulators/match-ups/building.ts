/**
 * BALANCE, Which Match-ups count: builds the Match-ups out of what a Player could have. At each Mission site of a moment,
 * and in each way in which a Player might put a team together, the smallest team is looked for that wins as many of its
 * Quick combats as the way asks for. Then a single thing is changed in it, and each time another one. A Match-up in which
 * no change can decide who wins any more is left out.
 *
 * Nothing here asks for a Combat rating, or for a team of an Autopilot AI, since the Match-ups are there to check what both
 * go by. Nothing here reads a browser.
 */
import {
  ATTRIBUTES,
  ODDS_COMBATS,
  deepEqual,
  levelAfterMissions,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
} from '../../engine/index.ts';
import type { OddsSetup } from '../odds.ts';
import { agentsOf, enemiesAt, sizeOf, type AlikeAgent, type AlikeAgents } from '../teams.ts';
import { nextStep, type TeamSought, type TeamTried } from '../values/team-search.ts';
import type { Change, ChangedKind, LeftOut, MatchUp, MatchUpTeam, QuickWins } from './match-up.ts';
import { MOMENTS, WAYS, boughtBy, sitesBy, type Kit, type Moment, type Way } from './moments.ts';

/** Fights the Quick combats by which the Odds of a Mission are told, for each of several setups. */
export type FightForOdds = (setups: readonly OddsSetup[]) => Promise<readonly QuickWins[]>;

/** How many Agents of a team are a third of it. */
export const thirdOf = (size: number): number => Math.max(1, Math.round(size / 3));

/** By how many levels somebody is better in a single Attribute, in hundredths. */
const LEVELS_MORE = 200;
/** The points of exhaustion that are tried. */
const EXHAUSTIONS = ['25', '50', '75'] as const;
/** How many Agents are tried, in percent of the usual number. */
const NUMBERS = ['50', '75', '150', '200'] as const;
/** As many Agents as can be sent are still a team if they win such a share of their Quick combats. */
const LEAST_WINS = 0.1;
/** Who wins is settled where each team wins at most such a share of its Quick combats, or loses at most such a share. */
const SETTLED = 0.1;

/**
 * What each kind of thing is measured against, since Combats only tell what one thing is worth beside another: the rifle,
 * the Fallback Armor, no Explosive, nobody who is better in an Attribute, nobody who is exhausted, and as many Agents as
 * usual. It is fought in every Match-up, whatever it costs and whenever it can be bought.
 */
export const measureOf = (kind: ChangedKind, { equipment }: Pick<GdrCatalog, 'equipment'>): string =>
  ({
    weapons: 'rifle',
    armors: equipment.fallbackArmor,
    explosives: '',
    attributes: '',
    exhaustion: '0',
    numbers: '100',
  })[kind];

/** What is tried of a kind by a moment, the measure first. */
function thingsBy(kind: ChangedKind, moment: Moment, gdrs: GdrCatalog): readonly string[] {
  const things: Readonly<Record<ChangedKind, () => readonly string[]>> = {
    weapons: () => boughtBy(gdrs.weapons.values(), moment, gdrs).map(({ id }) => id),
    armors: () => boughtBy(gdrs.armors.values(), moment, gdrs).map(({ id }) => id),
    explosives: () => boughtBy(gdrs.explosives, moment, gdrs).map(({ id }) => id),
    attributes: () => ATTRIBUTES,
    exhaustion: () => EXHAUSTIONS,
    numbers: () => NUMBERS,
  };
  return [...new Set([measureOf(kind, gdrs), ...things[kind]()])];
}

/** A change of what somebody has or is, and not of how many go. */
interface ChangeOfAgents extends Change {
  readonly kind: Exclude<ChangedKind, 'numbers'>;
}

function agentWith(agent: AlikeAgent, { kind, what }: ChangeOfAgents): AlikeAgent {
  switch (kind) {
    case 'weapons':
      return { ...agent, weapon: what };
    case 'armors':
      return { ...agent, armor: what };
    case 'explosives':
      return { ...agent, explosives: what === '' ? {} : { [what]: 1 } };
    case 'attributes':
      return what === '' ? agent : { ...agent, offsets: { [what]: LEVELS_MORE } };
    case 'exhaustion':
      return what === '0' ? agent : { ...agent, exhaustion: Number(what) };
  }
}

/** The same team with those together who are alike, so that two teams of the same Agents are the same data. */
function joined(team: readonly AlikeAgents[]): readonly AlikeAgents[] {
  const parts: AlikeAgents[] = [];
  for (const part of team.filter(({ agents }) => agents > 0)) {
    const last = parts.at(-1);
    if (last !== undefined && deepEqual({ ...last, agents: 0 }, { ...part, agents: 0 })) {
      parts[parts.length - 1] = { ...last, agents: last.agents + part.agents };
    } else {
      parts.push(part);
    }
  }
  return parts;
}

/** A team once everybody in it, or a third of them, the best first, has something else. */
function teamWith(team: readonly AlikeAgents[], change: ChangeOfAgents): readonly AlikeAgents[] {
  const size = sizeOf(team);
  let left = change.by === 'all' ? size : thirdOf(size);
  return joined(
    team.flatMap(({ agents, ...agent }) => {
      const those = Math.min(left, agents);
      left -= those;
      return [
        { ...agentWith(agent, change), agents: those },
        { ...agent, agents: agents - those },
      ];
    }),
  );
}

/** What the equipment of a team costs. */
function priceOf(team: readonly AlikeAgents[], { weapons, armors, explosives }: GdrCatalog): number {
  const prices = new Map(explosives.map(({ id, price }) => [id, price ?? 0]));
  return team.reduce(
    (sum, { agents, weapon, armor, explosives: carried }) =>
      sum +
      agents *
        Object.entries(carried).reduce(
          (all, [id, count]) => all + count * (prices.get(id) ?? 0),
          (weapons.get(weapon)?.price ?? 0) + (armors.get(armor)?.price ?? 0),
        ),
    0,
  );
}

/** Where, when, and in which way a team is to fight. */
interface Place {
  readonly moment: Moment;
  readonly way: Way;
  readonly site: MissionSiteArchetypeGdr;
}

const placesOf = (gdrs: GdrCatalog): readonly Place[] =>
  MOMENTS.flatMap((moment) =>
    sitesBy(moment, gdrs).flatMap((site, at) =>
      WAYS.filter(({ isRarer }) => !isRarer || at % 2 === 0).map((way) => ({ moment, way, site })),
    ),
  );

const agentOf = ({ missions, weapon, armor, explosives }: Kit, gdrs: GdrCatalog): AlikeAgent => ({
  level: levelAfterMissions(gdrs.attributeParameters, gdrs.agentArchetype.level, missions),
  weapon,
  armor: armor ?? gdrs.equipment.fallbackArmor,
  explosives,
});

/** The team of so many Agents before anything is changed in it. */
function usualTeam({ moment, way }: Place, agents: number, gdrs: GdrCatalog): readonly AlikeAgents[] {
  const best = Math.min(agents, way.best ?? agents);
  return joined([
    { ...agentOf(moment.best, gdrs), agents: best },
    { ...agentOf(moment.most, gdrs), agents: agents - best },
  ]);
}

/** As many Agents as can be sent. */
const mostSent = ({ site, moment }: Place): number => Math.min(site.teamLimit, moment.transportCap);

/** As many Agents as can be sent and equipped. */
function mostAgents(place: Place, gdrs: GdrCatalog): number {
  let most = mostSent(place);
  while (most > 0 && priceOf(usualTeam(place, most, gdrs), gdrs) > place.moment.money) {
    most -= 1;
  }
  return most;
}

const setupOf = (
  site: MissionSiteArchetypeGdr,
  team: readonly AlikeAgents[],
  gdrs: GdrCatalog,
): OddsSetup => ({
  map: site.combatMap,
  agents: agentsOf(team),
  enemies: enemiesAt(site, gdrs),
});

/** How many Agents each team has: the fewest who win as often as its way asks for; null where no team is worth it. */
async function sizesOf(
  places: readonly Place[],
  gdrs: GdrCatalog,
  fight: FightForOdds,
): Promise<readonly (number | null)[]> {
  const searches = places.map((place) => {
    const sought: TeamSought = {
      most: mostAgents(place, gdrs),
      combats: ODDS_COMBATS,
      needed: (place.way.wins * ODDS_COMBATS) / 100,
      // It is only where the search begins, so a Combat rating is not needed for it.
      even: place.site.enemies.reduce((sum, [, count]) => sum + count, 0),
    };
    // Fewer Agents than the least are no such team, so they count as one that has lost.
    const tried: TeamTried[] = [{ agents: place.way.least - 1, fought: ODDS_COMBATS, won: 0, passes: false }];
    return { place, sought, tried };
  });
  for (;;) {
    const asked = searches.flatMap((search) => {
      const step = nextStep(search.sought, search.tried);
      return 'need' in step ? [] : step.tries.map((agents) => ({ search, agents }));
    });
    if (asked.length === 0) {
      break;
    }
    const wins = await fight(
      asked.map(({ search: { place }, agents }) => setupOf(place.site, usualTeam(place, agents, gdrs), gdrs)),
    );
    asked.forEach(({ search: { sought, tried }, agents }, at) => {
      const { fought, won } = wins[at] as QuickWins;
      tried.push({ agents, fought, won, passes: won >= sought.needed });
    });
  }
  return searches.map(({ sought, tried }) => {
    const step = nextStep(sought, tried);
    const need = 'need' in step ? step.need : null;
    const most = tried.find(({ agents }) => agents === sought.most);
    return need ?? (most !== undefined && most.won >= LEAST_WINS * most.fought ? most.agents : null);
  });
}

/** Every team that a change makes of the usual one of so many Agents, each of them once, but for what no Player could send. */
function teamsOf(
  place: Place,
  size: number,
  kinds: readonly ChangedKind[],
  gdrs: GdrCatalog,
): readonly Pick<MatchUpTeam, 'team' | 'shows'>[] {
  const usual = usualTeam(place, size, gdrs);
  const teams: { readonly team: readonly AlikeAgents[]; readonly shows: Change[] }[] = [];
  for (const by of ['all', 'third'] as const) {
    for (const kind of kinds.filter((each) => by === 'all' || each !== 'numbers')) {
      for (const what of thingsBy(kind, place.moment, gdrs)) {
        const change = { what, by };
        const team =
          kind === 'numbers'
            ? usualTeam(place, Math.max(1, Math.round((size * Number(what)) / 100)), gdrs)
            : teamWith(usual, { ...change, kind });
        const same = teams.find((each) => deepEqual(each.team, team));
        if (same !== undefined) {
          same.shows.push({ ...change, kind });
        } else if (
          what === measureOf(kind, gdrs) ||
          (priceOf(team, gdrs) <= place.moment.money && sizeOf(team) <= mostSent(place))
        ) {
          teams.push({ team, shows: [{ ...change, kind }] });
        }
      }
    }
  }
  return teams;
}

const isSettled = (teams: readonly Pick<MatchUpTeam, 'odds'>[]): boolean =>
  teams.every(({ odds: { fought, won } }) => won <= SETTLED * fought) ||
  teams.every(({ odds: { fought, won } }) => fought - won <= SETTLED * fought);

/** The Match-ups in which things of some kinds are changed, at all Mission sites or at some of them. */
export async function builtMatchUps(
  gdrs: GdrCatalog,
  { kinds, sites }: { readonly kinds: readonly ChangedKind[]; readonly sites?: readonly string[] },
  fight: FightForOdds,
): Promise<{ readonly matchUps: readonly MatchUp[]; readonly leftOut: readonly LeftOut[] }> {
  const places = placesOf(gdrs).filter(({ site }) => sites?.includes(site.id) ?? true);
  const sizes = await sizesOf(places, gdrs, fight);
  const thoughtOf = places.map((place, at) => {
    const { moment, way, site } = place;
    const size = sizes[at] ?? null;
    // Where the smallest team wins that often anyway, more Agents than needed are no other team.
    const isSame = places.some(
      (other, there) =>
        there < at &&
        other.moment === moment &&
        other.site === site &&
        other.way.best === way.best &&
        sizes[there] === size,
    );
    const isLeftOut = size === null || isSame;
    return {
      of: { moment: moment.id, way: way.id, site: site.id },
      site,
      usual: isLeftOut ? null : usualTeam(place, size, gdrs),
      why: size === null ? ('tooHard' as const) : ('same' as const),
      teams: isLeftOut ? [] : teamsOf(place, size, kinds, gdrs),
    };
  });
  const wins = await fight(
    thoughtOf.flatMap(({ site, teams }) => teams.map(({ team }) => setupOf(site, team, gdrs))),
  );
  const matchUps: MatchUp[] = [];
  const leftOut: LeftOut[] = [];
  let first = 0;
  for (const { of, usual, why, teams: planned } of thoughtOf) {
    const teams = planned.map((team, at): MatchUpTeam => ({
      ...team,
      odds: wins[first + at] as QuickWins,
      combats: [],
    }));
    first += planned.length;
    if (usual === null) {
      leftOut.push({ ...of, why });
    } else if (isSettled(teams)) {
      leftOut.push({ ...of, why: 'settled' });
    } else {
      matchUps.push({ n: matchUps.length + 1, ...of, usual, teams });
    }
  }
  return { matchUps, leftOut };
}
