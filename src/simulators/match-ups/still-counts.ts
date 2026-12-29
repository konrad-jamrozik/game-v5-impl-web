/**
 * VALUES, How well the winner is foretold: which Tactical combats of a Match-up run still tell of the game with the values
 * that are tried now. Those of a team no longer do once something is otherwise by which they would go otherwise, e.g. the
 * damage of a Weapon that somebody there has. The formula of the Combat rating is left out of this: it only foretells how
 * they end, but for the moment at which a side retreats.
 *
 * A later Game build may fight otherwise in a way that no value tells. So a few of the Combats are fought again to find
 * out. Nothing here reads a browser.
 */
import {
  deepEqual,
  gdrsOfVariant,
  type GdrCatalog,
  type RulesVariant,
  type TacticalCombatResult,
} from '../../engine/index.ts';
import { agentsOf, enemiesAt, setupSeedOf } from '../teams.ts';
import { valuesReadWith } from '../values/values-read.ts';
import { rulesVariantOf, type Changes } from '../variants/variant.ts';
import type { StillCounts } from './comparing.ts';
import {
  seedOfCombat,
  type MatchUp,
  type MatchUpCombat,
  type MatchUpRun,
  type MatchUpTeam,
} from './match-up.ts';

const NOTHING_CHANGED: Changes = { values: {} };

/** Something that was fought, with the Variant with which it was. */
interface FoughtWith {
  readonly head: Pick<MatchUpRun['head'], 'variant'>;
}

/** The GDRs with the Variant that a run was fought with; null where this Game build has none of it any more. */
function gdrsOfRun({ head }: FoughtWith): GdrCatalog | null {
  const gdrs = gdrsOfVariant(rulesVariantOf(head.variant) ?? null);
  return gdrs.ok ? gdrs.value : null;
}

/**
 * Tells of each team of a run whether its Combats still count for the values that are tried, given with their GDRs. It does
 * the same for the teams of an Odds sample.
 */
export function countingWith(
  run: FoughtWith,
  tried: Changes | null,
  gdrs: GdrCatalog,
): (matchUp: Pick<MatchUp, 'site'>, team: Pick<MatchUpTeam, 'team'>) => StillCounts {
  const before = gdrsOfRun(run);
  if (before === null) {
    return () => ({ combats: false, quick: false });
  }
  const read = (kind: 'quick' | 'tactical') =>
    [run.head.variant ?? NOTHING_CHANGED, tried ?? NOTHING_CHANGED].map((changes) =>
      valuesReadWith(changes, kind, true),
    );
  const [tactical, quick] = [read('tactical'), read('quick')];
  /** Whom a team meets, and on which Combat map, before and now. */
  const sites = new Map(
    gdrs.missionSiteArchetypes.map((site) => {
      const sides = [before, gdrs].map((catalog) => {
        const same = catalog.missionSiteArchetypes.find(({ id }) => id === site.id) ?? site;
        return { map: same.combatMap, enemies: enemiesAt(same, catalog) };
      });
      return [site.id, { sides, isSame: JSON.stringify(sides[0]) === JSON.stringify(sides[1]) }] as const;
    }),
  );
  return ({ site }, { team }) => {
    const at = sites.get(site);
    const readsSame = (texts: readonly ReturnType<typeof valuesReadWith>[]): boolean => {
      const [was, now] = texts.map((textOf, place) => {
        const { map = '', enemies = [] } = at?.sides[place] ?? {};
        return textOf({ map, people: [...team, ...enemies] });
      });
      return was === now;
    };
    const isThere = at !== undefined && at.isSame;
    return { combats: isThere && readsSame(tactical), quick: isThere && readsSame(quick) };
  };
}

/**
 * A run that begins, with all Tactical combats of an earlier one that its own teams would fight the same way, so that only
 * the others are left to be fought. Both have the same seed, and this Game build fights as that of the earlier one did.
 */
export function takingOver(run: MatchUpRun, earlier: MatchUpRun, gdrs: GdrCatalog): MatchUpRun {
  const counts = countingWith(earlier, run.head.variant ?? null, gdrs);
  const theirs = earlier.matchUps.flatMap((matchUp) =>
    matchUp.teams
      .filter((team) => counts(matchUp, team).combats)
      .map(({ team, combats }) => ({ site: matchUp.site, team, combats })),
  );
  return {
    ...run,
    matchUps: run.matchUps.map((matchUp) => ({
      ...matchUp,
      teams: matchUp.teams.map((own) => ({
        ...own,
        combats:
          theirs
            .find(({ site, team }) => site === matchUp.site && deepEqual(team, own.team))
            ?.combats.slice(0, run.head.combats) ?? [],
      })),
    })),
  };
}

/* Another Game build */

/** At most so many Combats are fought again. */
const FOUGHT_AGAIN = 12;

/** A Tactical combat of a run that is fought again, and how it ended. */
interface FoughtAgain {
  readonly setupSeed: string;
  readonly was: MatchUpCombat;
}

/**
 * The Tactical combats that tell whether this Game build still fights like the one which fought a run: the shortest one for
 * each thing that everybody had, of those that were Won, since a Combat in which everything goes to its end tells the most.
 * Null where this Game build no longer has the Variant or a Mission site of the run.
 */
export function combatsToFightAgain(run: MatchUpRun): readonly FoughtAgain[] | null {
  const gdrs = gdrsOfRun(run);
  if (gdrs === null) {
    return null;
  }
  const rules: RulesVariant | null = rulesVariantOf(run.head.variant) ?? null;
  const all = run.matchUps
    .flatMap((matchUp) =>
      matchUp.teams.flatMap((team) =>
        team.combats.map((was, at) => ({
          matchUp,
          team,
          was,
          n: at + 1,
          things: team.shows.filter(({ by }) => by === 'all').map(({ kind, what }) => `${kind}.${what}`),
        })),
      ),
    )
    .filter(({ was, things }) => was.outcome === 'Won' && things.length > 0)
    .sort((a, b) => a.was.time - b.was.time);
  const things = [...new Set(all.flatMap((combat) => combat.things))];
  const chosen = new Set(
    things.flatMap((thing) => all.find((combat) => combat.things.includes(thing)) ?? []),
  );
  const again = [...chosen].slice(0, FOUGHT_AGAIN).map(({ matchUp, team, was, n }) => {
    const site = gdrs.missionSiteArchetypes.find(({ id }) => id === matchUp.site);
    return site === undefined
      ? null
      : {
          was,
          setupSeed: setupSeedOf(
            {
              map: site.combatMap,
              agents: agentsOf(team.team),
              enemies: enemiesAt(site, gdrs),
              seed: seedOfCombat(run.head, n),
            },
            rules,
          ),
        };
  });
  return again.includes(null) ? null : again.flatMap((combat) => combat ?? []);
}

/** Whether a Tactical combat that was fought again ended as it did in its run. */
export function endedAlike(
  { outcome, time, agents, enemies }: Pick<TacticalCombatResult, 'outcome' | 'time' | 'agents' | 'enemies'>,
  was: MatchUpCombat,
): boolean {
  const isLost = (side: TacticalCombatResult['agents'], { dead, incapacitated }: MatchUpCombat['agents']) =>
    side.filter(({ condition }) => condition === 'dead').length === dead &&
    side.filter(({ condition }) => condition === 'incapacitated').length === incapacitated;
  return (
    outcome === was.outcome && time === was.time && isLost(agents, was.agents) && isLost(enemies, was.enemies)
  );
}
