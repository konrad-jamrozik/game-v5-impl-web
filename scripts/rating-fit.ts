/**
 * COMBAT, Combat rating: measures the values of the Combat rating from the Tactical combats of Match-up runs, and tells how
 * well those of the Game build foretell who wins.
 *
 * Usage: npm run rating:fit -- [name]... [options]
 *
 * - `[name]...`: the Match-up runs, e.g. `m-k3f9`, by default the one that was begun last. Those that change one kind of
 *   thing tell what that kind is worth, e.g. those that change Attributes what the levels are worth.
 * - `--free ground,weapon`: which values are measured, by group: `level` for the `level_growth` of each Attribute,
 *   `weapon` and `explosive` for the `combat_rating` of each, `exhaustion`, and `ground` for what the ground of each
 *   Mission site is worth to its Enemies; all of them without the option. The others stay as the Game build has them,
 *   e.g. to measure the Weapons once more after the levels were rounded. The grounds are no value of the game, because the
 *   Combat rating does not tell where a side fights. But without them the other values would be measured wrong.
 * - `--reference rifle`: the Weapon whose `combat_rating` stays, because fights only tell what a Weapon is worth beside
 *   another one.
 * - `--variant <name or file>`: judges the values of a Variant in place of those of the game, e.g. for a run that was
 *   fought with it, or to measure the values for another form of the formula; `variant-file.ts` says how one is named.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * It takes a team whose Combat rating is the share s of the Enemies' to win with the probability 1 ÷ (1 + s^−k), and
 * looks for the k and the values that make what became of the fights most likely. Each value is held near the one of the
 * Game build, so the less the fights tell of it, the less it moves.
 *
 * What it prints:
 * - For the values of the Game build, how often the team won by its share of the Enemies' Combat rating, beside how often
 *   it should have, and the mean log loss: 0.69 is a guess, and less is better.
 * - The same loss for the measured values, each fight foretold by values measured without its fifth of the Match-ups. A
 *   new value is worth taking only when this is clearly less than the loss of the Game build.
 * - Each measured value beside the one of the Game build, with the bounds of one standard error.
 */
import { parseArgs } from 'node:util';
import { ATTRIBUTES, type RatingForm } from '../src/gdr/index.ts';
import { personOfEnemy, type Person } from '../src/engine/mechanics/agents/agents.ts';
import {
  exactRatingOf,
  ratingRulesOf,
  type RatedPerson,
  type RatingRules,
} from '../src/engine/mechanics/combat/combat-rating.ts';
import { createArchetypeEnemies } from '../src/engine/mechanics/missions/missions.ts';
import { must } from '../src/kernel/index.ts';
import { personOf } from '../src/simulators/teams.ts';
import { errorsOf, solved } from './equations.ts';
import { fightsOfRuns } from './match-up-files.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { fightVariantNamed, gdrsWith } from './variant-file.ts';

const GROUPS = ['level', 'weapon', 'explosive', 'ground', 'exhaustion'] as const;
type Group = (typeof GROUPS)[number];

const { values: options, positionals: names } = parseArgs({
  allowPositionals: true,
  options: {
    free: { type: 'string', default: GROUPS.join(',') },
    reference: { type: 'string', default: 'rifle' },
    variant: { type: 'string' },
    folder: { type: 'string' },
  },
});
const freeGroups = GROUPS.filter((group) => options.free.split(',').includes(group));
const variant =
  options.variant === undefined ? undefined : fightVariantNamed(options.variant, options.folder);
const gdrs = gdrsWith(variant);
const now = ratingRulesOf(gdrs);

/** Some persons who are alike. */
interface Alike {
  readonly count: number;
  readonly person: RatedPerson;
}
const alikeOf = (person: Person, count: number): Alike => ({
  count,
  person: { ...person, armorPoints: must(gdrs.armors.get(person.armor), `Armor ${person.armor}`).armor },
});

const fights = fightsOfRuns(names, recordingsFolder(options.folder)).map(
  ({ matchUp, site, team, outcome }) => ({
    matchUp,
    site,
    won: outcome === 'Won',
    team: team.map(({ agents, ...alike }) => alikeOf(personOf(alike, gdrs), agents)),
  }),
);
if (fights.length === 0) {
  throw new Error('No Tactical combat of these Match-up runs has been fought yet.');
}
const sites = gdrs.missionSiteArchetypes.filter(({ id }) => fights.some((fight) => fight.site === id));
/** The Enemies of each Mission site, those of one EnemyArchetype together. */
const enemies = new Map(
  sites.map((site) => {
    const there = createArchetypeEnemies(site, 'site', () => 'enemy', gdrs);
    const enemyOf = (kind: string): Person =>
      personOfEnemy(
        must(
          there.find(({ archetype }) => archetype === kind),
          kind,
        ),
        gdrs,
      );
    return [site.id, site.enemies.map(([kind, count]) => alikeOf(enemyOf(kind), count))] as const;
  }),
);

