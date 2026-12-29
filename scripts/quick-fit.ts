/**
 * QCOMBAT, Measured from Tactical combats: takes the values of the QuickCombatModel and of every QuickCombatGround
 * from the Tactical combats of Match-up runs, and writes both files.
 *
 * Usage: npm run quick:fit -- [name]... [options]
 *
 * - `[name]...`: the Match-up runs, e.g. `m-k3f9`, all of them fought with `--course`; by default the one that was begun
 *   last.
 * - `--out <folder>`: where `quick_combat_model.yaml` and `quick_combat_grounds.yaml` are written, e.g.
 *   `../game-v5/content/quick-combat`. Without it nothing is written, and only what came of it is told.
 * - `--variant <name or file>`: starts from the values of a Variant in place of those of the game, and fights with them;
 *   `variant-file.ts` says how one is named.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 * - `--search 1`: how many times it then goes through the values that no count of a course gives, tries each a step
 *   higher and a step lower, and keeps what foretells the outcomes better. One time takes some ten minutes.
 * - `--steps 9 --times 3`: how often the values are corrected, and how often each Mission is fought for it.
 *
 * It fights the Missions of the runs as Quick combats and lays what both sides did beside what they did in the Tactical
 * combats. Then it corrects each value by how far the count that belongs to it is off, e.g. the odds of finding
 * a place to shoot from by how many of a side shoot in a Combat round, and starts again:
 *
 * - Of each Combat map: how far off the sides shoot, how often somebody has cover, how many shoot, how often the Agents
 *   shoot first, and how long a retreat takes. One number more, the edge of a Combat map, moves the odds of the two
 *   sides apart until the Agents win as often as in the Tactical combats there. It is written into these odds.
 * - Of each Weapon: how often somebody with it shoots, how many Fires they make, and with which Spread.
 * - Of all: how much Ducking, how many Unnerved, how many Explosives, what a Blast and its flames do, and how much
 *   exhaustion there is.
 *
 * What no count gives it leaves alone, unless `--search` asks for it. It ends with how both kinds of fight compare;
 * `quick-compare.ts` tells more, best with fights that were not used here.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { QuickCombatGroundGdr, QuickCombatModelGdr } from '../src/gdr/index.ts';
import type { Side } from '../src/engine/index.ts';
import { must } from '../src/kernel/index.ts';
import {
  RATES,
  addSums,
  noSums,
  otherSide,
  sumsOf,
  weaponSumsOf,
  type CoursedFight,
  type Rate,
  type Sums,
  type WeaponSums,
} from './fight-sums.ts';
import { fightsOfRuns } from './match-up-files.ts';
import { SIDES, chanceOf, lossOf, openQuickFights, type QuickFightsResult } from './quick-fights.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { fightVariantNamed, gdrsWith } from './variant-file.ts';

const { values: options, positionals: names } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    variant: { type: 'string' },
    folder: { type: 'string' },
    search: { type: 'string', default: '0' },
    steps: { type: 'string', default: '9' },
    times: { type: 'string', default: '3' },
  },
});
const variant =
  options.variant === undefined ? undefined : fightVariantNamed(options.variant, options.folder);
const gdrs = gdrsWith(variant);
const fights = fightsOfRuns(names, recordingsFolder(options.folder));
if (fights.length === 0 || fights.some(({ course }) => course === undefined)) {
  throw new Error('Name Match-up runs whose Tactical combats were all fought with --course.');
}
const quick = openQuickFights(fights, variant);

/** Some values open to be changed. */
type Open<T> = { -readonly [K in keyof T]: T[K] extends object ? Open<T[K]> : T[K] };

/** The `path` of a value of the QuickCombatModel, e.g. `luck` or `boldness.agents`, as the code names it. */
function valueAt(held: QuickCombatModelGdr, path: string): number {
  const [name, side] = path.split('.') as [keyof QuickCombatModelGdr, string | undefined];
  const own = held[name] as number | Readonly<Record<string, number>>;
  return typeof own === 'number' ? own : must(own[side ?? ''], path);
}
/** The same QuickCombatModel with another value there. */
function withValue(held: QuickCombatModelGdr, path: string, value: number): QuickCombatModelGdr {
  const [name, side] = path.split('.') as [keyof QuickCombatModelGdr, string | undefined];
  return { ...held, [name]: side === undefined ? value : { ...(held[name] as object), [side]: value } };
}

