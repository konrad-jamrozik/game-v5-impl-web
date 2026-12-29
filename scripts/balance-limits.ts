/**
 * BALANCE, Limit cases: what the game allows at all, so that everybody knows it before a value is tuned. It prints three
 * tables:
 *
 * 1. The clock of the Factions, which is worked out, so that it is a true limit.
 * 2. Tactical combats in which the Agents always hit, or the Enemies, beside the same ones as they are in the game. They
 *    are those of some Campaigns that the Autopilot AI plays with the game as it is, and they also tell what the Agents
 *    usually lose in a Mission.
 * 3. Campaigns whose Missions dice decide, each case once with nothing happening to the Agents and once with their usual
 *    losses. The Autopilot AI plays them, so they only come close to a limit.
 *
 * Its Autopilot runs are launched as those of `npm run autopilot:run` are. So they stand in the list of the Autopilot
 * simulator, and `npm run autopilot:read` tells more of each launch, and of two beside each other.
 *
 * Usage: npm run balance:limits -- [options]
 *
 * - `--cases 0,100-known,100,90,80,70,60,50`: the cases that dice decide: which share of the Missions is Won, in percent.
 *   `-known` after it stands for an Autopilot AI that knows it, and deploys a single Agent on each Mission.
 * - `--runs 20`: how many Campaigns each case is played with, once without and once with losses. All cases have the same
 *   seeds.
 * - `--turns 500`: a Campaign of a case that has not ended by then is stopped.
 * - `--counted 12`: in how many Campaigns of 100 Turns the Tactical combats are fought. With 0, everything that needs them
 *   is left out: the second table, and the cases with losses.
 * - `--counted-in <launch>`: takes the Tactical combats of a launch that the folder holds, e.g. `k3f9`, in place of them.
 * - `--variant <name or file>`: the Limit cases of a Variant in place of those of the game; `variant-file.ts` says how
 *   one is named.
 * - `--seed <seed>`: that of all Campaigns; without it, it is the last letters of the identifier of the first launch.
 * - `--minutes 30`: how long the command plays at most.
 * - `--by <name>` and `--folder <folder>`: as for `npm run autopilot:run`.
 *
 * It is a Balancing run, which nobody starts before the Game designer has approved the Balancing request for it.
 */
