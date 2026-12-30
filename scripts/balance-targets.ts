/**
 * BPASS, Balance targets: lays each Balance target beside what was measured last with the same values: in the Limit
 * cases, in the Tactical combats of the newest Match-up run that still count and in those of the newest Odds sample, and in
 * the newest launches with as many Campaigns as each Balance tier needs. So one table tells how far the game is from being
 * balanced, and at which Balance tier the work begins. It also says when the Odds model has to learn anew, since the fights
 * from which it learned would go otherwise now.
 *
 * Usage: npm run balance:targets -- [options]
 *
 * - `--play limits,3,4`: plays these before it tells of them, the quickest first:
 *   - `limits`: the Limit cases, as `npm run balance:limits` plays them.
 *   - `1`: Match-ups in which the Weapons, the Armors, and the Explosives change. What still counts of the Match-up run that
 *     was begun last is taken over, unless `--seed` names another seed than it has.
 *   - `2`: an Odds sample of 300 teams. It tells how far the Combat rating and the odds are off, and `npm run odds:fit` finds
 *     the numbers of the Odds model in a larger one.
 *   - `3`: 12 Campaigns with Tactical combats, 100 Turns of each.
 *   - `4`: an Expectations run, i.e. 200 Campaigns whose Missions are settled quickly, each of at most 400 Turns.
 * - `--variant <name or file>`: with a Variant in place of the game; `variant-file.ts` says how one is named.
 * - `--seed <seed>`: that of whatever is played, so that two Variants meet the same luck.
 * - `--minutes 120`: how long all of it is played at most.
 * - `--fights 4`: how many Tactical combats each team of the Match-ups fights.
 * - `--by <name>` and `--folder <folder>`: as for `npm run autopilot:run`.
 *
 * Without `--play` it plays nothing, so it needs no approval, but for a few Tactical combats of a Match-up run or an Odds
 * sample since which the rules or the values of the game have changed: they are fought again to find out whether they still end
 * alike. With `--play` it is a Balancing run, which nobody starts before the Game designer has approved the Balancing request
 * for it.
 */
