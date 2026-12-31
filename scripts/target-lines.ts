/**
 * BPASS, Balance targets: lays each Balance target beside what the folder holds that was played with the same values: the
 * Limit cases, the Tactical combats of a Match-up run and of an Odds sample that still count, and the Campaigns of a launch
 * that has as many of them as a Balance tier needs. `balance-targets.ts` prints it, and `balance-pass.ts` tells by it
 * whether a Variant is closer to a Balance target than the game. It plays nothing but a few of the kept Tactical combats,
 * where the rules or the values of the game have changed since they were fought.
 */
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import { deepEqual } from '../src/engine/index.ts';
import type { GdrCatalog } from '../src/gdr/index.ts';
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
  seedOfLaunch,
  shortRunId,
  type LaunchHead,
  type ResolvedBy,
  type RunHead,
} from '../src/simulators/runs/run.ts';
import { digestOf, type RunDigest } from '../src/simulators/runs/summary.ts';
import { diceOf, rulesVariantOf, type Variant } from '../src/simulators/variants/variant.ts';
import { several } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { goneLines, pairLines } from '../src/web/match-ups/lines.ts';
import { filesIn, readHead, runFilesOf, runsOfLaunch } from './autopilot-files.ts';
import { changedSince } from './build-here.ts';
import { isFoughtAlike, isSampleFoughtAlike } from './fought-alike.ts';
import { headNow } from './head-now.ts';
import { keptIds, keptIn } from './kept-files.ts';
import { FIRST_TURNS, earnedIn, valuesOfCase } from './limit-cases.ts';
import { fightsThatCount, oddsFightsOf, partToTestBy, type OddsFight } from './odds-fights.ts';
import { foretoldOf, largestGap, oddsByModel } from './odds-gaps.ts';
import {
  TIERS,
  exactly,
  isVictory,
  leastWonOf,
  middleAfter,
  responsesWon,
  shareOf,
  targetOf,
  throughLosses,
  verdictOf,
  victoryTurnOf,
  type Measured,
  type TargetId,
  type Tier,
} from './targets.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith } from './variant-file.ts';

/**
 * BPASS, Three gates for a Variant: with how much a Balance tier is measured. A small sample is enough to drop a Variant
 * that is clearly worse, and only the full one tells that a Balance target is met.
 */
export type Size = 'small' | 'full';

/** The tiers that are measured by Campaigns: by how many, for how many Turns, and whether their Missions are fought. */
export type ByCampaigns = Extract<Tier, '3' | '4'>;
export const CAMPAIGNS: Readonly<
  Record<
    Size,
    Readonly<
      Record<ByCampaigns, { readonly runs: number; readonly turns: number; readonly combats: ResolvedBy }>
    >
  >
> = {
  small: {
    3: { runs: 40, turns: FIRST_TURNS, combats: 'settled' },
    4: { runs: 40, turns: 400, combats: 'settled' },
  },
  full: {
    3: { runs: 12, turns: FIRST_TURNS, combats: 'tactical' },
    4: { runs: 200, turns: 400, combats: 'settled' },
  },
};

/** The shares of the Missions Won of the Limit cases, in percent, and with how many Campaigns each is played. */
export const LIMITS: Readonly<Record<Size, { readonly cases: string; readonly runs: number }>> = {
  small: { cases: '90,80,70,60', runs: 10 },
  full: { cases: '0,100-known,100,90,80,70,60,50', runs: 40 },
};

/** So many Tactical combats of each team, at every kind of Mission site, tell of the Items. */
export const FIGHTS_EACH: Readonly<Record<Size, number>> = { small: 1, full: 4 };

/** So many teams of an Odds sample fight: the full one shows what is badly wrong. */
export const SAMPLE_FIGHTS: Readonly<Record<Size, number>> = { small: 100, full: 300 };

/** The kinds of Items that have prices. */
export const ITEMS = ['weapons', 'armors', 'explosives'] as const;

/** What was measured of a Balance target. */
export interface TargetLine {
  readonly id: TargetId;
  /** Null where nothing was measured that still counts. */
  readonly measured: Measured | null;
  /** In place of the number alone, e.g. "19 of 55 pairs". */
  readonly text?: string;
  /** By what it was measured, e.g. "k3f9, 12 Campaigns". */
  readonly by?: string;
  /** The Game build that played that. */
  readonly gameBuild?: string;
}

