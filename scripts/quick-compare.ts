/**
 * QCOMBAT, Measured from Tactical combats: lays Quick combats beside the Tactical combats of Match-up runs, and tells how
 * far they lie apart. Judge the values of a Game build by fights that were not used to measure them, i.e. by a run that
 * `quick-fit.ts` never read.
 *
 * Usage: npm run quick:compare -- [name]... [options]
 *
 * - `[name]...`: the Match-up runs, e.g. `m-k3f9`, by default the one that was begun last. What each side did in a fight is
 *   told only of those that were fought with `--course`.
 * - `--times 60`: how many Quick combats of each Mission. The more, the surer the chance to win that they foretell.
 * - `--variant <name or file>`: fights the Quick combats with a Variant in place of the game, e.g. with another `luck` in
 *   its `quick_combat_model`; `variant-file.ts` says how one is named.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * What it prints, of the Tactical combats first and of the Quick combats second:
 * - By Mission site and by the share of the Enemies' Combat rating that the team had: how many of 100 fights are Won,
 *   beside how far chance alone may move that, are Retreated, and are Wiped, and how many of 100 Agents are dead and are
 *   Incapacitated at the end. A star marks a difference in what is Won that chance does not explain.
 * - The mean log loss of the foretold chances, beside that of the Combat ratings: 0.69 is a guess, and less is better.
 * - How often those fights were Won of which the Quick combats foretell one chance.
 * - What both sides lose by the Combat outcome.
 * - What the foretold chances miss: by how much the logit of winning really changes for each level of an Attribute, for a
 *   Weapon in place of a rifle, and so on, beyond what the Quick combats make of it. So one sees what they take for too
 *   little, above 0, and for too much, below 0. A star marks what is more than chance.
 * - What each side does in a Combat round, where the courses are known.
 * - How long a Quick combat of the largest Mission of the runs takes to compute, on one thread with no other beside it.
 */
import { parseArgs } from 'node:util';
import { ATTRIBUTES } from '../src/gdr/index.ts';
import type { Side } from '../src/engine/index.ts';
import { must } from '../src/kernel/index.ts';
import { chanceByShare } from '../src/simulators/match-ups/comparing.ts';
import { sizeOf, type AlikeAgents } from '../src/simulators/teams.ts';
import { logisticWeights } from './equations.ts';
import { RATES, addSums, noSums, sumsOf, type CoursedFight, type Sums } from './fight-sums.ts';
import { fightsOfRuns, type MatchUpFight } from './match-up-files.ts';
import { ratingsOf } from './mission-fight-setup.ts';
import {
  OUTCOMES,
  SIDES,
  chanceOf,
  lossOf,
  openQuickFights,
  timesOf,
  type Outcome,
  type QuickOutcomes,
  type SitesSums,
} from './quick-fights.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { fightVariantNamed, gdrsWith } from './variant-file.ts';

const { values: options, positionals: names } = parseArgs({
  allowPositionals: true,
  options: {
    times: { type: 'string', default: '60' },
    variant: { type: 'string' },
    folder: { type: 'string' },
  },
});
const variant =
  options.variant === undefined ? undefined : fightVariantNamed(options.variant, options.folder);
const gdrs = gdrsWith(variant);
const fights = fightsOfRuns(names, recordingsFolder(options.folder));
if (fights.length === 0) {
  throw new Error('No Tactical combat of these Match-up runs has been fought yet.');
}
const quick = openQuickFights(fights, variant);
const times = Number(options.times);
const numbers = { model: gdrs.quickCombatModel, grounds: [...gdrs.quickCombatGrounds.values()] };
const { each: quicks } = await quick.fight(numbers, { times });
const allCoursed = fights.every(({ course }) => course !== undefined);
const COURSE_TIMES = 3;
const quickSums: SitesSums = allCoursed
  ? (await quick.fight(numbers, { times: COURSE_TIMES, withCourse: true })).sums
  : {};
await quick.close();

const chances = quicks.map((each) => chanceOf(each, times));
const every = fights.map((_, index) => index);
const total = (indices: readonly number[], of: (index: number) => number): number =>
  indices.reduce((sum, index) => sum + of(index), 0);
const fightAt = (index: number): MatchUpFight => fights[index] as MatchUpFight;
const quickAt = (index: number): QuickOutcomes => quicks[index] as QuickOutcomes;
const chanceAt = (index: number): number => chances[index] as number;
const agentsOf = ({ team }: MatchUpFight): number => sizeOf(team);
const enemiesOf = new Map(
  gdrs.missionSiteArchetypes.map(({ id, enemies }) => [
    id,
    enemies.reduce((sum, [, count]) => sum + count, 0),
  ]),
);
const peopleOf = (fight: MatchUpFight, side: Side): number =>
  side === 'agents' ? agentsOf(fight) : must(enemiesOf.get(fight.site), fight.site);
