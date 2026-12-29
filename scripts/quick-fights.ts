/**
 * QCOMBAT, Measured from Tactical combats: fights the Missions of Match-up runs as Quick combats, many times each and on
 * several threads, for `quick-fit.ts` and `quick-compare.ts`. Both can do so with a Variant in place of the game.
 */
import type { GdrCatalog, QuickCombatGroundGdr, QuickCombatModelGdr } from '../src/gdr/index.ts';
import type { RulesVariant, Side } from '../src/engine/index.ts';
import {
  decodeTacticalSetupSeed,
  type TacticalSetupSeed,
} from '../src/engine/mechanics/tactical-combat/setup-seed.ts';
import {
  tacticalContentOf,
  type TacticalContent,
} from '../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import { foughtQuickly, type QuickBuild } from '../src/engine/mechanics/quick-combat/quick-combat.ts';
import { isRejection } from '../src/engine/result.ts';
import { addSums, noSums, type Sums, type WeaponSums } from './fight-sums.ts';
import type { MatchUpFight } from './match-up-files.ts';
import { setupSeedOfJob, type MissionFightJob } from './mission-fight-setup.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';

export const SIDES = ['agents', 'enemies'] as const satisfies readonly Side[];
export const OUTCOMES = ['Won', 'Retreated', 'Wiped'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** How many of the Quick combats of one Mission ended in one Combat outcome, and what became of both sides in them. */
interface Ended extends Record<Side, { dead: number; incapacitated: number }> {
  fights: number;
}
export type QuickOutcomes = { readonly index: number } & Readonly<Record<Outcome, Ended>>;
export const noOutcomes = (): Record<Outcome, Ended> =>
  Object.fromEntries(
    OUTCOMES.map((outcome) => [
      outcome,
      { fights: 0, agents: { dead: 0, incapacitated: 0 }, enemies: { dead: 0, incapacitated: 0 } },
    ]),
  ) as Record<Outcome, Ended>;

/** The sums of both sides at each Mission site. */
export type SitesSums = Record<string, Record<Side, Sums>>;

/** The values that a Quick combat is fought by. */
interface QuickNumbers {
  readonly model: QuickCombatModelGdr;
  readonly grounds: readonly QuickCombatGroundGdr[];
}

/** A Mission with its place among all that are fought, by which a thread knows it again. */
interface PlacedFight {
  readonly index: number;
  readonly fight: MissionFightJob;
}

export interface QuickFightsJob extends QuickNumbers {
  /** VARIANT: with whose values, beside those numbers; with those of the game where it is undefined. */
  readonly variant: RulesVariant | undefined;
  readonly fights: readonly PlacedFight[];
  readonly times: number;
  /** By which the seeds of one run differ from those of another. */
  readonly salt: number;
  readonly withCourse: boolean;
}

export interface QuickFightsResult {
  /** In the order of the fights. */
  readonly each: readonly QuickOutcomes[];
  /** What the courses come to, where they were asked for: by Mission site, and by Weapon. */
  readonly sums: SitesSums;
  readonly weapons: Readonly<Record<'both' | 'agents', Record<string, WeaponSums>>>;
}

interface QuickFights {
  readonly fight: (
    numbers: QuickNumbers,
    options: { readonly times: number; readonly salt?: number; readonly withCourse?: boolean },
  ) => Promise<QuickFightsResult>;
  readonly close: () => Promise<void>;
}

/** Opens the threads that fight the Missions of some Tactical combats as Quick combats, with a Variant or with the game. */
export function openQuickFights(
  fights: readonly MatchUpFight[],
  variant: RulesVariant | undefined,
): QuickFights {
  const threads = openThreads<QuickFightsResult>(
    new URL('./quick-fights-fight.ts', import.meta.url),
    FIGHT_THREADS,
  );
  const parts = 3 * FIGHT_THREADS;
  const placed = fights.map(({ site, team, seed }, index): PlacedFight => ({
    index,
    fight: { site, team, seed },
  }));
  return {
    fight: async ({ model, grounds }, { times, salt = 0, withCourse = false }) => {
      const results = await threads.run(
        Array.from({ length: parts }, (_, part): QuickFightsJob => ({
          variant,
          fights: placed.filter(({ index }) => index % parts === part),
          model,
          grounds,
          times,
          salt,
          withCourse,
        })),
      );
      const sums: SitesSums = {};
      const weapons: Record<'both' | 'agents', Record<string, WeaponSums>> = { both: {}, agents: {} };
      for (const result of results) {
        for (const [site, of] of Object.entries(result.sums)) {
          const held = (sums[site] ??= { agents: noSums(), enemies: noSums() });
          SIDES.forEach((side) => addSums(held[side], of[side]));
        }
        for (const name of ['both', 'agents'] as const) {
          for (const [weapon, of] of Object.entries(result.weapons[name])) {
            addSums((weapons[name][weapon] ??= { fires: 0, shot: 0, open: 0, able: 0 }), of);
          }
        }
      }
      return {
        each: results.flatMap(({ each }) => each).sort((a, b) => a.index - b.index),
        sums,
        weapons,
      };
    },
    close: threads.close,
  };
}

/** What a Quick combat by these values reads. */
export const quickBuildOf = ({ model, grounds }: QuickNumbers, content: TacticalContent): QuickBuild => ({
  content,
  model,
  grounds: new Map(grounds.map((ground) => [ground.combatMap, ground])),
});

/** What a Mission is fought from. */
export function setupOfFight(fight: MissionFightJob, gdrs: GdrCatalog): TacticalSetupSeed {
  const setup = decodeTacticalSetupSeed(setupSeedOfJob(fight, gdrs));
  if (isRejection(setup)) {
    throw new Error(setup.message);
  }
  return setup;
}

/**
 * How long each of `times` Quick combats of a Mission takes to compute, in milliseconds, after as many more of them that
 * only warm the code up. It means something only while nothing else runs.
 */
export function timesOf(
  fight: MissionFightJob,
  numbers: QuickNumbers,
  gdrs: GdrCatalog,
  times: number,
): number[] {
  const build = quickBuildOf(numbers, tacticalContentOf(gdrs));
  const setup = setupOfFight(fight, gdrs);
  return Array.from({ length: 2 * times }, (_, time) => {
    const began = performance.now();
    foughtQuickly(build, { ...setup, seed: `${setup.seed}:${time}` });
    return performance.now() - began;
  }).slice(times);
}

/** The chance to win that so many Quick combats foretell, kept off 0 and 1 by half a fight. */
export const chanceOf = ({ Won }: QuickOutcomes, times: number): number => (Won.fights + 0.5) / (times + 1);

/** The mean log loss of foretold chances: 0.69 is a guess, and less is better. */
export const lossOf = (
  fights: readonly Pick<MatchUpFight, 'outcome'>[],
  chances: readonly number[],
): number =>
  fights.reduce(
    (sum, { outcome }, index) =>
      sum - Math.log(outcome === 'Won' ? (chances[index] as number) : 1 - (chances[index] as number)),
    0,
  ) / fights.length;
