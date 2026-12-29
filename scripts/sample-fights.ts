/**
 * COMBAT, Combat rating: fights the Tactical combats of a sample of drawn Missions, headless and side by side, and keeps
 * what became of each in a file, from which `rating-fit.ts` measures the values of the Combat rating. In each fight a
 * drawn team attacks or defends a Mission site: how many Agents, how good they are in each of the twelve Attributes, how
 * tired they are, their Weapon, their Armor, and their Explosives are all drawn anew, so that one sample tells what each
 * of them is worth. In half of the fights the team is made of two parts that differ in all of these.
 *
 * Usage: npm run fights:sample -- --out <file> [options]
 *
 * - `--out <file>`: the file, one JSON object on each line, one line for each fight, in the order of the sample. Fights
 *   that it holds already are not fought again, so the sample grows run by run. It does not belong into the repository.
 * - `--sites raid_safehouse=100,raid_hq=8`: how many fights of the sample at which MissionSiteArchetypes; without a
 *   number, or without the option, as many as `--fights` says.
 * - `--fights 20`: how many fights at each Mission site.
 * - `--from 1000`: the place of the first fight at each Mission site, for a sample that shares none with another one.
 * - `--mode simultaneous`: the Combat mode.
 * - `--share 0.4,2.5`: between which shares of the Enemies' Combat rating that of the team is drawn. A fight tells most
 *   where its outcome is open, so draw the shares about the one at which half of the fights are Won.
 * - `--course`: keeps the course of each fight as well, i.e. what each side did in each Combat round; see
 *   `fight-course.ts`. `quick-fit.ts` reads it.
 * - `--quick`: fights Quick combats in place of Tactical combats, e.g. with `--again <file>` those of the same Missions.
 * - `--again <file>`: fights the Missions of that file once more in place of drawn ones, with the same teams and the
 *   same randomness, and tells how often both came out alike. It shows what a change of a rule, or a Variant, does to
 *   them. `--sites` and `--fights` then say how many of them, those of the lowest places first.
 * - `--variant <name or file>`: fights with a Variant in place of the game; `variant-file.ts` says how one is named. A file
 *   holds the fights of one Variant, or of the game.
 *
 * The same place of a Mission site in the sample is always the same fight as long as the Combat rating is the same,
 * however many are asked for.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { GdrCatalog } from '../src/gdr/index.ts';
import { ATTRIBUTES, COMBAT_MODES, type CombatMode } from '../src/engine/index.ts';
import type { Attributes } from '../src/engine/mechanics/tactical-combat/attributes.ts';
import { carryingCapacityOf } from '../src/engine/mechanics/tactical-combat/stats.ts';
import { must } from '../src/kernel/index.ts';
import {
  ratingsOf,
  type AlikeAgents,
  type MissionFightJob,
  type MissionFightResult,
} from './mission-fight-setup.ts';
import { FIGHT_THREADS, sideBySide } from './side-by-side.ts';
import { fightVariantNamed, gdrsWith } from './variant-file.ts';

/** One line of the file. */
export interface SampledFight extends MissionFightJob, MissionFightResult {
  /** Which fight of the sample at its Mission site it is. */
  readonly place: number;
}

/** The fights that a file of a sample holds; none when there is no such file. */
export const fightsIn = (file: string): SampledFight[] =>
  (existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [])
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as SampledFight);