/** A Campaign that counts. */
export interface CountedCampaign {
  /** Its number in its launch, by which another launch with the same seed played the same Campaign. */
  readonly place: number;
  readonly digest: RunDigest;
  readonly earned: number | null;
}

/** What is told, and of what. */
export interface Asked {
  readonly folder: string;
  /** Undefined for the game as it is. */
  readonly tried?: Variant | undefined;
  /** Only what was played with this seed counts; anything where it is not given. */
  readonly seed?: string | undefined;
  readonly size?: Size;
  /** All of them where it is not given. */
  readonly tiers?: readonly Tier[];
}

export interface TargetsTold {
  readonly lines: readonly TargetLine[];
  /** The tiers that were played by the game as it is now, and with as much as the size asks. */
  readonly whole: ReadonlySet<Tier>;
  readonly campaigns: Readonly<Record<ByCampaigns, readonly CountedCampaign[]>>;
  /** The launches of the Limit cases, that made last first. */
  readonly limitCases: readonly LimitLaunch[];
  /** What has to be known beside the numbers, and which Items are out of line, for a reader. */
  readonly notes: readonly string[];
  readonly outOfLine: readonly string[];
}

/* The launches of the folder */

/** Those with the values that are asked about, that made last first. */
const launchesIn = (folder: string): readonly LaunchHead[] =>
  filesIn(folder).flatMap((file) => {
    const kept = file.kind === 'launch' ? readHead(folder, file) : null;
    return kept?.kind === 'launch' ? [kept.head] : [];
  });

/** Whether a launch has the values that are asked about, or those by which a Limit case is played with them. */
const hasValues = ({ ai, variant }: LaunchHead, tried: Variant | undefined, isKnown = false): boolean =>
  ai === AUTOPILOT_AIS[0]?.id && deepEqual(variant?.values ?? {}, valuesOfCase(tried?.values ?? {}, isKnown));

const isOver = (head: RunHead): boolean => head.state === 'ended' || isPlayedToItsLimit(head);
/** The heads of the runs of a launch that were played to the end. */
const headsOf = (folder: string, launch: LaunchHead): readonly RunHead[] =>
  runFilesOf(folder, launch.id).flatMap((file) => {
    const kept = readHead(folder, file);
    return kept?.kind === 'run' && isOver(kept.head) ? [kept.head] : [];
  });

let buildNow: string | null = null;
function gameBuildNow(): string {
  buildNow ??= headNow().gameBuild;
  return buildNow;
}
/** The files by which a Campaign may go otherwise now; null where nobody can tell. */
export function changedAfter(gameBuild: string): readonly string[] | null {
  return gameBuild === gameBuildNow() ? [] : changedSince(gameBuild);
}

/** Whether the runs of a launch had the seed that is asked about, by the first of them. */
const hasSeed = ([head]: readonly RunHead[], { runs }: LaunchHead, seed: string | undefined): boolean =>
  seed === undefined || (head !== undefined && seedOfLaunch(head, runs) === seed);

/** The newest launch that measures a tier; undefined where there is none. `cutOff` hears of each that was stopped. */
export function launchThatMeasures(
  tier: ByCampaigns,
  { folder, tried, seed, size = 'full' }: Asked,
  cutOff: (launch: LaunchHead) => void = () => undefined,
): LaunchHead | undefined {
  const { runs, turns, combats } = CAMPAIGNS[size][tier];
  return launchesIn(folder).find((launch) => {
    if (
      !hasValues(launch, tried) ||
      launch.variant?.cheats !== undefined ||
      launch.combats !== combats ||
      launch.runs < runs ||
      (launch.turns ?? Infinity) < turns
    ) {
      return false;
    }
    const heads = headsOf(folder, launch);
    if (!hasSeed(heads, launch, seed)) {
      return false;
    }
    // Where some of its runs were stopped, those are the longest ones, so the others tell wrongly.
    const isWhole = heads.length >= launch.runs;
    if (!isWhole) {
      cutOff(launch);
    }
    return isWhole;
  });
}