import './name-build.ts';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import { deepEqual } from '../src/engine/index.ts';
import {
  comparisonOf,
  goneOf,
  pairsRated,
  teamsCompared,
  type Comparison,
  type TeamCompared,
} from '../src/simulators/match-ups/comparing.ts';
import { MATCH_UPS, matchUpRunName } from '../src/simulators/match-ups/match-up-files.ts';
import type { ChangedKind, MatchUpRun, MatchUpTeam } from '../src/simulators/match-ups/match-up.ts';
import { countingWith } from '../src/simulators/match-ups/still-counts.ts';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import type { OddsSample, SampleFight } from '../src/simulators/odds-sample/odds-sample.ts';
import {
  isPlayedToItsLimit,
  shortRunId,
  type LaunchHead,
  type ResolvedBy,
  type RunHead,
} from '../src/simulators/runs/run.ts';
import { digestOf, type RunDigest } from '../src/simulators/runs/summary.ts';
import { diceOf, rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { several } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { goneLines, pairLines } from '../src/web/match-ups/lines.ts';
import { filesIn, readHead, runFilesOf, runsOfLaunch } from './autopilot-files.ts';
import { changedSince } from './build-here.ts';
import { countOption } from './count-option.ts';
import { isFoughtAlike, isSampleFoughtAlike } from './fought-alike.ts';
import { headNow } from './head-now.ts';
import { FIRST_TURNS, earnedIn, valuesOfCase } from './limit-cases.ts';
import { keptIds, keptIn } from './kept-files.ts';
import { fightsThatCount, oddsFightsOf, partToTestBy, type OddsFight } from './odds-fights.ts';
import { foretoldOf, largestGap, oddsByModel } from './odds-gaps.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import {
  MANY_LOSSES,
  TARGETS,
  TIERS,
  exactly,
  isVictory,
  leastWonOf,
  middleAfter,
  responsesWon,
  shareOf,
  throughLosses,
  verdictOf,
  victoryTurnOf,
  type Measured,
  type Target,
  type Tier,
} from './targets.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    play: { type: 'string', default: '' },
    variant: { type: 'string' },
    seed: { type: 'string' },
    minutes: { type: 'string', default: '120' },
    fights: { type: 'string', default: '4' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const wanted = new Set(
  values.play
    .split(',')
    .map((given) => given.trim())
    .filter((given) => given !== '')
    .map((given) => {
      const tier = (Object.keys(TIERS) as Tier[]).find((each) => each === given);
      if (tier === undefined) {
        throw new Error(`--play takes limits, 1, 2, 3, and 4, with commas, not ${given}.`);
      }
      return tier;
    }),
);
const minutes = countOption('minutes', values.minutes);
const fights = countOption('fights', values.fights);
const folder = recordingsFolder(values.folder);
const tried = values.variant === undefined ? undefined : variantNamed(values.variant, folder);
if (tried?.cheats !== undefined) {
  throw new Error(
    `The Balance targets hold for the game without a Cheat, and the Variant ${tried.name} has one.`,
  );
}
const gdrs = gdrsWith(rulesVariantOf(tried));

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

/* What was played with the same values */

/** The tiers that are measured by Campaigns: by how many, for how many Turns, and whether their Missions are fought. */
type ByCampaigns = Extract<Tier, '3' | '4'>;
const CAMPAIGNS: Readonly<
  Record<ByCampaigns, { readonly runs: number; readonly turns: number; readonly combats: ResolvedBy }>
> = {
  3: { runs: 12, turns: FIRST_TURNS, combats: 'tactical' },
  4: { runs: 200, turns: 400, combats: 'settled' },
};

/** The launches of the folder, that made last first. */
const launchesNow = (): readonly LaunchHead[] =>
  filesIn(folder).flatMap((file) => {
    const kept = file.kind === 'launch' ? readHead(folder, file) : null;
    return kept?.kind === 'launch' ? [kept.head] : [];
  });

/** Whether a launch has the values that are asked about, or those by which a Limit case is played with them. */
const hasValues = ({ ai, variant }: LaunchHead, isKnown = false): boolean =>
  ai === AUTOPILOT_AIS[0]?.id && deepEqual(variant?.values ?? {}, valuesOfCase(tried?.values ?? {}, isKnown));

const isOver = (head: RunHead): boolean => head.state === 'ended' || isPlayedToItsLimit(head);
/** The heads of the runs of a launch that were played to the end. */
const headsOf = (launch: LaunchHead): readonly RunHead[] =>
  runFilesOf(folder, launch.id).flatMap((file) => {
    const kept = readHead(folder, file);
    return kept?.kind === 'run' && isOver(kept.head) ? [kept.head] : [];
  });

/** The launches that do not count, since some of their runs were stopped: the longest ones, so the others tell wrongly. */
const cutOff = new Set<string>();
function isWhole(launch: LaunchHead): boolean {
  const whole = headsOf(launch).length >= launch.runs;
  if (!whole) {
    cutOff.add(shortRunId(launch.id));
  }
  return whole;
}

/** The newest launch that measures a tier; undefined where there is none. */
const launchOf = (tier: ByCampaigns): LaunchHead | undefined =>
  launchesNow().find((launch) => {
    const { runs, turns, combats } = CAMPAIGNS[tier];
    return (
      hasValues(launch) &&
      launch.variant?.cheats === undefined &&
      launch.combats === combats &&
      launch.runs >= runs &&
      (launch.turns ?? Infinity) >= turns &&
      isWhole(launch)
    );
  });

const buildNow = headNow().gameBuild;
/** The files by which a Campaign may go otherwise now; null where nobody can tell. */
const changedAfter = (gameBuild: string): readonly string[] | null =>
  gameBuild === buildNow ? [] : changedSince(gameBuild);

/* Playing */

/** The kinds of Items that have prices. */
const ITEMS = [
  { kind: 'weapons', name: 'Weapons' },
  { kind: 'armors', name: 'Armors' },
  { kind: 'explosives', name: 'Explosives' },
] as const;

/** Has another command play, and gives with what it ended. */
const ended = (command: string, options: readonly string[]): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(import.meta.dirname, `${command}.ts`), ...options], {
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', resolve);
  });