/** The values as they are corrected; each Combat map is kept by its Mission site. */
let model: Open<QuickCombatModelGdr> = structuredClone(gdrs.quickCombatModel);
const siteIds = [...new Set(fights.map(({ site }) => site))];
const mapOf = (site: string): string =>
  must(
    gdrs.missionSiteArchetypes.find(({ id }) => id === site),
    site,
  ).combatMap;
const grounds = new Map<string, Open<QuickCombatGroundGdr>>(
  [...gdrs.quickCombatGrounds.values()].map((ground) => [ground.combatMap, structuredClone(ground)]),
);
const groundOf = (site: string): Open<QuickCombatGroundGdr> =>
  must(grounds.get(mapOf(site)), `The ground of ${site}`);
const numbers = () => ({ model, grounds: [...grounds.values()] });

/** What the Tactical combats come to: at each Mission site, over all of them, and by Weapon. */
const coursed = fights as readonly CoursedFight[];
const atSites = new Map(
  siteIds.map((site) => {
    const held = { agents: noSums(), enemies: noSums() };
    for (const fight of coursed.filter((each) => each.site === site)) {
      SIDES.forEach((side) => addSums(held[side], sumsOf(fight, side, gdrs)));
    }
    return [site, held] as const;
  }),
);
const added = (all: readonly Sums[]): Sums => {
  const sums = noSums();
  all.forEach((each) => addSums(sums, each));
  return sums;
};
const overSites = (of: (site: string) => Record<Side, Sums>): Record<Side, Sums> => ({
  agents: added(siteIds.map((site) => of(site).agents)),
  enemies: added(siteIds.map((site) => of(site).enemies)),
});
const wanted = overSites((site) => must(atSites.get(site), site));
const wantedWeapons = { both: new Map<string, WeaponSums>(), agents: new Map<string, WeaponSums>() };
for (const fight of coursed) {
  for (const [name, only] of [
    ['both', null],
    ['agents', 'agents'],
  ] as const) {
    for (const [weapon, of] of weaponSumsOf(fight, gdrs, only)) {
      const held = wantedWeapons[name].get(weapon) ?? { fires: 0, shot: 0, open: 0, able: 0 };
      wantedWeapons[name].set(weapon, held);
      addSums(held, of);
    }
  }
}

const within = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));
/** A value once it is moved toward where the count that it raises would be as it should; `power` is how boldly. */
const toward = (value: number, should: number, is: number, power = 0.7): number =>
  should > 0 && is > 0 ? value * within((should / is) ** power, 0.5, 2) : value;
const oddsOf = (share: number): number => share / (1 - share);

/** How far the odds of the two sides are moved apart on each Combat map, as a logarithm: above 0 for the Agents. */
const edges = new Map(siteIds.map((site) => [site, 0]));
const EDGE_MOST = 1.5;
/** By how much a whole edge moves the logit of winning, about: what a step is measured by. */
const EDGE_WEIGHT = 3;
const ROOM_MOST = 30;
const RETREAT_ROUNDS = { least: 0.5, most: 12, usual: 4 } as const;

// Who shoots first is counted once and for all.
for (const site of siteIds) {
  const here = coursed.filter((fight) => fight.site === site);
  const agentsFirst = here.filter(
    ({ course }) => (course.firstFire.agents ?? Infinity) < (course.firstFire.enemies ?? Infinity),
  ).length;
  groundOf(site).first = (agentsFirst + 1) / (here.length + 2);
}

