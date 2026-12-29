/**
 * MISSION, Mission resolution: fights the Tactical combats of Missions many times over with made-up teams, headless and
 * side by side, and tells how they end. So one sees what a team can take on, e.g. whether a Combat rating of 120% of the
 * Enemies' is enough, and whether a Mission site is far harder than its Combat rating says.
 *
 * Usage: npm run missions:fight -- [options]
 *
 * - `--sites raid_safehouse,raid_hq`: the MissionSiteArchetypes by id, with commas; every one of them without it.
 * - `--agents 4,8`: how many Agents, with commas, for a team of each number; or `--rating 120,200`: as many Agents as
 *   bring the Combat rating of the team to so many percent of the Enemies', at most as many as the Team limit allows.
 * - `--missions 0,5`: how many Missions the Agents have survived, which gives their level; or `--level 4.5`.
 * - `--weapon rifle --armor ballistic_vest --explosives frag_grenade=1,stun_grenade=1`: what each of them carries; no
 *   Explosives without the last.
 * - `--enemies-without-explosives`: to see what those of the Enemies change.
 * - `--seeds 12`: how many fights of each kind.
 * - `--mode simultaneous`: the Combat mode.
 * - `--quick`: fights Quick combats in place of Tactical combats, thousands of them in seconds.
 * - `--variant <name or file>`: fights with a Variant in place of the game; `variant-file.ts` says how one is named.
 * - `--json <file>`: writes every fight to a file as well.
 *
 * Each line tells of the fights of one team at one Mission site: how many ended in each Combat outcome, the median of
 * how long they took in Time Units, how many of each side were dead at the end on average, with those Incapacitated
 * behind the plus sign, and the median of what one fight cost to compute, while others were computed beside it.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { COMBAT_MODES, TIME_UNIT, type CombatMode } from '../src/engine/index.ts';
import { levelAfterMissions } from '../src/engine/mechanics/tactical-combat/attributes.ts';
import type { Losses } from '../src/simulators/match-ups/match-up.ts';
import type { AlikeAgent, AlikeAgents } from '../src/simulators/teams.ts';
import { ratingsOf, type MissionFightJob, type MissionFightResult } from './mission-fight-setup.ts';
import { FIGHT_THREADS, sideBySide } from './side-by-side.ts';
import { fightVariantNamed, gdrsWith } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    sites: { type: 'string' },
    agents: { type: 'string' },
    rating: { type: 'string', default: '120' },
    missions: { type: 'string', default: '0' },
    level: { type: 'string' },
    weapon: { type: 'string', default: 'rifle' },
    armor: { type: 'string', default: 'padded_jacket' },
    explosives: { type: 'string', default: '' },
    'enemies-without-explosives': { type: 'boolean', default: false },
    seeds: { type: 'string', default: '12' },
    mode: { type: 'string', default: 'simultaneous' },
    quick: { type: 'boolean', default: false },
    variant: { type: 'string' },
    folder: { type: 'string' },
    json: { type: 'string' },
  },
});
const { quick } = values;
const numbers = (text: string): number[] => text.split(',').map(Number);

const variant = values.variant === undefined ? undefined : fightVariantNamed(values.variant, values.folder);
const gdrs = gdrsWith(variant);
const mode = COMBAT_MODES.find((each) => each === values.mode) as CombatMode;
const sites = gdrs.missionSiteArchetypes.filter(({ id }) => values.sites?.split(',').includes(id) ?? true);
const [weapon, armor] = [values.weapon, values.armor];
if (mode === undefined || sites.length === 0 || !gdrs.weapons.has(weapon) || !gdrs.armors.has(armor)) {
  throw new Error('There is no such Combat mode, MissionSiteArchetype, Weapon, or Armor.');
}
const explosives = Object.fromEntries(
  values.explosives
    .split(',')
    .filter((each) => each !== '')
    .map((each) => [each.split('=')[0], Number(each.split('=')[1] ?? 1)]),
);
const levels =
  values.level === undefined
    ? numbers(values.missions).map((missions) =>
        levelAfterMissions(gdrs.attributeParameters, gdrs.agentArchetype.level, missions),
      )
    : numbers(values.level).map((level) => Math.round(100 * level));

/** As few Agents as bring the Combat rating to a share of the Enemies', or the most that the Team limit allows. */
function agentsForRating(site: string, limit: number, share: number, alike: AlikeAgent): number {
  for (let agents = 1; agents < limit; agents += 1) {
    const ratings = ratingsOf(site, [{ ...alike, agents }], gdrs);
    if (100 * ratings.agents >= share * ratings.enemies) {
      return agents;
    }
  }
  return limit;
}

