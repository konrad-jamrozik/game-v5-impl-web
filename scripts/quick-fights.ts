/**
 * QCOMBAT, Measured from Tactical combats: fights the Missions of samples as Quick combats, many times each and on
 * several threads, for `quick-fit.ts` and `quick-compare.ts`. Both can also try other values than those of the Game
 * build, given as `--set <name>=<value>,…`.
 */
import type { GdrCatalog, QuickCombatGroundGdr, QuickCombatModelGdr } from '../src/gdr/index.ts';
import type { Side } from '../src/engine/index.ts';
import {
  decodeTacticalSetupSeed,
  type TacticalSetupSeed,
} from '../src/engine/mechanics/combat-v2/setup-seed.ts';
import {
  tacticalContentOf,
  type TacticalContent,
} from '../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { foughtQuickly, type QuickBuild } from '../src/engine/mechanics/quick-combat/quick-combat.ts';
import { isRejection } from '../src/engine/result.ts';
import { addSums, noSums, type Sums, type WeaponSums } from './fight-sums.ts';
import { setupSeedOfJob } from './mission-fight-setup.ts';
import { fightsIn, type SampledFight } from './sample-fights.ts';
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
export interface QuickNumbers {
  readonly model: QuickCombatModelGdr;
  readonly grounds: readonly QuickCombatGroundGdr[];
}

export interface QuickFightsJob extends QuickNumbers {
  readonly files: readonly string[];
  /** How many fights of each file. */
  readonly counts: readonly number[];
  readonly times: number;
  /** By which the seeds of one run differ from those of another. */
  readonly salt: number;
  readonly part: number;
  readonly parts: number;
  readonly withCourse: boolean;
}

export interface QuickFightsResult {
  /** In the order of the fights of the samples. */
  readonly each: readonly QuickOutcomes[];
  /** What the courses come to, where they were asked for: by Mission site, and by Weapon. */
  readonly sums: SitesSums;
  readonly weapons: Readonly<Record<'both' | 'agents', Record<string, WeaponSums>>>;
}

export interface QuickFights {
  /** The Tactical combats of the samples. */
  readonly fights: readonly SampledFight[];
  readonly fight: (
    numbers: QuickNumbers,
    options: { readonly times: number; readonly salt?: number; readonly withCourse?: boolean },
  ) => Promise<QuickFightsResult>;
  readonly close: () => Promise<void>;
}

/** Reads samples and opens the threads that fight them as Quick combats. */
export function openQuickFights(files: readonly string[]): QuickFights {
  const lots = files.map(fightsIn);
  const threads = openThreads<QuickFightsResult>(
    new URL('./quick-fights-fight.ts', import.meta.url),
    FIGHT_THREADS,
  );
  const counts = lots.map(({ length }) => length);
  return {
    fights: lots.flat(),
    fight: async ({ model, grounds }, { times, salt = 0, withCourse = false }) => {
      const parts = 3 * FIGHT_THREADS;
      const results = await threads.run(
        Array.from({ length: parts }, (_, part): QuickFightsJob => ({
          files,
          counts,
          model,
          grounds,
          times,
          salt,
          part,
          parts,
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

/** What a Mission of a sample is fought from. */
export function setupOfFight(fight: SampledFight, gdrs: GdrCatalog): TacticalSetupSeed {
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
  fight: SampledFight,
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
  fights: readonly Pick<SampledFight, 'outcome'>[],
  chances: readonly number[],
): number =>
  fights.reduce(
    (sum, { outcome }, index) =>
      sum - Math.log(outcome === 'Won' ? (chances[index] as number) : 1 - (chances[index] as number)),
    0,
  ) / fights.length;

/** Some values open to be changed. */
export type Open<T> = { -readonly [K in keyof T]: T[K] extends object ? Open<T[K]> : T[K] };

/** The `path` of a value of the QuickCombatModel, e.g. `luck` or `boldness.agents`, as the code names it. */
export function valueAt(model: QuickCombatModelGdr, path: string): number {
  const [name, side] = path.split('.') as [string, string | undefined];
  const held = (model as unknown as Record<string, number | Record<string, number> | undefined>)[name];
  const value = side === undefined ? held : (held as Record<string, number> | undefined)?.[side];
  if (typeof value !== 'number') {
    throw new Error(`The QuickCombatModel have no value ${path}; name it as src/gdr/types.ts does.`);
  }
  return value;
}
/** The same QuickCombatModel with another value there. */
export function withValue(model: QuickCombatModelGdr, path: string, value: number): QuickCombatModelGdr {
  valueAt(model, path);
  const [name, side] = path.split('.') as [keyof QuickCombatModelGdr, string | undefined];
  return { ...model, [name]: side === undefined ? value : { ...(model[name] as object), [side]: value } };
}
/** The QuickCombatModel with the values of `--set`, e.g. `luck=0,boldness.agents=0.2`. */
export const withSet = (model: QuickCombatModelGdr, set: string | undefined): QuickCombatModelGdr =>
  (set ?? '')
    .split(',')
    .filter((each) => each !== '')
    .reduce((held, each) => {
      const [path, value] = each.split('=') as [string, string];
      return withValue(held, path, Number(value));
    }, model);