const shares = fights.map(({ site, team }) => {
  const { agents, enemies } = ratingsOf(site, team, gdrs);
  return agents / enemies;
});

const percent = (part: number, of: number, digits = 0): string =>
  (of === 0 ? '–' : ((100 * part) / of).toFixed(digits)).padStart(3 + (digits > 0 ? digits + 1 : 0));
const lostText = (indices: readonly number[], what: 'dead' | 'incapacitated'): string => {
  const people = total(indices, (index) => agentsOf(fightAt(index)));
  const quickly = total(indices, (index) =>
    OUTCOMES.reduce((sum, outcome) => sum + quickAt(index)[outcome].agents[what], 0),
  );
  return `${percent(
    total(indices, (index) => fightAt(index).agents[what]),
    people,
  )} ${percent(quickly, times * people)}`;
};
function tell(name: string, indices: readonly number[]): void {
  if (indices.length === 0) {
    return;
  }
  const wonOf = (outcome: Outcome): string =>
    `${percent(
      total(indices, (index) => Number(fightAt(index).outcome === outcome)),
      indices.length,
    )} ` +
    percent(
      total(indices, (index) => quickAt(index)[outcome].fights),
      times * indices.length,
    );
  const won = total(indices, (index) => Number(fightAt(index).outcome === 'Won'));
  const error = Math.sqrt(total(indices, (index) => chanceAt(index) * (1 - chanceAt(index))));
  const off = Math.abs(won - total(indices, chanceAt)) > 2 * error ? '*' : ' ';
  console.log(
    `${name.padEnd(28)}${String(indices.length).padStart(5)} ${wonOf('Won')} ± ${percent(error, indices.length).trim().padStart(2)}${off}` +
      `  ${wonOf('Retreated')}    ${wonOf('Wiped')}    ${lostText(indices, 'dead')}    ${lostText(indices, 'incapacitated')}`,
  );
}
console.log(`${''.padEnd(28)}Fights     Won      Retreated    Wiped     Agents dead  Incapacitated`);
for (const site of gdrs.missionSiteArchetypes) {
  tell(
    site.id,
    every.filter((index) => fightAt(index).site === site.id),
  );
}
const BOUNDS = [0, 0.65, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, Infinity];
BOUNDS.slice(1).forEach((to, place) => {
  const from = BOUNDS[place] as number;
  tell(
    `Combat rating ${Math.round(100 * from)}% ${Number.isFinite(to) ? `to ${Math.round(100 * to)}%` : 'and more'}`,
    every.filter((index) => (shares[index] as number) >= from && (shares[index] as number) < to),
  );
});
tell('All', every);

const byRating = shares.map(chanceByShare);
console.log(
  `Loss of the chances that the Quick combats foretell ${lossOf(fights, chances).toFixed(3)}, ` +
    `of those by the Combat ratings ${lossOf(fights, byRating).toFixed(3)}`,
);
for (let tenth = 0; tenth < 10; tenth += 1) {
  const here = every.filter((index) => Math.min(9, Math.floor(10 * chanceAt(index))) === tenth);
  if (here.length > 0) {
    console.log(
      `  foretold ${percent(total(here, chanceAt), here.length)} of 100: ${String(here.length).padStart(4)} fights, ` +
        `Won ${percent(
          total(here, (index) => Number(fightAt(index).outcome === 'Won')),
          here.length,
        )}`,
    );
  }
}

console.log(
  'Of 100 of a side, by the Combat outcome:  Agents dead, Incapacitated     Enemies dead, Incapacitated',
);
for (const outcome of OUTCOMES) {
  const those = every.filter((index) => fightAt(index).outcome === outcome);
  const lost = (side: Side, what: 'dead' | 'incapacitated'): string =>
    `${percent(
      total(those, (index) => fightAt(index)[side][what]),
      total(those, (index) => peopleOf(fightAt(index), side)),
    )} ${percent(
      total(every, (index) => quickAt(index)[outcome][side][what]),
      total(every, (index) => quickAt(index)[outcome].fights * peopleOf(fightAt(index), side)),
    )}`;
  console.log(
    `  ${outcome.padEnd(42)}${lost('agents', 'dead')}   ${lost('agents', 'incapacitated')}` +
      `              ${lost('enemies', 'dead')}   ${lost('enemies', 'incapacitated')}`,
  );
}

/** What is known of a team beyond the chance that the Quick combats foretell it. */
const meanOf = (fight: MatchUpFight, of: (part: AlikeAgents) => number): number =>
  fight.team.reduce((sum, part) => sum + part.agents * of(part), 0) / agentsOf(fight);
