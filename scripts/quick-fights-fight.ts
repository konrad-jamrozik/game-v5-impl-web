/**
 * QCOMBAT, Measured from Tactical combats: the worker thread that `quick-fights.ts` hands a part of a sample to. It
 * fights each Mission of its part as a Quick combat, as often as asked for, and tells what became of them.
 */
import type { GdrCatalog } from '../src/gdr/index.ts';
import type { RulesVariant } from '../src/engine/index.ts';
import type { TacticalSetupSeed } from '../src/engine/mechanics/tactical-combat/setup-seed.ts';
import {
  tacticalContentOf,
  type TacticalContent,
} from '../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type { CombatantResult } from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import { foughtQuickly } from '../src/engine/mechanics/quick-combat/quick-combat.ts';
import { isRejection } from '../src/engine/result.ts';
import { courseOfQuickCombat } from './fight-course.ts';
import { addSums, noSums, sumsOf, weaponSumsOf, type CoursedFight, type WeaponSums } from './fight-sums.ts';
import { kindsOf } from './mission-fight-setup.ts';
import {
  SIDES,
  noOutcomes,
  quickBuildOf,
  setupOfFight,
  type QuickFightsJob,
  type QuickFightsResult,
  type QuickOutcomes,
  type SitesSums,
} from './quick-fights.ts';
import { fightsIn, type SampledFight } from './sample-fights.ts';
import { serveJobs } from './side-by-side.ts';
import { gdrsWith } from './variant-file.ts';

/** With what this thread fights: a command has all of its fights fought with the same Variant, or with the game. */
let own: { readonly gdrs: GdrCatalog; readonly content: TacticalContent } | null = null;
function valuesWith(variant: RulesVariant | undefined): NonNullable<typeof own> {
  if (own === null) {
    const gdrs = gdrsWith(variant);
    own = { gdrs, content: tacticalContentOf(gdrs) };
  }
  return own;
}

/** The fights of the samples, read once, and what each of them is fought from, formed once. */
const samples = new Map<string, readonly SampledFight[]>();
const setups = new WeakMap<SampledFight, TacticalSetupSeed>();
const setupOf = (fight: SampledFight, gdrs: GdrCatalog): TacticalSetupSeed => {
  let setup = setups.get(fight);
  if (setup === undefined) {
    setup = setupOfFight(fight, gdrs);
    setups.set(fight, setup);
  }
  return setup;
};
const countOf = (side: readonly CombatantResult[], condition: string): number =>
  side.filter((each) => each.condition === condition).length;

serveJobs(
  ({
    variant,
    files,
    counts,
    model,
    grounds,
    times,
    salt,
    part,
    parts,
    withCourse,
  }: QuickFightsJob): QuickFightsResult => {
    const key = JSON.stringify([files, counts]);
    let fights = samples.get(key);
    if (fights === undefined) {
      // A sample may still grow while it is read, so only as many are taken as the main thread has read.
      fights = files.flatMap((file, index) => fightsIn(file).slice(0, counts[index]));
      samples.set(key, fights);
    }
    const { gdrs, content } = valuesWith(variant);
    const build = quickBuildOf({ model, grounds }, content);
    const each: QuickOutcomes[] = [];
    const sums: SitesSums = {};
    const weapons: Record<'both' | 'agents', Record<string, WeaponSums>> = { both: {}, agents: {} };
    fights.forEach((fight, index) => {
      if (index % parts !== part) {
        return;
      }
      const setup = setupOf(fight, gdrs);
      const kindOf = kindsOf(fight, gdrs);
      const outcomes = noOutcomes();
      for (let time = 0; time < times; time += 1) {
        const fought = foughtQuickly(build, { ...setup, seed: `${setup.seed}:${salt + time}` }, withCourse);
        if (isRejection(fought)) {
          throw new Error(fought.message);
        }
        const { result, record } = fought;
        const lost = {
          agents: {
            dead: countOf(result.agents, 'dead'),
            incapacitated: countOf(result.agents, 'incapacitated'),
          },
          enemies: {
            dead: countOf(result.enemies, 'dead'),
            incapacitated: countOf(result.enemies, 'incapacitated'),
          },
        };
        const held = outcomes[result.outcome];
        held.fights += 1;
        for (const side of SIDES) {
          held[side].dead += lost[side].dead;
          held[side].incapacitated += lost[side].incapacitated;
        }
        if (withCourse) {
          const coursed: CoursedFight = {
            site: fight.site,
            team: fight.team,
            outcome: result.outcome,
            ...lost,
            course: courseOfQuickCombat(record, result, kindOf),
          };
          const ofSite = (sums[fight.site] ??= { agents: noSums(), enemies: noSums() });
          for (const side of SIDES) {
            addSums(ofSite[side], sumsOf(coursed, side, gdrs));
          }
          for (const [name, only] of [
            ['both', null],
            ['agents', 'agents'],
          ] as const) {
            for (const [weapon, of] of weaponSumsOf(coursed, gdrs, only)) {
              addSums((weapons[name][weapon] ??= { fires: 0, shot: 0, open: 0, able: 0 }), of);
            }
          }
        }
      }
      each.push({ index, ...outcomes });
    });
    return { each, sums, weapons };
  },
);