const why = (tier: Tier): readonly string[] => ['--why', `Balance targets: ${TIERS[tier]}`];
const campaigns = (tier: ByCampaigns): readonly string[] => {
  const { runs, turns, combats } = CAMPAIGNS[tier];
  return [...why(tier), '--runs', String(runs), '--turns', String(turns), '--combats', combats];
};
/** The kinds of Items that have prices are changed, and what still counts of the run that was begun last is taken over. */
function matchUps(): readonly string[] {
  const [last] = keptIds(folder, MATCH_UPS);
  const seed = last === undefined ? undefined : keptIn(folder, MATCH_UPS, last)?.head.seed;
  return [
    ...why('1'),
    ...['--change', ITEMS.map(({ kind }) => kind).join(','), '--fights', String(fights)],
    ...(last === undefined || seed === undefined || (values.seed ?? seed) !== seed
      ? []
      : ['--take-over', matchUpRunName(last)]),
  ];
}

/** The Limit cases need Tactical combats of the game as it is, which those of tier 3 are, where they are there. */
function limits(): readonly string[] {
  const launch = launchOf('3');
  return launch === undefined || changedAfter(launch.gameBuild)?.length !== 0
    ? []
    : ['--counted-in', shortRunId(launch.id)];
}

/** So many teams of an Odds sample fight for tier 2: enough to see what is broken. */
const SAMPLE_FIGHTS = 300;

/** What plays each tier, the quickest first. */
const PLAYED: readonly {
  readonly tier: Tier;
  readonly command: string;
  readonly options: () => readonly string[];
}[] = [
  { tier: '4', command: 'autopilot-run', options: () => campaigns('4') },
  { tier: '3', command: 'autopilot-run', options: () => campaigns('3') },
  { tier: 'limits', command: 'balance-limits', options: limits },
  { tier: '1', command: 'match-ups', options: matchUps },
  { tier: '2', command: 'odds-sample', options: () => [...why('2'), '--fights', String(SAMPLE_FIGHTS)] },
];

if (wanted.size > 0) {
  // The commands that it starts play in the same turn.
  await myTurn();
  const until = Date.now() + minutes * 60_000;
  for (const { tier, command, options } of PLAYED) {
    if (!wanted.has(tier)) {
      continue;
    }
    const left = Math.floor((until - Date.now()) / 60_000);
    if (left < 1) {
      say(`The time was up before ${TIERS[tier]} could be played.`, '');
      continue;
    }
    const code = await ended(command, [
      ...options(),
      ...['--minutes', String(left), '--folder', folder],
      ...(['variant', 'seed', 'by'] as const).flatMap((name) => {
        const value = values[name];
        return value === undefined ? [] : [`--${name}`, value];
      }),
    ]);
    say('');
    if (code !== 0) {
      say(`${TIERS[tier]} could not be played as it should have been; see above.`, '');
      process.exitCode = 1;
    }
  }
}

/* What is told of each Balance target */

/** A Balance target beside what was measured of it. */
interface Line {
  readonly tier: Tier;
  readonly what: string;
  readonly target: Target;
  /** Null where nothing was measured that still counts. */
  readonly measured: Measured | null;
  readonly unit?: '%';
  /** In place of the number alone, e.g. "19 of 55 pairs". */
  readonly text?: string;
  /** By what it was measured, e.g. "k3f9, 12 Campaigns". */
  readonly by?: string;
}

const notes = new Set<string>();

/** A launch by its name, with a star where the game has changed since it was played. */
function named(launch: LaunchHead): string {
  const name = shortRunId(launch.id);
  const changed = changedAfter(launch.gameBuild);
  if (changed?.length === 0) {
    return name;
  }
  notes.add(
    `* ${name} was played by the Game build ${launch.gameBuild}. ` +
      (changed === null
        ? 'What has changed in the game since then cannot be told.'
        : `Since then ${several(changed.length, 'file')} ${changed.length === 1 ? 'has' : 'have'} changed by which a Campaign may go otherwise now, e.g. ${changed[0]}.`),
  );
  return `${name}*`;
}

/* The Limit cases */