/** Corrects every value that a count belongs to, after the Missions were fought as Quick combats. */
function correct({ sums, weapons }: QuickFightsResult): void {
  for (const site of siteIds) {
    const ground = groundOf(site);
    const should = must(atSites.get(site), site);
    const is = must(sums[site], site);
    for (const side of SIDES) {
      const edge = Math.exp((side === 'agents' ? 1 : -1) * must(edges.get(site), site));
      ground.room[side] = within(
        toward(
          ground.room[side],
          edge * oddsOf(RATES.shooting.of(should[side])),
          oddsOf(RATES.shooting.of(is[side])),
        ),
        0.02,
        ROOM_MOST,
      );
      const hidden = RATES.seen.of(is[side]) - RATES.seen.of(should[side]);
      const target = otherSide(side);
      ground.cover[target] = within(ground.cover[target] + (0.7 * hidden) / (1 - model.coverShare), 0, 1);
    }
    const distanceOf = (of: Record<Side, Sums>): number =>
      (of.agents.distance + of.enemies.distance) / (of.agents.fires + of.enemies.fires);
    ground.distance = toward(ground.distance, distanceOf(should), distanceOf(is));
  }

  let often = 0;
  let able = 0;
  for (const [weapon, should] of wantedWeapons.both) {
    const own = model.weapons[weapon];
    const is = weapons.both[weapon];
    if (own === undefined || is === undefined || is.fires === 0 || should.fires === 0) {
      continue;
    }
    own.fires = toward(own.fires, should.fires / should.shot, is.fires / is.shot);
    own.spread = toward(own.spread, is.open / is.fires, should.open / should.fires, 0.5);
    // Only the Agents tell how often somebody with a Weapon shoots: each Enemy has the one that goes with their level.
    const byAgents = wantedWeapons.agents.get(weapon);
    const byQuickAgents = weapons.agents[weapon];
    if (byAgents !== undefined && byQuickAgents !== undefined) {
      own.often = toward(own.often, byAgents.shot / byAgents.able, byQuickAgents.shot / byQuickAgents.able);
    }
    often += own.often * should.able;
    able += should.able;
  }
  for (const own of Object.values(model.weapons)) {
    own.often /= often / able;
  }

  const now = overSites((site) => must(sums[site], site));
  const ratio = (rate: Rate, power: number): number =>
    toward(1, RATES[rate].of(added(Object.values(wanted))), RATES[rate].of(added(Object.values(now))), power);
  model.pressure *= ratio('ducking', 0.5);
  model.witnessShare = Math.min(1, model.witnessShare * ratio('unnerved', 0.4));
  model.explosiveUse = Math.min(1, model.explosiveUse * ratio('releases', 0.7));
  model.exhaustion *= ratio('exhaustion', 0.7);
  model.burns *= ratio('burnHarm', 0.7);
  const blast = ratio('blastStun', 0.7);
  model.blastLeast *= blast;
  model.blastMost *= blast;
  for (const side of SIDES) {
    // Whoever is meant is nearly always hurt, so only the others tell how many stand near.
    const others = (of: Record<Side, Sums>): number => Math.max(0.01, RATES.hurt.of(of[side]) - 0.9);
    const near = model.blastNeighbours;
    near[otherSide(side)] = Math.max(0.001, toward(near[otherSide(side)], others(wanted), others(now)));
  }
}

/** Corrects the edge of each Combat map and how long a retreat takes there by how the fights ended. */
function correctByOutcomes({ each }: QuickFightsResult, times: number): void {
  for (const site of siteIds) {
    const here = each.filter(({ index }) => fights[index]?.site === site);
    const share = (outcome: 'Won' | 'Retreated' | 'Wiped'): number =>
      here.filter(({ index }) => fights[index]?.outcome === outcome).length;
    const chances = here.map((one) => chanceOf(one, times));
    const foretold = chances.reduce((sum, chance) => sum + chance, 0);
    const slope = EDGE_WEIGHT * chances.reduce((sum, chance) => sum + chance * (1 - chance), 0);
    // A pull toward no edge, worth a few fights, for a Combat map with few of them.
    const edge = must(edges.get(site), site);
    edges.set(
      site,
      within(edge + (0.6 * (share('Won') - foretold - edge)) / (slope + 1), -EDGE_MOST, EDGE_MOST),
    );
    const ground = groundOf(site);
    const quickly = (outcome: 'Retreated' | 'Wiped'): number =>
      here.reduce((sum, one) => sum + one[outcome].fights, 0) / times;
    const should = (share('Wiped') + 0.5) / (share('Retreated') + 0.5);
    const is = (quickly('Wiped') + 0.5) / (quickly('Retreated') + 0.5);
    ground.retreatRounds = within(
      toward(ground.retreatRounds, should, is, 0.4) * (RETREAT_ROUNDS.usual / ground.retreatRounds) ** 0.05,
      RETREAT_ROUNDS.least,
      RETREAT_ROUNDS.most,
    );
  }
}