/* The Limit cases */

/** A launch of a Limit case, with its Assumed odds. */
interface LimitLaunch {
  readonly launch: LaunchHead;
  readonly dice: NonNullable<ReturnType<typeof diceOf>>;
}

const limitLaunches = ({ folder, tried }: Asked): readonly LimitLaunch[] =>
  launchesIn(folder).flatMap((launch) => {
    const dice = diceOf(launch.variant);
    return dice !== undefined && (hasValues(launch, tried) || hasValues(launch, tried, true))
      ? [{ launch, dice }]
      : [];
  });

/** The Balance targets, each beside what was measured of it. */
export async function targetsTold(asked: Asked): Promise<TargetsTold> {
  const { folder, tried, seed, size = 'full', tiers = Object.keys(TIERS) as Tier[] } = asked;
  const gdrs = gdrsWith(rulesVariantOf(tried));
  const notes = new Set<string>();
  const outOfLine: string[] = [];
  const whole = new Set<Tier>();
  const stopped = new Set<string>();
  const cutOff = ({ id }: LaunchHead): void => {
    stopped.add(shortRunId(id));
  };

  /** A launch by its name, with a star where the game has changed since it was played. */
  const named = (launch: LaunchHead): string => {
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
  };
  const isUnchanged = ({ gameBuild }: LaunchHead): boolean => changedAfter(gameBuild)?.length === 0;

  const byDice = tiers.includes('limits') ? limitLaunches(asked) : [];
  const limitLines = (): readonly TargetLine[] => {
    const usual = byDice.filter(({ launch, dice }) => {
      if (dice.losses === undefined || !hasValues(launch, tried)) {
        return false;
      }
      const heads = headsOf(folder, launch);
      const isWhole = heads.length >= launch.runs;
      if (!isWhole) {
        cutOff(launch);
      }
      return isWhole && launch.runs >= LIMITS[size].runs && hasSeed(heads, launch, seed);
    });
    const [newest] = usual;
    // Cases with other losses were played for another reason, or before the usual ones were counted anew.
    const cases = usual.filter(
      ({ dice }, at) =>
        deepEqual(dice.losses, newest?.dice.losses) &&
        usual.findIndex((other) => other.dice.won === dice.won) === at,
    );
    const least = leastWonOf(
      cases.map(({ launch, dice: { won } }) => {
        const heads = headsOf(folder, launch);
        return { won, campaigns: heads.length, victories: heads.filter(isVictory).length };
      }),
    );
    const shares = cases.map(({ dice: { won } }) => won).sort((a, b) => b - a);
    const needed = LIMITS[size].cases.split(',').filter((each) => !each.endsWith('-known'));
    if (
      cases.every(({ launch }) => isUnchanged(launch)) &&
      needed.every((share) => shares.includes(Number(share)))
    ) {
      whole.add('limits');
    }
    return [
      {
        id: 'least-won',
        measured: least,
        ...(least?.value === Infinity ? { text: 'in none of the cases' } : {}),
        ...(newest === undefined
          ? {}
          : {
              by: `${named(newest.launch)}, cases ${shares.join(', ')}`,
              gameBuild: newest.launch.gameBuild,
            }),
      },
    ];
  };

  const within = { folder, tried, seed, size, gdrs, notes };
  const itemsTold = tiers.includes('1') ? itemLines({ ...within, outOfLine }) : null;
  if (itemsTold?.isWhole === true) {
    whole.add('1');
  }
  const forecasts = tiers.includes('2') ? await forecastLines(within) : null;
  if (forecasts?.isWhole === true) {
    whole.add('2');
  }

  const campaignsOf = (tier: ByCampaigns) => {
    const launch = tiers.includes(tier) ? launchThatMeasures(tier, asked, cutOff) : undefined;
    if (launch === undefined) {
      return { all: [] };
    }
    const all = runsOfLaunch(folder, launch.id, (run): CountedCampaign => ({
      place: run.head.place,
      digest: digestOf(run),
      earned: earnedIn(run.body.turns),
    })).filter(({ digest }) => digest.leftOut === null);
    if (isUnchanged(launch)) {
      whole.add(tier);
    }
    return {
      all,
      by: `${named(launch)}, ${several(all.length, 'Campaign')}`,
      gameBuild: launch.gameBuild,
    };
  };
  const [early, late] = [campaignsOf('3'), campaignsOf('4')];
  const lines = [
    ...(tiers.includes('limits') ? limitLines() : []),
    ...(itemsTold?.lines ?? []),
    ...(forecasts?.lines ?? []),
    ...(tiers.includes('3') ? earlyLines(early) : []),
    ...(tiers.includes('4') ? wholeLines(late) : []),
  ];
  if (stopped.size > 0) {
    notes.add(
      `Not counted, since not all of their Campaigns were played to the end, and the longest are missing: ${[...stopped].join(', ')}.`,
    );
  }
  return {
    lines,
    whole,
    campaigns: { 3: early.all, 4: late.all },
    limitCases: byDice,
    notes: [...notes],
    outOfLine,
  };
}