/** The launches of the Limit cases, that made last first, each with its dice. */
const byDice = launchesNow().flatMap((launch) => {
  const dice = diceOf(launch.variant);
  return dice !== undefined && (hasValues(launch) || hasValues(launch, true)) ? [{ launch, dice }] : [];
});

function limitLine(): Line {
  const usual = byDice.filter(
    ({ launch, dice }) => dice.losses !== undefined && hasValues(launch) && isWhole(launch),
  );
  const [newest] = usual;
  // Cases with other losses were played for another reason, or before the usual ones were counted anew.
  const cases = usual.filter(
    ({ dice }, at) =>
      deepEqual(dice.losses, newest?.dice.losses) &&
      usual.findIndex((other) => other.dice.won === dice.won) === at,
  );
  const least = leastWonOf(
    cases.map(({ launch, dice: { won } }) => {
      const heads = headsOf(launch);
      return { won, campaigns: heads.length, victories: heads.filter(isVictory).length };
    }),
  );
  const shares = cases.map(({ dice: { won } }) => won).sort((a, b) => b - a);
  return {
    tier: 'limits',
    what: 'Fewest Missions Won with which a Campaign can end in Victory',
    target: TARGETS.leastWon,
    measured: least,
    unit: '%',
    ...(least?.value === Infinity ? { text: 'in none of the cases' } : {}),
    ...(newest === undefined ? {} : { by: `${named(newest.launch)}, cases ${shares.join(', ')}` }),
  };
}

/* The Match-ups */

/** So many Tactical combats of each team, at every kind of Mission site, tell that all is right, and not only what is wrong. */
const COMBATS_EACH = 4;

/** Whether a run is full, by how many Combats each of its teams has; of a kind, only the teams that show it have to be. */
const isFull = (
  { matchUps: fought, leftOut }: MatchUpRun,
  teams: readonly { readonly team: MatchUpTeam; readonly combats: number }[],
  kind?: ChangedKind,
): boolean =>
  gdrs.missionSiteArchetypes.every(({ id }) => [...fought, ...leftOut].some(({ site }) => site === id)) &&
  teams.every(
    ({ team, combats }) =>
      combats >= COMBATS_EACH || (kind !== undefined && team.shows.every((change) => change.kind !== kind)),
  );

/** What a Match-up run tells of the values that are asked about. */
interface Told {
  readonly name: string;
  readonly comparison: Comparison;
  readonly isFull: (kind?: ChangedKind) => boolean;
  /** What of it no longer counts. */
  readonly gone: readonly string[];
}

const runs = keptIds(folder, MATCH_UPS).flatMap((id) => keptIn(folder, MATCH_UPS, id) ?? []);
const told = new Map<MatchUpRun, Told | null>();

/** Null where none of the Combats of a run still counts. */
function toldBy(run: MatchUpRun): Told | null {
  const before = told.get(run);
  if (before !== undefined) {
    return before;
  }
  const name = matchUpRunName(run.head.id);
  let own: Told | null = null;
  if (isFoughtAlike(run)) {
    const teams = teamsCompared(run, gdrs, countingWith(run, tried ?? null, gdrs));
    const comparison = comparisonOf(teams, gdrs);
    const counted = teams.map(({ team, fought }: TeamCompared) => ({ team, combats: fought }));
    own =
      comparison === null
        ? null
        : {
            name,
            comparison,
            isFull: (kind) => isFull(run, counted, kind),
            gone: goneLines(goneOf(teams)).map((line) => `${name}: ${line}`),
          };
  } else {
    notes.add(`${name} does not count: this Game build fights otherwise than ${run.head.gameBuild}.`);
  }
  told.set(run, own);
  return own;
}

/** The newest run that is full of a kind with all that still counts of it, and else the one of which the most still counts. */
function matchUpsWith(kind: ChangedKind): Told | null {
  let best: Told | null = null;
  for (const run of runs.filter(({ head }) => head.kinds.includes(kind))) {
    const all = run.matchUps.flatMap(({ teams }) =>
      teams.map((team) => ({ team, combats: team.combats.length })),
    );
    const most = best?.comparison.all.fought ?? 0;
    // Whether the Combats of a run still count may take a while to find out, so it is asked only where it matters.
    if (!isFull(run, all, kind) && all.reduce((sum, { combats }) => sum + combats, 0) <= most) {
      continue;
    }
    const own = toldBy(run);
    if (own?.comparison.things.some((things) => things.kind === kind) !== true) {
      continue;
    }
    if (own.isFull(kind)) {
      best = own;
      break;
    }
    if (own.comparison.all.fought > most) {
      best = own;
    }
  }
  best?.gone.forEach((line) => notes.add(line));
  return best;
}