/** The values that no count gives, each with the step by which the search tries it and its bounds. */
const SEARCHED: readonly { path: string; step: number; least: number; most: number }[] = [
  { path: 'boldness.agents', step: 0.06, least: 0, most: 0.8 },
  { path: 'boldness.enemies', step: 0.08, least: 0, most: 0.8 },
  { path: 'alertness', step: 0.05, least: 0, most: 0.6 },
  { path: 'reflexesExponent', step: 0.2, least: 0, most: 1.5 },
  { path: 'crowdingExponent.agents', step: 0.2, least: 0, most: 1.6 },
  { path: 'crowdingExponent.enemies', step: 0.2, least: 0, most: 1.6 },
  { path: 'opponentsExponent.agents', step: 0.2, least: 0, most: 1.6 },
  { path: 'opponentsExponent.enemies', step: 0.2, least: 0, most: 1.6 },
  { path: 'drawnFireExponent', step: 0.2, least: 0, most: 1 },
  { path: 'luck', step: 0.15, least: 0, most: 1.2 },
  { path: 'vanguard', step: 1, least: 1, most: 20 },
  { path: 'distanceSpread', step: 0.12, least: 0.1, most: 1 },
  { path: 'coverShare', step: 0.08, least: 0.05, most: 0.8 },
  { path: 'strikeReach', step: 0.02, least: 0, most: 0.4 },
];
/** By how much the loss has to fall for a value to be kept: less is chance. */
const LEAST_GAIN = 0.0012;

/** The loss of the foretold chances once each Mission site's own bias is taken off, which the edge will take off. */
function lossWithoutBias(chances: readonly number[]): number {
  const logits = chances.map((chance) => Math.log(oddsOf(chance)));
  const shifted = [...chances];
  for (const site of siteIds) {
    const here = fights.flatMap((fight, index) => (fight.site === site ? [index] : []));
    let shift = 0;
    for (let step = 0; step < 12; step += 1) {
      let gradient = -0.5 * shift;
      let slope = 0.5;
      for (const index of here) {
        const chance = 1 / (1 + Math.exp(-((logits[index] as number) + shift)));
        gradient += Number(fights[index]?.outcome === 'Won') - chance;
        slope += chance * (1 - chance);
      }
      shift += gradient / slope;
    }
    here.forEach((index) => (shifted[index] = 1 / (1 + Math.exp(-((logits[index] as number) + shift)))));
  }
  return lossOf(fights, shifted);
}
const SEARCH_TIMES = 16;
async function search(): Promise<void> {
  const lossNow = async (): Promise<number> => {
    const { each } = await quick.fight(numbers(), { times: SEARCH_TIMES });
    return lossWithoutBias(each.map((one) => chanceOf(one, SEARCH_TIMES)));
  };
  let best = await lossNow();
  for (const { path, step, least, most } of SEARCHED) {
    const was = valueAt(model, path);
    const held = model;
    for (const value of [was + step, was - step].map((each) => within(each, least, most))) {
      model = structuredClone(withValue(held, path, value));
      const loss = value === was ? Infinity : await lossNow();
      if (loss < best - LEAST_GAIN) {
        console.log(
          `  ${path} ${was.toFixed(3)} → ${value.toFixed(3)}: loss ${best.toFixed(4)} → ${loss.toFixed(4)}`,
        );
        best = loss;
        break;
      }
      model = held;
    }
  }
}

const COUNTED = { times: Number(options.times), byOutcomes: 12 } as const;
async function fit(steps: number, salt: number): Promise<void> {
  for (let step = 0; step < steps; step += 1) {
    correct(
      await quick.fight(numbers(), { times: COUNTED.times, salt: salt + 1000 * step, withCourse: true }),
    );
    const { byOutcomes: times } = COUNTED;
    correctByOutcomes(await quick.fight(numbers(), { times, salt: salt + 1000 * step + 500 }), times);
  }
}
const steps = Number(options.steps);
await fit(steps, 0);
for (let pass = 1; pass <= Number(options.search); pass += 1) {
  console.log(`Search ${pass}:`);
  await search();
  await fit(Math.ceil(steps / 2), 100_000 * pass);
}