const usual = 'rifle';
interface Known {
  readonly name: string;
  readonly of: (fight: MatchUpFight) => number;
}
const EVERY_KNOWN: readonly Known[] = [
  ...ATTRIBUTES.map((attribute): Known => ({
    name: `a level of ${attribute}`,
    of: (fight) => meanOf(fight, (part) => (part.level + (part.offsets?.[attribute] ?? 0)) / 100 - 6),
  })),
  {
    name: 'e times as many Agents',
    of: (fight) => Math.log(agentsOf(fight) / peopleOf(fight, 'enemies')),
  },
  { name: 'e times as many Enemies', of: (fight) => Math.log(peopleOf(fight, 'enemies') / 9) },
  {
    name: '50 points of armor',
    of: (fight) => meanOf(fight, (part) => must(gdrs.armors.get(part.armor), part.armor).armor / 50),
  },
  {
    name: '50 points of exhaustion',
    of: (fight) => meanOf(fight, (part) => (part.exhaustion ?? 0) / 50),
  },
  ...[...gdrs.weapons.keys()]
    .filter((weapon) => weapon !== usual)
    .map((weapon): Known => ({
      name: weapon,
      of: (fight) => meanOf(fight, (part) => Number(part.weapon === weapon)),
    })),
  ...gdrs.explosives.map(({ id }): Known => ({
    name: `one ${id} each`,
    of: (fight) => meanOf(fight, (part) => part.explosives[id] ?? 0),
  })),
];
/** What differs from fight to fight, and so can tell something. */
const KNOWN = EVERY_KNOWN.filter(({ of }) => fights.some((fight) => of(fight) !== of(fightAt(0))));
const HELD = 2;
const { weights, errors } = logisticWeights(
  every.map((index) => [
    Math.log(chanceAt(index) / (1 - chanceAt(index))),
    1,
    ...KNOWN.map(({ of }) => of(fightAt(index))),
  ]),
  fights.map(({ outcome }) => outcome === 'Won'),
  [1, 0, ...KNOWN.map(() => 0)],
  HELD,
);
console.log(
  `What the foretold chances miss, in the logit of winning, of which each counts ${(weights[0] as number).toFixed(2)} times`,
);
const missed = KNOWN.map(({ name }, place) => {
  const [weight, error] = [weights[place + 2] as number, errors[place + 2] as number];
  return `${name.padEnd(29)}${weight.toFixed(2).padStart(5)} ± ${error.toFixed(2)}${Math.abs(weight) > 2 * error ? '*' : ' '}`;
});
const COLUMNS = 3;
const rows = Math.ceil(missed.length / COLUMNS);
for (let row = 0; row < rows; row += 1) {
  console.log(
    `  ${Array.from({ length: COLUMNS }, (_, column) => (missed[row + column * rows] ?? '').padEnd(44))
      .join('')
      .trimEnd()}`,
  );
}

if (allCoursed) {
  const tactical = { agents: noSums(), enemies: noSums() };
  for (const fight of fights as readonly CoursedFight[]) {
    SIDES.forEach((side) => addSums(tactical[side], sumsOf(fight, side, gdrs)));
  }
  const quickly = { agents: noSums(), enemies: noSums() };
  for (const of of Object.values(quickSums)) {
    SIDES.forEach((side) => addSums(quickly[side], of[side]));
  }
  const cell = (of: (sums: Sums) => number, sums: Sums): string =>
    (Number.isFinite(of(sums)) ? of(sums).toFixed(2) : '–').padStart(8);
  console.log(`${'What each side does'.padEnd(54)}Agents            Enemies`);
  for (const { text, of } of Object.values(RATES)) {
    console.log(
      `  ${text.padEnd(50)}${SIDES.map((side) => `${cell(of, tactical[side])}${cell(of, quickly[side])}`).join('  ')}`,
    );
  }
}

const everybodyIn = (fight: MatchUpFight): number => peopleOf(fight, 'agents') + peopleOf(fight, 'enemies');
const largest = fights.reduce((held, each) => (everybodyIn(each) > everybodyIn(held) ? each : held));
const TIMED = 300;
const took = timesOf(largest, numbers, gdrs, TIMED).sort((a, b) => a - b);
console.log(
  `A Quick combat of the largest Mission, ${peopleOf(largest, 'agents')} Agents against ${peopleOf(largest, 'enemies')} ` +
    `Enemies at ${largest.site}, takes ${(took.reduce((sum, each) => sum + each, 0) / TIMED).toFixed(1)} ms on average, ` +
    `and 99 of 100 at most ${(took[Math.floor(0.99 * TIMED)] as number).toFixed(1)} ms`,
);