const wrong: string[] = [];

const itemLines = (): readonly Line[] => {
  const all = ITEMS.map(({ kind, name }) => {
    const pairs = pairsRated(kind, gdrs);
    const found = matchUpsWith(kind);
    const compared = found?.comparison.pairs.filter((pair) => pair.kind === kind) ?? [];
    return { name, pairs, found, compared, isAll: found?.isFull(kind) === true };
  });
  const listed = (title: string, some: Parameters<typeof pairLines>[0]): void => {
    if (some.length > 0) {
      wrong.push(`${title}:`, ...indented(pairLines(some, gdrs)));
    }
  };
  return [
    ...all.map(({ name, pairs, found, compared, isAll }): Line => {
      const what = `${name}: costs more, but wins less`;
      const less = compared.filter(({ winsLess }) => winsLess);
      const sure = less.filter(({ isSure }) => isSure);
      listed(what, sure);
      listed(
        `${what}, perhaps only by chance`,
        less.filter(({ isSure }) => !isSure),
      );
      return {
        tier: '1',
        what,
        target: TARGETS.winsLess,
        measured:
          found === null
            ? null
            : { value: less.length, from: sure.length, to: isAll ? less.length : pairs.length },
        text: `${less.length} of ${several(compared.length, 'pair')}`,
        ...(found === null
          ? {}
          : { by: `${found.name}, ${several(found.comparison.all.fought, 'Tactical combat')}` }),
      };
    }),
    ...all.map(({ name, pairs }): Line => {
      const what = `${name}: costs more, but its Combat rating is not higher`;
      const no = pairs.filter(({ isRatedNoHigher }) => isRatedNoHigher);
      listed(what, no);
      return {
        tier: '1',
        what,
        target: TARGETS.ratedNoHigher,
        measured: exactly(no.length),
        text: `${no.length} of ${several(pairs.length, 'pair')}`,
        by: 'the values themselves',
      };
    }),
  ];
};

/* The Odds samples */

const counted = new Map<OddsSample, readonly SampleFight[]>();
/** The fights of a sample that still tell of the game with the values that are asked about: none, where the rules changed. */
async function countedOf(sample: OddsSample): Promise<readonly SampleFight[]> {
  const known =
    counted.get(sample) ??
    ((await isSampleFoughtAlike(sample)) ? fightsThatCount(sample, tried ?? null, gdrs) : []);
  counted.set(sample, known);
  return known;
}

/** ODDS, When it has to learn anew: notes it where fights from which the Odds model learned would go otherwise now. */
async function noteWhatWasLearned(samples: readonly OddsSample[]): Promise<void> {
  const { learnedFrom } = gdrs.oddsModel;
  const own = samples.find(({ head }) => oddsSampleName(head.id) === learnedFrom);
  if (own === undefined) {
    notes.add(
      `The Odds model learned from ${learnedFrom}, which the folder does not hold. So nobody can tell whether its fights would go otherwise now.`,
    );
    return;
  }
  const gone = own.fights.length - (await countedOf(own)).length;
  if (gone > 0) {
    notes.add(
      `The Odds model has to learn anew: ${groupDigits(gone)} of the ${groupDigits(own.fights.length)} Tactical combats of ${learnedFrom} would go otherwise now. ` +
        'So another Odds sample has to be fought, and npm run odds:fit has to find the numbers in it.',
    );
  }
}