/** Three digits tell more than the fights do. */
const digits = (value: number): string => String(Number(value.toPrecision(3)));
const sidesText = ({ agents, enemies }: Record<Side, number>): string =>
  `{ agents: ${digits(agents)}, enemies: ${digits(enemies)} }`;
const HEAD =
  '# Measured from Tactical combats by `npm run quick:fit` of the Implementation, which writes this whole file.\n';
const modelText = (): string => {
  const p = model;
  return `${HEAD}id: ${p.id}
type: ${p.type}
cover_share: ${digits(p.coverShare)} # what cover leaves of a Hit chance
distance_spread: ${digits(p.distanceSpread)}
meeting_distance: ${digits(p.meetingDistance)}
meeting_rounds: ${digits(p.meetingRounds)}
vanguard: ${digits(p.vanguard)}
crowding_exponent: ${sidesText(p.crowdingExponent)}
opponents_exponent: ${sidesText(p.opponentsExponent)}
drawn_fire_exponent: ${digits(p.drawnFireExponent)}
reflexes_exponent: ${digits(p.reflexesExponent)}
boldness: ${sidesText(p.boldness)} # for each level of the Average level
alertness: ${digits(p.alertness)} # for each level of Perception and of Stealth
pressure: ${digits(p.pressure)}
witness_share: ${digits(p.witnessShare)}
explosive_use: ${digits(p.explosiveUse)}
blast_neighbours: ${sidesText(p.blastNeighbours)} # for a Blast radius of one Tile
blast_least: ${digits(p.blastLeast)}
blast_most: ${digits(p.blastMost)}
burns: ${digits(p.burns)}
strike_reach: ${digits(p.strikeReach)}
blows: ${digits(p.blows)}
exhaustion: ${digits(p.exhaustion)} # of one Combat round
luck: ${digits(p.luck)}
weapons:
${Object.entries(p.weapons)
  .map(
    ([weapon, { often, fires, spread }]) =>
      `  ${weapon}: { often: ${digits(often)}, fires: ${digits(fires)}, spread: ${digits(spread)} }`,
  )
  .join('\n')}
`;
};
const groundsText = (): string =>
  `${HEAD}${[...grounds.values()]
    .map(
      (ground) => `id: ${ground.id}
type: ${ground.type}
combat_map: ${ground.combatMap}
people: ${ground.people}
distance: ${digits(ground.distance)}
cover: ${sidesText(ground.cover)}
room: ${sidesText(ground.room)}
first: ${digits(ground.first)}
retreat_rounds: ${digits(ground.retreatRounds)}
`,
    )
    .join('---\n')}`;
if (options.out !== undefined) {
  writeFileSync(join(options.out, 'quick_combat_model.yaml'), modelText());
  writeFileSync(join(options.out, 'quick_combat_grounds.yaml'), groundsText());
}

const TOLD_TIMES = 20;
const { sums } = await quick.fight(numbers(), { times: COUNTED.times, salt: 900_000, withCourse: true });
const now = overSites((site) => must(sums[site], site));
const { each } = await quick.fight(numbers(), { times: TOLD_TIMES, salt: 950_000 });
await quick.close();
const cell = (value: number): string => (Number.isFinite(value) ? value.toFixed(2) : '–').padStart(8);
console.log(`${'What each side does'.padEnd(54)}  Agents: Tactical, Quick   Enemies: Tactical, Quick`);
for (const { text, of } of Object.values(RATES)) {
  console.log(
    `${text.padEnd(54)}${cell(of(wanted.agents))}${cell(of(now.agents))}       ${cell(of(wanted.enemies))}${cell(of(now.enemies))}`,
  );
}
for (const site of siteIds) {
  console.log(`  ${site.padEnd(28)} edge ${must(edges.get(site), site).toFixed(2).padStart(5)}`);
}
const chances = each.map((one) => chanceOf(one, TOLD_TIMES));
console.log(
  `${fights.length} fights, Won ${fights.filter(({ outcome }) => outcome === 'Won').length}, foretold ` +
    `${chances.reduce((sum, chance) => sum + chance, 0).toFixed(0)}; loss ${lossOf(fights, chances).toFixed(4)}`,
);
if (options.out !== undefined) {
  console.log(`Written to ${options.out}. Mirror it with \`npm run sync:spec\` once it is committed there.`);
}