/** What the lines of a tier need of what is asked, and where they put what has to be known beside them. */
interface Within {
  readonly folder: string;
  readonly tried: Variant | undefined;
  readonly seed: string | undefined;
  readonly size: Size;
  readonly gdrs: GdrCatalog;
  readonly notes: Set<string>;
}

interface LinesOfTier {
  readonly lines: readonly TargetLine[];
  /** Whether it was played with as much as the size asks. */
  readonly isWhole: boolean;
}

/* The Match-ups */

/** What a Match-up run tells of the values that are asked about. */
interface ToldByRun {
  readonly name: string;
  readonly gameBuild: string;
  readonly comparison: Comparison;
  readonly isFull: (kind: ChangedKind) => boolean;
  /** What of it no longer counts. */
  readonly gone: readonly string[];
}

function itemLines({
  folder,
  tried,
  seed,
  size,
  gdrs,
  notes,
  outOfLine,
}: Within & { readonly outOfLine: string[] }): LinesOfTier {
  /** Whether a run is full of a kind, by how many Combats each of the teams has that show it. */
  const isFull = (
    { matchUps: fought, leftOut }: MatchUpRun,
    teams: readonly { readonly team: MatchUpTeam; readonly combats: number }[],
    kind: ChangedKind,
  ): boolean =>
    gdrs.missionSiteArchetypes.every(({ id }) => [...fought, ...leftOut].some(({ site }) => site === id)) &&
    teams.every(
      ({ team, combats }) =>
        combats >= FIGHTS_EACH[size] || team.shows.every((change) => change.kind !== kind),
    );
  const runs = keptIds(folder, MATCH_UPS)
    .flatMap((id) => keptIn(folder, MATCH_UPS, id) ?? [])
    .filter(({ head }) => (seed ?? head.seed) === head.seed);
  const told = new Map<MatchUpRun, ToldByRun | null>();
  /** Null where none of the Combats of a run still counts. */
  const toldBy = (run: MatchUpRun): ToldByRun | null => {
    const before = told.get(run);
    if (before !== undefined) {
      return before;
    }
    const name = matchUpRunName(run.head.id);
    let own: ToldByRun | null = null;
    if (isFoughtAlike(run)) {
      const teams = teamsCompared(run, gdrs, countingWith(run, tried ?? null, gdrs));
      const comparison = comparisonOf(teams, gdrs);
      const counted = teams.map(({ team, fought }: TeamCompared) => ({ team, combats: fought }));
      own =
        comparison === null
          ? null
          : {
              name,
              gameBuild: run.head.gameBuild,
              comparison,
              isFull: (kind) => isFull(run, counted, kind),
              gone: goneLines(goneOf(teams)).map((line) => `${name}: ${line}`),
            };
    } else {
      notes.add(`${name} does not count: this Game build fights otherwise than ${run.head.gameBuild}.`);
    }
    told.set(run, own);
    return own;
  };
  /** The newest run that is full of a kind with all that still counts of it, and else the one of which the most counts. */
  const matchUpsWith = (kind: ChangedKind): ToldByRun | null => {
    let best: ToldByRun | null = null;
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
  };
  const listed = (title: string, some: Parameters<typeof pairLines>[0]): void => {
    if (some.length > 0) {
      outOfLine.push(`${title}:`, ...indented(pairLines(some, gdrs)));
    }
  };
  const all = ITEMS.map((kind) => {
    const pairs = pairsRated(kind, gdrs);
    const found = matchUpsWith(kind);
    const compared = found?.comparison.pairs.filter((pair) => pair.kind === kind) ?? [];
    return { kind, pairs, found, compared, isAll: found?.isFull(kind) === true };
  });
  const lines = [
    ...all.map(({ kind, pairs, found, compared, isAll }): TargetLine => {
      const id = `${kind}-win-less` as const;
      const { what } = targetOf(id);
      const less = compared.filter(({ winsLess }) => winsLess);
      const sure = less.filter(({ isSure }) => isSure);
      listed(what, sure);
      listed(
        `${what}, perhaps only by chance`,
        less.filter(({ isSure }) => !isSure),
      );
      return {
        id,
        measured:
          found === null
            ? null
            : { value: less.length, from: sure.length, to: isAll ? less.length : pairs.length },
        text: `${less.length} of ${several(compared.length, 'pair')}`,
        ...(found === null
          ? {}
          : {
              by: `${found.name}, ${several(found.comparison.all.fought, 'Tactical combat')}`,
              gameBuild: found.gameBuild,
            }),
      };
    }),
    ...all.map(({ kind, pairs }): TargetLine => {
      const id = `${kind}-rated-lower` as const;
      const no = pairs.filter(({ isRatedNoHigher }) => isRatedNoHigher);
      listed(targetOf(id).what, no);
      return {
        id,
        measured: exactly(no.length),
        text: `${no.length} of ${several(pairs.length, 'pair')}`,
        by: 'the values themselves',
        gameBuild: gameBuildNow(),
      };
    }),
  ];
  return { lines, isWhole: all.every(({ isAll }) => isAll) };
}