/** What a Combat rating reads, open to be changed; the grounds as powers of two. */
interface Trial {
  slope: number;
  readonly parameters: { -readonly [K in keyof RatingRules['parameters']]: RatingRules['parameters'][K] };
  readonly ofLevel: Record<string, number>;
  readonly ofItem: Map<string, number>;
  readonly ofGround: Map<string, number>;
}

/** One value that can be measured. */
interface Value {
  readonly group: Group | 'slope';
  readonly name: string;
  /** The value of the Game build, a factor as its power of two. */
  readonly now: number;
  /** How far from there the measured one may well lie: one standard deviation of what is believed of it beforehand. */
  readonly spread: number;
  readonly put: (trial: Trial, value: number) => void;
  readonly text: (value: number) => string;
}
const factorText = (power: number): string => (2 ** power).toFixed(3);
const plainText = (value: number): string => value.toFixed(1);
const { baseRating, levelForm, itemForm } = now.parameters;
/** How many times as high a part makes a Combat rating that a Combat rating holds in this way, as `heldAs` says. */
const timesOf = (form: RatingForm, held: number): number => (form === 'multiply' ? 2 ** held : 1 + held);
const heldOfItem = (id: string): number => must(now.ofItem.get(id), `The Combat rating of ${id}`);
const VALUES: readonly Value[] = [
  {
    group: 'slope',
    name: 'k',
    now: 4,
    spread: 2,
    put: (trial, value) => {
      trial.slope = value;
    },
    text: plainText,
  },
  ...ATTRIBUTES.map((attribute): Value => ({
    group: 'level',
    name: attribute,
    now: now.ofLevel[attribute],
    spread: 0.05,
    put: (trial, value) => {
      trial.ofLevel[attribute] = value;
    },
    text: (value) => timesOf(levelForm, value).toFixed(3),
  })),
  ...[
    ...[...gdrs.weapons.values()].map(({ id }) => ({ group: 'weapon' as const, id, spread: 0.6 })),
    ...gdrs.explosives.map(({ id }) => ({ group: 'explosive' as const, id, spread: 0.2 })),
  ]
    .filter(({ id }) => id !== options.reference)
    .map(({ group, id, spread }): Value => ({
      group,
      name: id,
      now: heldOfItem(id),
      spread,
      put: (trial, value) => trial.ofItem.set(id, value),
      text: (value) => (baseRating * timesOf(itemForm, value)).toFixed(1),
    })),
  ...sites.map(({ id }): Value => ({
    group: 'ground',
    name: id,
    now: 0,
    spread: 0.6,
    put: (trial, value) => trial.ofGround.set(id, value),
    text: factorText,
  })),
  ...(['exhaustionFreePoints', 'exhaustionSpan'] as const).map((name): Value => ({
    group: 'exhaustion',
    name,
    now: now.parameters[name],
    spread: 20,
    put: (trial, value) => {
      trial.parameters[name] = value;
    },
    text: plainText,
  })),
];

/** The numbers of a fit, one for each of the values it measures. */
type Vector = readonly number[];
const trialOf = (measured: readonly Value[], at: Vector): Trial => {
  const trial: Trial = {
    slope: 0,
    parameters: { ...now.parameters },
    ofLevel: { ...now.ofLevel },
    ofItem: new Map([...gdrs.weapons.values(), ...gdrs.explosives].map(({ id }) => [id, heldOfItem(id)])),
    ofGround: new Map(sites.map(({ id }) => [id, 0])),
  };
  measured.forEach((value, place) => value.put(trial, at[place] as number));
  return trial;
};

/** For each fight the natural logarithm of the odds that the team wins. */
function oddsOf(trial: Trial): number[] {
  const rules: RatingRules = trial as unknown as RatingRules;
  const sideOf = (side: readonly Alike[]): number =>
    side.reduce((sum, { count, person }) => sum + count * exactRatingOf(person, rules), 0);
  const enemiesOf = new Map(
    [...enemies].map(([id, side]) => [
      id,
      Math.log(sideOf(side)) + Math.LN2 * must(trial.ofGround.get(id), `The ground of ${id}`),
    ]),
  );
  return fights.map(
    ({ site, team }) => trial.slope * (Math.log(sideOf(team)) - (enemiesOf.get(site) as number)),
  );
}
/** The natural logarithm of how likely what became of a fight was. */
const logOf = (won: boolean, odds: number): number => -Math.log1p(Math.exp(won ? -odds : odds));

interface Fit {
  readonly at: Vector;
  /** The standard error of each value. */
  readonly errors: Vector;
}
const STEPS_MOST = 40;
/** By how much a value is moved to see what it does to the odds. */
const NUDGE = 1e-4;