async function forecastLines(): Promise<readonly Line[]> {
  const samples = keptIds(folder, ODDS_SAMPLES).flatMap((id) => keptIn(folder, ODDS_SAMPLES, id) ?? []);
  await noteWhatWasLearned(samples);
  let tests: readonly OddsFight[] = [];
  let by = {};
  for (const sample of samples) {
    tests = oddsFightsOf({ fights: await countedOf(sample) }, gdrs, partToTestBy(sample, gdrs));
    if (tests.length > 0) {
      by = {
        by: `${oddsSampleName(sample.head.id)}, ${several(tests.length, 'Tactical combat')} to test by`,
      };
      break;
    }
  }
  const foretold = foretoldOf(tests, oddsByModel(tests, gdrs.oddsModel), gdrs);
  return [
    {
      tier: '2',
      what: 'Combat rating off the most, in wins of 100 Combats',
      target: TARGETS.ratingOff,
      measured: largestGap(foretold, 'rating'),
      ...by,
    },
    {
      tier: '2',
      what: 'Odds of a Mission off the most, in wins of 100 Combats',
      target: TARGETS.oddsOff,
      measured: largestGap(foretold, 'odds'),
      ...by,
    },
  ];
}

/* The Campaigns */

/** What is read of a Campaign that counts. */
interface Campaign {
  readonly digest: RunDigest;
  readonly earned: number | null;
}

function campaignsOf(tier: ByCampaigns): {
  readonly by?: string;
  readonly digests: readonly RunDigest[];
  readonly all: readonly Campaign[];
} {
  const launch = launchOf(tier);
  const all =
    launch === undefined
      ? []
      : runsOfLaunch(folder, launch.id, (run): Campaign => ({
          digest: digestOf(run),
          earned: earnedIn(run.body.turns),
        })).filter(({ digest }) => digest.leftOut === null);
  return {
    all,
    digests: all.map(({ digest }) => digest),
    ...(launch === undefined ? {} : { by: `${named(launch)}, ${several(all.length, 'Campaign')}` }),
  };
}

const early = campaignsOf('3');
const whole = campaignsOf('4');

const campaignLines = (): readonly Line[] => {
  const first = {
    tier: '3',
    unit: '%',
    ...(early.by === undefined ? {} : { by: early.by }),
  } as const;
  const last = { tier: '4', ...(whole.by === undefined ? {} : { by: whole.by }) } as const;
  const { length: count } = whole.digests;
  return [
    {
      ...first,
      what: `Panic after Turn ${FIRST_TURNS}`,
      target: TARGETS.panic,
      measured: middleAfter(early.digests, 'panic', FIRST_TURNS),
    },
    {
      ...first,
      what: 'Response Mission sites of operation level 3 whose Mission is Won',
      target: TARGETS.responsesWon,
      measured: responsesWon(early.digests, 3, FIRST_TURNS),
    },
    {
      ...first,
      what: `Agents who wear Armor after Turn ${FIRST_TURNS}`,
      target: TARGETS.armored,
      measured: middleAfter(early.digests, 'armored', FIRST_TURNS),
    },
    {
      ...last,
      unit: '%',
      what: 'Campaigns won',
      target: TARGETS.victories,
      measured: shareOf(whole.digests.filter(isVictory).length, count),
    },
    {
      ...last,
      what: 'Turn of the Victory',
      target: TARGETS.victoryTurn,
      measured: victoryTurnOf(whole.digests),
    },
    {
      ...last,
      what: `Campaigns won with at most ${100 - MANY_LOSSES}% of the Missions Won`,
      target: TARGETS.throughLosses,
      measured: count === 0 ? null : throughLosses(whole.digests),
    },
  ];
};

/* The table */

const numberText = (value: number, unit = ''): string => `${groupDigits(Math.round(value))}${unit}`;

function targetText({ least, most }: Target, unit = ''): string {
  if (most === undefined) {
    return `at least ${numberText(least ?? 0, unit)}`;
  }
  return least !== undefined
    ? `${numberText(least, unit)} to ${numberText(most, unit)}`
    : most === 0
      ? 'none'
      : `at most ${numberText(most, unit)}`;
}

/** Between which values chance lets the true one lie, e.g. " (30% to 45%)"; nothing where chance has no part in it. */
function rangeText({ from, to }: Measured, unit = ''): string {
  if (from === to) {
    return '';
  }
  return from === -Infinity
    ? ' (too few to tell)'
    : to === Infinity
      ? ` (from ${numberText(from, unit)} on)`
      : ` (${numberText(from, unit)} to ${numberText(to, unit)})`;
}