/* The Odds samples */

async function forecastLines({ folder, tried, seed, size, gdrs, notes }: Within): Promise<LinesOfTier> {
  const counted = new Map<OddsSample, readonly SampleFight[]>();
  /** The fights of a sample that still tell of the game with the values that are asked about: none, where the rules changed. */
  const countedOf = async (sample: OddsSample): Promise<readonly SampleFight[]> => {
    const known =
      counted.get(sample) ??
      ((await isSampleFoughtAlike(sample)) ? fightsThatCount(sample, tried ?? null, gdrs) : []);
    counted.set(sample, known);
    return known;
  };
  const samples = keptIds(folder, ODDS_SAMPLES).flatMap((id) => keptIn(folder, ODDS_SAMPLES, id) ?? []);
  // ODDS, When it has to learn anew: where fights from which the Odds model learned would go otherwise now.
  const { learnedFrom } = gdrs.oddsModel;
  const own = samples.find(({ head }) => oddsSampleName(head.id) === learnedFrom);
  const gone = own === undefined ? 0 : own.fights.length - (await countedOf(own)).length;
  if (own === undefined) {
    notes.add(
      `The Odds model learned from ${learnedFrom}, which the folder does not hold. So nobody can tell whether its fights would go otherwise now.`,
    );
  } else if (gone > 0) {
    notes.add(
      `The Odds model has to learn anew: ${groupDigits(gone)} of the ${groupDigits(own.fights.length)} Tactical combats of ${learnedFrom} would go otherwise now. ` +
        'So another Odds sample has to be fought, and npm run odds:fit has to find the numbers in it.',
    );
  }
  let tests: readonly OddsFight[] = [];
  let by = {};
  for (const sample of samples.filter(({ head }) => (seed ?? head.seed) === head.seed)) {
    tests = oddsFightsOf({ fights: await countedOf(sample) }, gdrs, partToTestBy(sample, gdrs));
    if (tests.length > 0) {
      by = {
        by: `${oddsSampleName(sample.head.id)}, ${several(tests.length, 'Tactical combat')} to test by`,
        gameBuild: sample.head.gameBuild,
      };
      break;
    }
  }
  const foretold = foretoldOf(tests, oddsByModel(tests, gdrs.oddsModel), gdrs);
  return {
    lines: [
      { id: 'rating-off', measured: largestGap(foretold, 'rating'), ...by },
      { id: 'odds-off', measured: largestGap(foretold, 'odds'), ...by },
    ],
    isWhole: tests.length >= SAMPLE_FIGHTS[size],
  };
}