/** The values that make what became of some of the fights most likely, by Newton's method. */
function fitted(measured: readonly Value[], use: readonly number[]): Fit {
  const worthOf = (at: Vector): number => {
    const odds = oddsOf(trialOf(measured, at));
    return measured.reduce(
      (sum, { now: start, spread }, place) => sum - 0.5 * ((at[place]! - start) / spread) ** 2,
      use.reduce((sum, index) => sum + logOf(fights[index]!.won, odds[index]!), 0),
    );
  };
  let at: Vector = measured.map(({ now: start }) => start);
  let worth = worthOf(at);
  let bend: number[][] = [];
  for (let step = 0; step < STEPS_MOST; step += 1) {
    const odds = oddsOf(trialOf(measured, at));
    const moved = measured.map((_, place) =>
      oddsOf(
        trialOf(
          measured,
          at.map((value, other) => (other === place ? value + NUDGE : value)),
        ),
      ),
    );
    const slopes = measured.map(({ now: start, spread }, place) => (start - at[place]!) / spread ** 2);
    bend = measured.map(({ spread }, place) =>
      measured.map((_, other) => (place === other ? 1 / spread ** 2 : 0)),
    );
    for (const index of use) {
      const chance = 1 / (1 + Math.exp(-odds[index]!));
      const by = moved.map((each) => (each[index]! - odds[index]!) / NUDGE);
      const weight = Math.max(1e-5, chance * (1 - chance));
      by.forEach((one, place) => {
        if (one === 0) {
          return;
        }
        slopes[place]! += (Number(fights[index]!.won) - chance) * one;
        by.forEach((other, column) => {
          bend[place]![column]! += weight * one * other;
        });
      });
    }
    const direction = solved(bend, slopes);
    let length = 1;
    let next = at;
    let better = -Infinity;
    while (length > 1e-4 && !(better > worth)) {
      next = at.map((value, place) => value + length * direction[place]!);
      better = worthOf(next);
      length /= 2;
    }
    if (!(better > worth + 1e-5)) {
      break;
    }
    at = next;
    worth = better;
  }
  return { at, errors: errorsOf(bend) };
}

const all = fights.map((_, index) => index);
const slopeAlone = VALUES.filter(({ group }) => group === 'slope');
const game = fitted(slopeAlone, all);
const gameOdds = oddsOf(trialOf(slopeAlone, game.at));
const lossOf = (odds: Vector): string =>
  (-all.reduce((sum, index) => sum + logOf(fights[index]!.won, odds[index]!), 0) / fights.length).toFixed(4);
console.log(
  `${fights.length} fights. The values of ${variant === undefined ? 'the Game build' : `the Variant ${variant.name}`}: loss ${lossOf(gameOdds)}, k ${game.at[0]!.toFixed(2)} ± ${game.errors[0]!.toFixed(2)}`,
);
const BOUNDS = [0, 0.5, 0.65, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, 2, 2.5, Infinity];
BOUNDS.slice(1).forEach((to, place) => {
  const from = BOUNDS[place]!;
  const of = all.filter((index) => {
    const share = Math.exp(gameOdds[index]! / game.at[0]!);
    return share >= from && share < to;
  });
  if (of.length > 0) {
    const percent = (part: number): string => `${Math.round((100 * part) / of.length)}%`.padStart(4);
    console.log(
      `  share ${from.toFixed(2)} to ${to.toFixed(2).padEnd(8)} ${String(of.length).padStart(5)} fights, ` +
        `Won ${percent(of.filter((index) => fights[index]!.won).length)}, ` +
        `foretold ${percent(of.reduce((sum, index) => sum + 1 / (1 + Math.exp(-gameOdds[index]!)), 0))}`,
    );
  }
});

const measured = VALUES.filter(({ group }) => group === 'slope' || freeGroups.includes(group));
const PARTS = 5;
const matchUps = [...new Set(fights.map(({ matchUp }) => matchUp))];
/** All fights of a Match-up are held out together: those of one tell too much of the others. */
const partOf = fights.map(({ matchUp }) => matchUps.indexOf(matchUp) % PARTS);
const heldOut = Array.from<number>({ length: fights.length });
for (let part = 0; part < PARTS; part += 1) {
  const { at } = fitted(
    measured,
    all.filter((index) => partOf[index] !== part),
  );
  const odds = oddsOf(trialOf(measured, at));
  all.filter((index) => partOf[index] === part).forEach((index) => (heldOut[index] = odds[index]!));
}
const best = fitted(measured, all);
console.log(`The measured values (${freeGroups.join(', ')}): loss ${lossOf(heldOut)}`);
measured.forEach(({ group, name, now: start, text }, place) => {
  const value = best.at[place]!;
  const error = best.errors[place]!;
  console.log(
    `  ${group.padEnd(10)} ${name.padEnd(28)} ${(group === 'slope' ? '' : text(start)).padStart(7)} → ${text(value).padStart(7)}` +
      `   (${text(value - error)} to ${text(value + error)})`,
  );
});