const lines = [limitLine(), ...itemLines(), ...(await forecastLines()), ...campaignLines()];
say(
  `The Balance targets with ${tried === undefined ? 'the values of the game' : `the Variant ${tried.name}`}, and what was measured last`,
  ...indented(
    columns([
      ['Balance tier', 'What is measured', 'Target', 'Measured', '', 'By'],
      ...lines.map(({ tier, what, target, measured, unit, text, by = '' }) => [
        TIERS[tier],
        what,
        targetText(target, unit),
        measured === null ? '–' : (text ?? numberText(measured.value, unit) + rangeText(measured, unit)),
        measured === null ? 'not measured' : verdictOf(target, measured),
        by,
      ]),
    ]),
  ),
  '',
  'In brackets: between which values the true one lies in 95 of 100 cases. Open: too little was played to tell.',
  ...notes,
  ...(cutOff.size === 0
    ? []
    : [
        `Not counted, since not all of their Campaigns were played to the end, and the longest are missing: ${[...cutOff].join(', ')}.`,
      ]),
  '',
);
if (wrong.length > 0) {
  say(...wrong, '');
}

/* No Campaign without a Cheat may do better than the best Limit case. */

const least = (all: readonly number[]): number | null => (all.length === 0 ? null : Math.min(...all));
const most = (all: readonly number[]): number | null => (all.length === 0 ? null : Math.max(...all));
const turnsOf = (all: readonly Pick<RunHead, 'ending'>[]): readonly number[] =>
  all.flatMap(({ ending }) => (ending?.ending === 'Victory' ? [ending.turn] : []));

const played = [...early.all, ...whole.all];
if (byDice.length > 0 && played.length > 0) {
  const best = byDice.filter(({ dice }) => dice.won === 100 && dice.losses === undefined);
  const richest = best.flatMap(({ launch }) =>
    runsOfLaunch(folder, launch.id, (run) => earnedIn(run.body.turns)).flatMap((earned) => earned ?? []),
  );
  const checks = [
    {
      what: 'the earliest Victory, in Turn',
      own: least(turnsOf(played.map(({ digest }) => digest))),
      limit: least(turnsOf(byDice.flatMap(({ launch }) => headsOf(launch)))),
      isBetter: (own: number, limit: number) => own < limit,
    },
    {
      what: `the most money by Turn ${FIRST_TURNS}`,
      own: most(played.flatMap(({ earned }) => earned ?? [])),
      limit: most(richest),
      isBetter: (own: number, limit: number) => own > limit,
    },
  ].flatMap(({ what, own, limit, isBetter }) =>
    own === null || limit === null
      ? []
      : [
          {
            text: `${what}: ${numberText(own)}, against ${numberText(limit)}`,
            isWrong: isBetter(own, limit),
          },
        ],
  );
  if (checks.length > 0) {
    say(
      checks.some(({ isWrong }) => isWrong)
        ? 'A Campaign without a Cheat did better than the best Limit case, so there is a mistake to be found first:'
        : 'No Campaign without a Cheat did better than the best Limit case:',
      ...indented(checks.map(({ text }) => text)),
      '',
    );
  }
}

const tiersWith = (is: (line: Line) => boolean): readonly Tier[] => [
  ...new Set(lines.filter(is).map(({ tier }) => tier)),
];
const isMissed = ({ target, measured }: Line): boolean =>
  measured !== null && verdictOf(target, measured) === 'missed';
const [first] = tiersWith(isMissed);
const unknown = tiersWith(({ measured }) => measured === null);
say(
  ...(first === undefined ? [] : [`The first that misses a Balance target: ${TIERS[first]}`]),
  ...(unknown.length === 0
    ? []
    : [
        `Not all measured: ${unknown.map((tier) => TIERS[tier]).join(', ')}. Once the Game designer has approved it, --play ${unknown.join(',')} plays them.`,
      ]),
  'More of a launch: npm run autopilot:read -- <name>. More of a Match-up run: npm run rating:compare -- <name>. More of an Odds sample: npm run odds:compare -- <name>',
);