/** The fights of one team at one Mission site. */
interface Bout {
  readonly site: string;
  readonly team: AlikeAgents;
}
const bouts: Bout[] = sites.flatMap(({ id: site, teamLimit }) =>
  levels.flatMap((level) => {
    const alike = { level, weapon, armor, explosives };
    const sizes =
      values.agents === undefined
        ? numbers(values.rating).map((share) => agentsForRating(site, teamLimit, share, alike))
        : numbers(values.agents).map((agents) => Math.min(agents, teamLimit));
    return [...new Set(sizes)].map((agents) => ({ site, team: { ...alike, agents } }));
  }),
);
const seeds = Array.from({ length: Number(values.seeds) }, (_, place) => String(place + 1));
const enemiesWithoutExplosives = values['enemies-without-explosives'];
const jobs: MissionFightJob[] = bouts.flatMap(({ site, team }) =>
  seeds.map((seed) => ({
    site,
    team: [team],
    enemiesWithoutExplosives,
    mode,
    seed,
    quick,
    ...(variant === undefined ? {} : { variant }),
  })),
);

const median = (all: readonly number[]): number =>
  all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0;
const mean = (all: readonly number[]): number => all.reduce((sum, each) => sum + each, 0) / all.length;
const lossesText = (losses: readonly Losses[]): string =>
  `${mean(losses.map(({ dead }) => dead)).toFixed(1)}+${mean(losses.map(({ incapacitated }) => incapacitated)).toFixed(1)}`;

const started = performance.now();
const results: MissionFightResult[] = [];
await sideBySide<MissionFightResult>(
  new URL('./mission-fights-fight.ts', import.meta.url),
  jobs,
  (result) => {
    results.push(result);
    if (results.length % seeds.length !== 0) {
      return;
    }
    const { site, team } = bouts[results.length / seeds.length - 1] as Bout;
    const fights = results.slice(-seeds.length);
    const ratings = ratingsOf(site, [team], gdrs);
    const share = (outcome: MissionFightResult['outcome']): string =>
      `${fights.filter((fight) => fight.outcome === outcome).length} ${outcome}`;
    console.log(
      `${site}: ${team.agents} Agents of level ${(team.level / 100).toFixed(2)} against ` +
        `${gdrs.missionSiteArchetypes.find(({ id }) => id === site)?.enemies.reduce((sum, [, count]) => sum + count, 0)}, ` +
        `${Math.round((100 * ratings.agents) / ratings.enemies)}%: ` +
        `${share('Won')}, ${share('Retreated')}, ${share('Wiped')}; ` +
        `${(median(fights.map(({ time }) => time)) / TIME_UNIT).toFixed(0)} TU; ` +
        `Agents lost ${lossesText(fights.map(({ agents }) => agents))}, ` +
        `Enemies lost ${lossesText(fights.map(({ enemies }) => enemies))}; ` +
        (quick
          ? `${median(fights.map(({ took }) => took)).toFixed(1)} ms`
          : `${(median(fights.map(({ took }) => took)) / 1000).toFixed(1)} s`),
    );
  },
  FIGHT_THREADS,
);
console.log(`${jobs.length} fights in ${((performance.now() - started) / 1000).toFixed(0)} s`);
if (values.json !== undefined) {
  writeFileSync(
    values.json,
    `${JSON.stringify(
      jobs.map((job, place) => ({ ...job, ...results[place] })),
      null,
      1,
    )}\n`,
  );
}