/* The Campaigns */

interface Campaigns {
  readonly all: readonly CountedCampaign[];
  readonly by?: string;
  readonly gameBuild?: string;
}

function earlyLines({ all, ...shared }: Campaigns): readonly TargetLine[] {
  const digests = all.map(({ digest }) => digest);
  return [
    { id: 'panic', measured: middleAfter(digests, 'panic'), ...shared },
    { id: 'responses-won', measured: responsesWon(digests), ...shared },
    { id: 'armored', measured: middleAfter(digests, 'armored'), ...shared },
  ];
}

function wholeLines({ all, ...shared }: Campaigns): readonly TargetLine[] {
  const digests = all.map(({ digest }) => digest);
  const { length: count } = digests;
  return [
    { id: 'victories', measured: shareOf(digests.filter(isVictory).length, count), ...shared },
    { id: 'victory-turn', measured: victoryTurnOf(digests), ...shared },
    { id: 'through-losses', measured: count === 0 ? null : throughLosses(digests), ...shared },
  ];
}

/* No Campaign without a Cheat may do better than the best Limit case. */

const least = (all: readonly number[]): number | null => (all.length === 0 ? null : Math.min(...all));
const most = (all: readonly number[]): number | null => (all.length === 0 ? null : Math.max(...all));
const turnsOf = (all: readonly Pick<RunHead, 'ending'>[]): readonly number[] =>
  all.flatMap(({ ending }) => (ending?.ending === 'Victory' ? [ending.turn] : []));

/** BPASS, Limit cases, A check of everything else, for a reader; nothing where there is nothing to lay side by side. */
export function limitCheckLines(folder: string, { campaigns, limitCases }: TargetsTold): readonly string[] {
  const played = [...campaigns[3], ...campaigns[4]];
  if (limitCases.length === 0 || played.length === 0) {
    return [];
  }
  const best = limitCases.filter(({ dice }) => dice.won === 100 && dice.losses === undefined);
  const richest = best.flatMap(({ launch }) =>
    runsOfLaunch(folder, launch.id, (run) => earnedIn(run.body.turns)).flatMap((earned) => earned ?? []),
  );
  const checks = [
    {
      what: 'the earliest Victory, in Turn',
      own: least(turnsOf(played.map(({ digest }) => digest))),
      limit: least(turnsOf(limitCases.flatMap(({ launch }) => headsOf(folder, launch)))),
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
  return checks.length === 0
    ? []
    : [
        checks.some(({ isWrong }) => isWrong)
          ? 'A Campaign without a Cheat did better than the best Limit case, so there is a mistake to be found first:'
          : 'No Campaign without a Cheat did better than the best Limit case:',
        ...indented(checks.map(({ text }) => text)),
      ];
}

/* The table */

export const numberText = (value: number, unit = ''): string => `${groupDigits(Math.round(value))}${unit}`;

/** What the game has to reach, for a reader, e.g. "at least 50%". */
export function targetText(id: TargetId): string {
  const {
    target: { least, most },
    unit,
  } = targetOf(id);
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

/** What was measured of a Balance target, for a reader, and whether it is met. */
export function measuredText({ id, measured, text }: TargetLine): string {
  const { unit } = targetOf(id);
  return measured === null ? '–' : (text ?? numberText(measured.value, unit) + rangeText(measured, unit));
}
export const verdictText = ({ id, measured }: TargetLine): string =>
  measured === null ? 'not measured' : verdictOf(targetOf(id).target, measured);

export const targetTable = (lines: readonly TargetLine[]): readonly string[] =>
  columns([
    ['Balance tier', 'What is measured', 'Target', 'Measured', '', 'By'],
    ...lines.map((line) => [
      TIERS[targetOf(line.id).tier],
      targetOf(line.id).what,
      targetText(line.id),
      measuredText(line),
      verdictText(line),
      line.by ?? '',
    ]),
  ]);
