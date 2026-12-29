/**
 * ODDS, Odds sample: the Tactical combats of an Odds sample as the commands fight them, and as those read them that find the
 * numbers of the Odds model and check them.
 */
import { must } from '../src/kernel/index.ts';
import type { GdrCatalog } from '../src/gdr/index.ts';
import type { RatedPerson } from '../src/engine/mechanics/combat/combat-rating.ts';
import { countingWith } from '../src/simulators/match-ups/still-counts.ts';
import { oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { seedOfDraw, type OddsSample, type SampleFight } from '../src/simulators/odds-sample/odds-sample.ts';
import { personOf } from '../src/simulators/teams.ts';
import { rulesVariantOf, type Changes } from '../src/simulators/variants/variant.ts';
import type { MissionFightJob } from './mission-fight-setup.ts';

/** The Tactical combat of a team of an Odds sample: the same whenever a Game build fights it. */
export function missionFightOf(
  head: Pick<OddsSample['head'], 'seed' | 'variant'>,
  { site, team, draw }: SampleFight,
): MissionFightJob {
  const variant = rulesVariantOf(head.variant);
  return {
    site,
    team,
    seed: seedOfDraw(head, draw),
    withRounds: true,
    ...(variant === undefined ? {} : { variant }),
  };
}

/**
 * The fights that tell whether another Game build fights like the one that fought a sample: the shortest one at each Mission
 * site and with each Item, of those that were Won, since a Combat in which everything goes to its end tells the most.
 */
export function fightsToFightAgain({ fights }: Pick<OddsSample, 'fights'>): readonly OddsFight['of'][] {
  const won = fights
    .flatMap((fight) => {
      const { combat } = fight;
      return combat?.outcome === 'Won' ? [{ ...fight, combat }] : [];
    })
    .sort((a, b) => a.combat.time - b.combat.time);
  const seen = new Set<string>();
  return won.filter(({ site, team }) => {
    const things = [
      site,
      ...team.flatMap(({ weapon, armor, explosives }) => [weapon, armor, ...Object.keys(explosives)]),
    ];
    const isNew = things.some((thing) => !seen.has(thing));
    things.forEach((thing) => seen.add(thing));
    return isNew;
  });
}

/** Some Agents of a team who are alike. */
interface AlikePersons {
  readonly count: number;
  readonly person: RatedPerson;
}

/** A Tactical combat that has been fought, as the Odds model sees it. */
export interface OddsFight {
  readonly of: SampleFight & { readonly combat: NonNullable<SampleFight['combat']> };
  readonly team: readonly AlikePersons[];
  readonly won: boolean;
}

/** ODDS, When it has to learn anew: the fights of an Odds sample that would go the same way with the values that are tried. */
export function fightsThatCount(
  sample: Pick<OddsSample, 'head' | 'fights'>,
  tried: Changes | null,
  gdrs: GdrCatalog,
): readonly SampleFight[] {
  const counts = countingWith(sample, tried, gdrs);
  return sample.fights.filter((fight) => counts(fight, fight).combats);
}

/**
 * ODDS, Fights to learn from and fights to test by: the part of an Odds sample by which the Odds model of the game is
 * tested; undefined, i.e. all of it, where it learned from another one.
 */
export const partToTestBy = (
  { head }: Pick<OddsSample, 'head'>,
  { oddsModel }: Pick<GdrCatalog, 'oddsModel'>,
): SampleFight['part'] | undefined =>
  oddsSampleName(head.id) === oddsModel.learnedFrom ? 'test' : undefined;

/** The Tactical combats of an Odds sample that have been fought, those of one part where it is named. */
export const oddsFightsOf = (
  { fights }: Pick<OddsSample, 'fights'>,
  gdrs: GdrCatalog,
  part?: SampleFight['part'],
): readonly OddsFight[] =>
  fights.flatMap((fight): readonly OddsFight[] => {
    const { combat } = fight;
    return combat === null || (part !== undefined && fight.part !== part)
      ? []
      : [
          {
            of: { ...fight, combat },
            won: combat.outcome === 'Won',
            team: fight.team.map(({ agents, ...alike }) => {
              const person = personOf(alike, gdrs);
              return {
                count: agents,
                person: {
                  ...person,
                  armorPoints: must(gdrs.armors.get(person.armor), `Armor ${person.armor}`).armor,
                },
              };
            }),
          },
        ];
  });