import './name-build.ts';
import { parseArgs } from 'node:util';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import {
  encodeTacticalSetupSeed,
  type CombatantSide,
  type TacticalCombatResult,
  type TacticalSetupSeed,
} from '../src/engine/index.ts';
import { spreadOf } from '../src/simulators/runs/comparing.ts';
import { usualLosses, type FoughtCombat } from '../src/simulators/runs/dice.ts';
import { fileNameOf } from '../src/simulators/runs/run-files.ts';
import { readStatsData } from '../src/simulators/runs/run-stats.ts';
import {
  setupOf,
  shortRunId,
  type LaunchHead,
  type PlayedWith,
  type RunCombat,
  type RunHead,
  type RunTurn,
} from '../src/simulators/runs/run.ts';
import { digestOf, lossShareOf, type RunDigest } from '../src/simulators/runs/summary.ts';
import { BASIC_AI, withValue } from '../src/simulators/variants/values.ts';
import {
  rulesVariantOf,
  variantName,
  type MissionsByDice,
  type Toll,
  type Variant,
} from '../src/simulators/variants/variant.ts';
import { durationText, several, shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { spreadText } from '../src/web/autopilot-runs/summary-lines.ts';
import { endingReasonsText, groupDigits } from '../src/web/format.ts';
import { filesIn, keptNamed, readKept } from './autopilot-files.ts';
import type { CombatDone, CombatJob } from './balance-limits-fight.ts';
import { countOption } from './count-option.ts';
import { factionClock } from './faction-clock.ts';
import { newLaunch, openRunThreads, playLaunch } from './launch-runs.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, sideBySide } from './side-by-side.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    cases: { type: 'string', default: '0,100-known,100,90,80,70,60,50' },
    runs: { type: 'string', default: '20' },
    turns: { type: 'string', default: '500' },
    counted: { type: 'string', default: '12' },
    'counted-in': { type: 'string' },
    variant: { type: 'string' },
    seed: { type: 'string' },
    minutes: { type: 'string', default: '30' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

/** A case that dice decide. */
interface Case {
  readonly id: string;
  readonly name: string;
  /** Which share of the Missions is Won, in percent. */
  readonly won: number;
  /** Whether the Autopilot AI knows it, so that a single Agent is enough for each Mission. */
  readonly known: boolean;
}

function caseNamed(id: string): Case {
  const [, share = '', known] = /^(\d{1,3})(-known)?$/.exec(id) ?? [];
  const won = Number(share);
  if (share === '' || won > 100) {
    throw new Error(`--cases takes shares in percent, e.g. 70 or 100-known, not ${id}.`);
  }
  const name =
    won === 0 ? 'No Mission Won' : won === 100 ? 'Every Mission Won' : `${won}% of the Missions Won`;
  return {
    id,
    name: known === undefined ? name : `${name}, one Agent on each`,
    won,
    known: known !== undefined,
  };
}

const cases = values.cases.split(',').map((each) => caseNamed(each.trim()));
const runs = countOption('runs', values.runs);
const turns = countOption('turns', values.turns);
const counted = countOption('counted', values.counted, 0);
const minutes = countOption('minutes', values.minutes);
const folder = recordingsFolder(values.folder);
const base = values.variant === undefined ? undefined : variantNamed(values.variant, folder);
if (base?.cheats !== undefined) {
  throw new Error(`The Limit cases have Cheats of their own, and the Variant ${base.name} has some too.`);
}
const rules = rulesVariantOf(base);
const gdrs = gdrsWith(rules);

/** So many Turns at the beginning of a Campaign are looked at apart, and so many are fought as Tactical combats. */
const FIRST_TURNS = 100;

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};
const percentText = (part: number, whole: number): string => (whole === 0 ? '–' : shareText(part / whole));
const turnText = (turn: number | null): string => (turn === null ? 'never' : groupDigits(turn));

await myTurn();
const until = Date.now() + minutes * 60_000;
say(
  `Limit cases of ${base === undefined ? 'the game' : `the Variant ${base.name}`}, for at most ${several(minutes, 'minute')}`,
  '',
);

/* The clock of the Factions */

const factionNamed = (id: string): string =>
  gdrs.factionArchetypes.find((faction) => faction.id === id)?.name ?? id;
const siteNamed = (id: string): string =>
  gdrs.missionSiteArchetypes.find((archetype) => archetype.id === id)?.name ?? id;
say(
  'The clock of the Factions, worked out, so that these are true limits: the first Turn in which a Response Mission site of',
  'each Faction operation level can be there, and the Turn by which one has come in half of all Campaigns',
  ...indented(
    columns(
      [
        ['Faction operation level', ...gdrs.factionArchetypes.map(({ name }) => name), 'In half of all'],
        ...factionClock(gdrs).map(({ level, name, first, half }) => [
          `${level} ${name}`,
          ...first.map(turnText),
          turnText(half),
        ]),
      ],
      [1, 2, 3, 4, 5, 6],
    ),
  ),
  ...gdrs.scheduledMissionSites.map(
    ({ turn, faction, missionSiteArchetype }) =>
      `  Scheduled in every Campaign: ${siteNamed(missionSiteArchetype)}, ${factionNamed(faction)}, in Turn ${groupDigits(turn)}`,
  ),
  '',
);

/* The runs of a launch */

/** What the third table reads of a run. */
interface ReadRun {
  readonly digest: RunDigest;
  /** The money that came in during the first Turns, whatever it was spent on; null where the run ended sooner. */
  readonly earned: number | null;
  readonly combats: readonly RunCombat[];
}

function earnedIn(played: readonly RunTurn[], count: number): number | null {
  if (played.length < count) {
    return null;
  }
  return played.slice(0, count).reduce((sum, { entry: { actions, report } }) => {
    const sites = [...report.missions, ...report.expiredConsequences];
    const sold = actions.filter(({ operation }) => operation === 'sellItems');
    return (
      sum +
      report.income +
      sites.reduce((money, { consequence }) => money + consequence.money, 0) +
      sold.reduce((money, { moneyChange }) => money + moneyChange, 0)
    );
  }, 0);
}

function readRuns(names: readonly string[]): readonly ReadRun[] {
  return names.flatMap((name) => {
    const kept = readKept(folder, { name });
    return kept?.kind === 'run'
      ? [
          {
            digest: digestOf(kept),
            earned: earnedIn(kept.body.turns, FIRST_TURNS),
            combats: kept.body.combats,
          },
        ]
      : [];
  });
}

const runsOfHeads = (heads: readonly RunHead[]): readonly ReadRun[] =>
  readRuns(heads.map(({ id }) => fileNameOf('run', id)));

let seed = values.seed ?? null;
/** The head of a launch that begins now; the first of them gives the seed where none was given. */
function launchFor(played: Omit<PlayedWith, 'ai'>, count: number, why: string): LaunchHead {
  const ai = AUTOPILOT_AIS[0]?.id ?? '';
  const launch = newLaunch({ played: { ...played, ai }, runs: count, why, by: values.by });
  seed ??= shortRunId(launch.id);
  return launch;
}

/* The Tactical combats, as they are and with a side that always hits */

interface CountedLaunch {
  readonly launch: LaunchHead;
  readonly read: readonly ReadRun[];
}

/** The Campaigns of the game as it is, whose Missions were fought as Tactical combats; null where none are asked for. */
async function countedLaunch(): Promise<CountedLaunch | null> {
  const named = values['counted-in'];
  if (named !== undefined) {
    const { kept } = keptNamed(folder, named);
    if (kept.kind !== 'launch' || kept.head.combats !== 'tactical') {
      throw new Error(`--counted-in takes a launch with Tactical combats, and ${named} is none.`);
    }
    const files = filesIn(folder).filter(
      ({ kind, id }) => kind === 'run' && id.startsWith(`${kept.head.id}-`),
    );
    return { launch: kept.head, read: readRuns(files.map(({ name }) => name)) };
  }
  if (counted === 0) {
    return null;
  }
  const launch = launchFor(
    { combats: 'tactical', turns: FIRST_TURNS, ...(base === undefined ? {} : { variant: base }) },
    counted,
    'Limit cases: what the Agents usually lose in a Mission',
  );
  const threads = openRunThreads(Math.min(FIGHT_THREADS, counted));
  const { heads, elapsed } = await playLaunch(launch, { folder, seed: seed ?? '', until, threads });
  await threads.close();
  say(
    `Played ${shortRunId(launch.id)}, ${several(heads.length, 'Campaign')} with Tactical combats, in ${durationText(elapsed)}`,
  );
  return { launch, read: runsOfHeads(heads) };
}

/** Which side always hits; undefined for a Combat as it is in the game. */
const SIDES: readonly (CombatantSide | undefined)[] = [undefined, 'agents', 'enemies'];
const nameOfSide = (side: CombatantSide | undefined): string =>
  side === undefined
    ? 'As in the game'
    : side === 'agents'
      ? 'The Agents always hit'
      : 'The Enemies always hit';

/** The text of a Combat whose one side always hits. */
const withAlwaysHit = (held: TacticalSetupSeed, side: CombatantSide | undefined): string =>
  encodeTacticalSetupSeed(
    side === undefined
      ? held
      : {
          ...held,
          variant: {
            name: `${side}-always-hit`,
            values: held.variant?.values ?? {},
            alwaysHit: side,
          },
        },
  );

/** A Combat of a Campaign that was fought again in each way of `SIDES`. */
interface FoughtThrice {
  readonly held: TacticalSetupSeed;
  /** The Combat rating of the Agents at the start, as a share of that of the Enemies. */
  readonly ratio: number;
  readonly results: readonly TacticalCombatResult[];
}

async function foughtThrice(read: readonly ReadRun[]): Promise<readonly FoughtThrice[]> {
  const combats = read
    .flatMap((run) => run.combats.filter(({ turn }) => turn <= FIRST_TURNS))
    .flatMap(({ setupSeed, ratings: { start } }) => {
      const held = setupOf(setupSeed);
      return held === null
        ? []
        : [{ held, ratio: start.enemies === 0 ? Infinity : start.agents / start.enemies }];
    });
  const jobs = combats.flatMap(({ held }) =>
    SIDES.map((side): CombatJob => ({ setupSeed: withAlwaysHit(held, side), until })),
  );
  const done = await sideBySide<CombatDone>(
    new URL('./balance-limits-fight.ts', import.meta.url),
    jobs,
    undefined,
    FIGHT_THREADS,
  );
  return combats.flatMap((combat, place) => {
    const results = done
      .slice(place * SIDES.length, (place + 1) * SIDES.length)
      .filter((result) => result !== null);
    return results.length === SIDES.length ? [{ ...combat, results }] : [];
  });
}

/** The Combat ratings of the Agents at the start, as shares of that of the Enemies, by which the Combats are sorted. */
const RATIOS = [0, 1, 1.5, 2, Infinity] as const;

const ratioText = (from: number, to: number): string =>
  from === 0
    ? `Below ${shareText(to)}`
    : to === Infinity
      ? `From ${shareText(from)} on`
      : `From ${shareText(from)} to ${shareText(to)}`;

function tellAlwaysHit(fought: readonly FoughtThrice[]): void {
  const wonOf = (combats: readonly FoughtThrice[], place: number): string =>
    percentText(combats.filter(({ results }) => results[place]?.outcome === 'Won').length, combats.length);
  /** Which share of a side came to a condition. */
  const shareOf = (
    place: number,
    side: 'agents' | 'enemies',
    condition: TacticalCombatResult['agents'][number]['condition'],
  ): string => {
    const all = fought.flatMap(({ results }) => results[place]?.[side] ?? []);
    return percentText(all.filter((person) => person.condition === condition).length, all.length);
  };
  const ratios = RATIOS.slice(0, -1).map((from, place) => {
    const to = RATIOS[place + 1] ?? Infinity;
    return { from, to, combats: fought.filter(({ ratio }) => ratio >= from && ratio < to) };
  });
  say(
    `Aim and numbers: ${several(fought.length, 'Tactical combat')} fought again, each once in every way`,
    ...indented(
      columns(
        [
          ['', ...SIDES.map(nameOfSide)],
          ['Won', ...SIDES.map((_, place) => wonOf(fought, place))],
          ['Agents dead', ...SIDES.map((_, place) => shareOf(place, 'agents', 'dead'))],
          ['Agents Incapacitated', ...SIDES.map((_, place) => shareOf(place, 'agents', 'incapacitated'))],
          ['Enemies dead', ...SIDES.map((_, place) => shareOf(place, 'enemies', 'dead'))],
        ],
        [1, 2, 3],
      ),
    ),
    '',
    '  Won, by the Combat rating of the Agents at the start as a share of that of the Enemies',
    ...indented(
      columns(
        [
          ['', 'Combats', ...SIDES.map(nameOfSide)],
          ...ratios.map(({ from, to, combats }) => [
            ratioText(from, to),
            groupDigits(combats.length),
            ...SIDES.map((_, place) => wonOf(combats, place)),
          ]),
        ],
        [1, 2, 3, 4],
      ),
    ),
    '',
  );
}

const tollText = (toll: Toll): string =>
  [
    `${toll.dead}% of the Agents dead`,
    `${toll.incapacitated}% Incapacitated, with ${toll.health_lost_incapacitated}% of their Health lost`,
    `${toll.hurt}% hurt, with ${toll.health_lost_hurt}% lost`,
    `${toll.exhaustion} exhaustion`,
    `${toll.rounds_used}% of the rounds and ${toll.explosives_used}% of the Explosives used`,
  ].join(', ');

/** What the Agents usually lose, counted in Combats of the game as it is, as dice need it; null where there are none. */
async function lossesIn(fought: readonly FoughtThrice[]): Promise<Omit<MissionsByDice, 'won'> | null> {
  if (fought.length === 0) {
    return null;
  }
  const { rules: tacticalRules, game } = await readStatsData(rules);
  const asInTheGame = fought.flatMap(({ held, results }): FoughtCombat[] => {
    const [result] = results;
    return result === undefined ? [] : [{ held, result }];
  });
  const { counted: ends, ...usual } = usualLosses(asInTheGame, { rules: tacticalRules, armors: game.armors });
  const { losses } = usual;
  const line = (name: string, count: number, toll: Toll): string =>
    `  ${name}: ${count === 0 ? 'no such Combat was counted, so the dice take nothing in one' : tollText(toll)}`;
  say(
    `The usual losses, counted in these Combats as they are in the game: ${several(ends.Won, 'Combat')} Won, ${ends.Retreated} Retreated, ${ends.Wiped} Wiped`,
    line('Won', ends.Won, losses.won),
    line('Retreated', ends.Retreated, losses.retreated),
    line('Wiped', ends.Wiped, losses.wiped),
    ends.Retreated + ends.Wiped === 0
      ? '  None was Lost, so by the dice every Lost one ends Retreated, with nothing left of its Enemies'
      : `  Of the Lost ones, ${losses.wiped_of_lost}% end Wiped, and the Enemies keep ${usual.enemies_left}% of their Health`,
    '',
  );
  return usual;
}

const countedIn = await countedLaunch();
const fought = countedIn === null ? [] : await foughtThrice(countedIn.read);
if (fought.length > 0) {
  tellAlwaysHit(fought);
}
const losses = await lossesIn(fought);

/* The Campaigns that dice decide */

/** Which Tuning parameters deploy a single Agent on each Mission: no team has to be stronger than anybody. */
const ONE_AGENT_ON_EACH = { combat_margin: 0, loss_margin_step: 0, enemies_per_agent: 1000 } as const;

function variantOf({ id, won, known }: Case, lost: typeof losses): Variant {
  const own = base?.values ?? {};
  return {
    name: variantName(`limit-${id}-${lost === null ? 'no-losses' : 'usual-losses'}`),
    why: '',
    values: known
      ? Object.entries(ONE_AGENT_ON_EACH).reduce(
          (held, [name, value]) => withValue(held, { group: BASIC_AI, path: [name] }, value),
          own,
        )
      : own,
    cheats: { missions_by_dice: { won, ...lost } },
  };
}

/** A row of the third table: some Campaigns that were played alike. */
interface Row {
  readonly name: string;
  readonly losses: string;
  readonly launch: LaunchHead;
  readonly read: readonly ReadRun[];
}

const isCounted = ({ digest }: ReadRun): boolean => digest.leftOut === null;
const endedIn = (read: readonly ReadRun[], ending: string): readonly RunDigest[] =>
  read.filter(isCounted).flatMap(({ digest }) => (digest.ending?.ending === ending ? [digest] : []));

const rows: (Row & { readonly of: Case })[] = [];
const threads = openRunThreads();
for (const each of cases) {
  for (const lost of losses === null ? [null] : [null, losses]) {
    const name = `${each.name}, ${lost === null ? 'no losses' : 'usual losses'}`;
    const launch = launchFor(
      { combats: 'quick', turns, variant: variantOf(each, lost) },
      runs,
      `Limit case: ${name}`,
    );
    const { heads, elapsed } = await playLaunch(launch, { folder, seed: seed ?? '', until, threads });
    const row = {
      of: each,
      name: each.name,
      losses: lost === null ? 'none' : 'usual',
      launch,
      read: runsOfHeads(heads),
    };
    rows.push(row);
    say(
      `Played ${shortRunId(launch.id)}, ${name}: ${endedIn(row.read, 'Victory').length} of ${several(row.read.filter(isCounted).length, 'Campaign')} Won, in ${durationText(elapsed)}`,
    );
  }
}
await threads.close();

/** How often each reason ended some Campaigns, the most frequent first. */
function reasonsText(defeats: readonly RunDigest[]): string {
  const counts = new Map<string, number>();
  for (const { ending } of defeats) {
    const text = endingReasonsText(ending?.reasons ?? []);
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts]
    .sort(([, a], [, b]) => b - a)
    .map(([text, count]) => `${text} ${count}`)
    .join(', ');
}

function rowCells({ name, losses: lost, launch, read }: Row): readonly string[] {
  const whole = read.filter(isCounted);
  const [won, defeats] = [endedIn(read, 'Victory'), endedIn(read, 'Defeat')];
  const turnsOf = (ended: readonly RunDigest[]): string =>
    spreadText(ended.flatMap(({ ending }) => (ending === null ? [] : [ending.turn]))) ?? '–';
  const shares = whole.flatMap(({ digest }) => {
    const share = lossShareOf(digest);
    return share === null ? [] : [100 * (1 - share)];
  });
  const panic = whole.flatMap(({ digest }) => digest.overTime.get('panic')?.[FIRST_TURNS - 1] ?? []);
  return [
    name,
    lost,
    shortRunId(launch.id),
    groupDigits(whole.length),
    percentText(won.length, whole.length),
    turnsOf(won),
    percentText(defeats.length, whole.length),
    turnsOf(defeats),
    spreadText(shares, 0, '%') ?? '–',
    spreadText(whole.flatMap(({ earned }) => earned ?? [])) ?? '–',
    spreadText(panic, 0, '%') ?? '–',
    reasonsText(defeats),
  ];
}

const asItIs: readonly Row[] =
  countedIn === null
    ? []
    : [
        {
          name: 'As it is, with Tactical combats',
          losses: 'as fought',
          launch: countedIn.launch,
          read: countedIn.read,
        },
      ];
say(
  '',
  'Campaigns whose Missions dice decide. The Autopilot AI plays them, so they only come close to a limit: somebody else',
  'could use the same Cheat better. A value stands in the middle of the Campaigns, with the range of the middle half',
  ...indented(
    columns(
      [
        [
          'Case',
          'Losses',
          'Launch',
          'Campaigns',
          'Victory',
          'in Turn',
          'Defeat',
          'in Turn',
          'Mission sites Won',
          `Money earned by T${FIRST_TURNS}`,
          `Panic at T${FIRST_TURNS}`,
          'Why Defeat',
        ],
        ...[...asItIs, ...rows].map(rowCells),
      ],
      [3, 4, 5, 6, 7, 8, 9, 10],
    ),
  ),
  '',
);

/** A Victory counts as possible where at least so many of the Campaigns are Won. */
const POSSIBLE_FROM = 0.1;

for (const lost of ['none', 'usual']) {
  const own = rows.filter(({ of: { known }, losses: has }) => has === lost && !known);
  const possible = own.filter(({ read }) => {
    const whole = read.filter(isCounted).length;
    return whole > 0 && endedIn(read, 'Victory').length / whole >= POSSIBLE_FROM;
  });
  const least = spreadOf(possible.map(({ of: { won } }) => won))?.least;
  if (own.length > 0) {
    say(
      `With ${lost === 'none' ? 'no losses' : 'the usual losses'}, a Victory is possible in at least 1 of 10 Campaigns ${least === undefined ? 'in none of these cases' : `with ${least}% of the Missions Won, and in no case with fewer`}.`,
    );
  }
}
const stopped = rows.flatMap(({ read }) => read.filter((run) => !isCounted(run))).length;
const missing = rows.reduce((sum, { launch, read }) => sum + launch.runs - read.length, 0);
if (stopped + missing > 0) {
  say(
    `The ${several(minutes, 'minute')} were up: ${several(stopped, 'Campaign')} had to be stopped or failed, and ${several(missing, 'Campaign')} never began. None of them is counted.`,
  );
}
say('', 'More of a launch, or of two beside each other: npm run autopilot:read -- <launch> [<launch>]');