/** Numbers from 0 to 1 that follow from a text alone (mulberry32 over a hash of it). */
function drawsOf(text: string): () => number {
  let state = 2_166_136_261;
  for (const letter of text) {
    state = Math.imul(state ^ letter.charCodeAt(0), 16_777_619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const EXPLOSIVES: readonly Readonly<Record<string, number>>[] = [
  {},
  {},
  { frag_grenade: 1 },
  { stun_grenade: 1 },
  { frag_grenade: 1, stun_grenade: 1 },
  { frag_grenade: 2 },
  { stun_grenade: 2 },
  { incendiary_grenade: 1 },
  { rocket: 1 },
  { c4_charge: 1 },
];
/** By how much a single Attribute lies above or below the level of its Agents at the most, in hundredths. */
const OFFSET_MOST = 250;
/** By how much the second part of a team is better or worse than the first at the most, in hundredths. */
const PART_OFFSET_MOST = 300;
/** The least level of a single Attribute, in hundredths. */
const LEAST_LEVEL = 50;
/** The most exhaustion of an Agent; half of the parts of teams are rested. */
const EXHAUSTION_MOST = 80;
/** How many Agents there are at the least and at the most, for each Enemy, before the Team limit cuts them. */
const AGENTS_PER_ENEMY = [0.5, 2] as const;
/** Between which levels the level of the team is looked for, and in which steps, in hundredths. */
const LEVELS = { least: 200, most: 1300, step: 10 } as const;

/** TSTRAIN, Load: what somebody with all of it carries, in hundredths of a kilogram. */
function loadOf(
  weapon: string,
  armorPoints: number,
  explosives: Readonly<Record<string, number>>,
  gdrs: GdrCatalog,
): number {
  const handling = must(
    gdrs.weaponHandlings.find((each) => each.weapon === weapon),
    `The Weapon handling of ${weapon}`,
  );
  return Object.entries(explosives).reduce(
    (sum, [id, count]) =>
      sum +
      count *
        must(
          gdrs.explosives.find((each) => each.id === id),
          id,
        ).weight,
    handling.weight + gdrs.tacticalStrainParameters.armorWeight * armorPoints,
  );
}

/** The team of one fight of the sample, whose Combat rating is a share of the Enemies' between two others. */
function drawTeam(
  site: string,
  place: number,
  [least, most]: readonly [number, number],
  gdrs: GdrCatalog,
): AlikeAgents[] {
  // Every Weapon of an Agent, the knife among them, which only an Agent without a better one has.
  const weapons = [...gdrs.weapons.values()].filter(
    ({ id, price }) => price !== null || id === gdrs.combatParameters.fallbackWeapon,
  );
  const armors = [...gdrs.armors.values()].sort((a, b) => a.armor - b.armor);
  const archetype = gdrs.missionSiteArchetypes.find(({ id }) => id === site);
  if (archetype === undefined) {
    throw new Error(`There is no MissionSiteArchetype ${site}.`);
  }
  const draw = drawsOf(`${site}:${place}`);
  const oneOf = <T>(all: readonly T[]): T => all[Math.floor(draw() * all.length)] as T;
  const between = (low: number, high: number): number => low * (high / low) ** draw();
  const either = (far: number): number => Math.round((2 * draw() - 1) * far);
  const enemies = archetype.enemies.reduce((sum, [, count]) => sum + count, 0);
  const fewest = AGENTS_PER_ENEMY[0] * enemies;
  const agents = Math.max(
    1,
    Math.round(
      between(fewest, Math.max(fewest, Math.min(archetype.teamLimit, AGENTS_PER_ENEMY[1] * enemies))),
    ),
  );
  const share = between(least, most);
  const second = draw() < 0.5 && agents > 1 ? 1 + Math.floor(draw() * (agents - 1)) : 0;
  const parts = [agents - second, second]
    .filter((count) => count > 0)
    .map((count, index) => ({
      agents: count,
      above: index === 0 ? 0 : either(PART_OFFSET_MOST),
      offsets: ATTRIBUTES.map((attribute) => [attribute, either(OFFSET_MOST)] as const),
      exhaustion: draw() < 0.5 ? 0 : Math.floor(draw() * (EXHAUSTION_MOST + 1)),
      weapon: oneOf(weapons).id,
      explosives: oneOf(EXPLOSIVES),
      heaviest: Math.floor(draw() * armors.length),
    }));
  // How good they are follows from the share, so that few and many, good and bad kit all come with open outcomes.
  for (let level = LEVELS.least; ; level += LEVELS.step) {
    const team = parts.map((part): AlikeAgents => {
      const own = Math.max(LEAST_LEVEL, level + part.above);
      const offsets = Object.fromEntries(
        part.offsets.map(([attribute, offset]) => [attribute, Math.max(LEAST_LEVEL - own, offset)]),
      ) as Attributes;
      const capacity = carryingCapacityOf(gdrs.tacticalStrainParameters, own + offsets.strength);
      // Nobody carries more than they carry with ease, as in the game.
      const armor =
        armors
          .slice(0, part.heaviest + 1)
          .findLast((each) => loadOf(part.weapon, each.armor, part.explosives, gdrs) <= capacity) ??
        must(armors[0], 'An Armor');
      return {
        agents: part.agents,
        level: own,
        offsets,
        exhaustion: part.exhaustion,
        weapon: part.weapon,
        armor: armor.id,
        explosives: part.explosives,
      };
    });
    const ratings = ratingsOf(site, team, gdrs);
    if (ratings.agents >= share * ratings.enemies || level >= LEVELS.most) {
      return team;
    }
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      sites: { type: 'string' },
      fights: { type: 'string', default: '20' },
      from: { type: 'string', default: '0' },
      mode: { type: 'string', default: 'simultaneous' },
      share: { type: 'string', default: '0.4,2.5' },
      again: { type: 'string' },
      course: { type: 'boolean', default: false },
      quick: { type: 'boolean', default: false },
      variant: { type: 'string' },
      folder: { type: 'string' },
    },
  });
  const mode = COMBAT_MODES.find((each) => each === values.mode) as CombatMode;
  const { out } = values;
  if (mode === undefined || out === undefined) {
    throw new Error('Name a file with --out, and one of the Combat modes with --mode.');
  }
  const variant = values.variant === undefined ? undefined : fightVariantNamed(values.variant, values.folder);
  const gdrs = gdrsWith(variant);
  const shares = values.share.split(',').map(Number) as [number, number];
  const from = Number(values.from);
  const asked = {
    ...(values.course ? { withCourse: true } : {}),
    ...(values.quick ? { quick: true } : {}),
    ...(variant === undefined ? {} : { variant }),
  };
  const wanted = (values.sites ?? gdrs.missionSiteArchetypes.map(({ id }) => id).join(','))
    .split(',')
    .map((each): [string, number] => {
      const [site, fights] = each.split('=') as [string, string | undefined];
      return [site, Number(fights ?? values.fights)];
    });
  const before = values.again === undefined ? null : fightsIn(values.again);
  const keyOf = (fight: Pick<SampledFight, 'site' | 'place' | 'mode'>): string =>
    `${fight.site}:${fight.place}:${fight.mode}`;
  const there = fightsIn(out);
  if (there.some((fight) => JSON.stringify(fight.variant) !== JSON.stringify(variant))) {
    throw new Error(`${out} holds fights with other values. Name another file with --out.`);
  }
  const held = new Set(there.map(keyOf));

  type Job = MissionFightJob & Pick<SampledFight, 'place'>;
  const jobsAt = (site: string, fights: number): Job[] =>
    before === null
      ? Array.from({ length: fights }, (_, index) => from + index)
          .filter((place) => !held.has(keyOf({ site, place, mode })))
          .map((place) => ({
            site,
            place,
            team: drawTeam(site, place, shares, gdrs),
            enemiesWithoutExplosives: false,
            mode,
            seed: String(place + 1),
            ...asked,
          }))
      : before
          .filter((fight) => fight.site === site && fight.mode === mode && fight.place >= from)
          .sort((a, b) => a.place - b.place)
          .slice(0, fights)
          .filter((fight) => !held.has(keyOf(fight)))
          .map(({ place, team, enemiesWithoutExplosives, seed }) => ({
            site,
            place,
            team,
            enemiesWithoutExplosives,
            mode,
            seed,
            ...asked,
          }));
  const jobs = wanted
    .flatMap(([site, fights]) =>
      // Every Mission site is served evenly, so that a run that is broken off leaves a sample of all of them.
      jobsAt(site, fights).map((job, index, all) => ({ job, turn: (index + 0.5) / all.length })),
    )
    .sort((a, b) => a.turn - b.turn)
    .map(({ job }) => job);
  const started = performance.now();
  let done = 0;
  await sideBySide<MissionFightResult>(
    new URL('./mission-fights-fight.ts', import.meta.url),
    jobs,
    (result, index) => {
      appendFileSync(out, `${JSON.stringify({ ...jobs[index], ...result })}\n`);
      done += 1;
      if (done % 50 === 0 || done === jobs.length) {
        console.log(
          `${done} of ${jobs.length} fights in ${((performance.now() - started) / 1000).toFixed(0)} s`,
        );
      }
    },
    FIGHT_THREADS,
  );

  if (before !== null) {
    const now = new Map(fightsIn(out).map((fight) => [keyOf(fight), fight]));
    const pairs = before.flatMap((old) => {
      const again = now.get(keyOf(old));
      return again === undefined ? [] : [{ old, again }];
    });
    const alike = pairs.filter(({ old, again }) => old.outcome === again.outcome).length;
    console.log(
      `${pairs.length} fights, ${alike} of them with the outcome they had before; on average before → now:`,
    );
    const compare = (what: string, of: (fight: SampledFight) => number): void => {
      const mean = (which: 'old' | 'again'): string =>
        `${((100 * pairs.reduce((sum, pair) => sum + of(pair[which]), 0)) / pairs.length).toFixed(1)}%`;
      console.log(`  ${what}: ${mean('old')} → ${mean('again')}`);
    };
    for (const outcome of ['Won', 'Retreated', 'Wiped'] as const) {
      compare(outcome, (fight) => Number(fight.outcome === outcome));
    }
    const sizeOf = ({ team }: SampledFight): number => team.reduce((sum, { agents }) => sum + agents, 0);
    compare('Agents dead', (fight) => fight.agents.dead / sizeOf(fight));
    compare('Agents Incapacitated', (fight) => fight.agents.incapacitated / sizeOf(fight));
  }
}
