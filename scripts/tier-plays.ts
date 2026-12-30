/**
 * BPASS, Balance targets: what plays each Balance tier: another command of this folder with its options, for
 * `balance-targets.ts` and for `balance-pass.ts`. Whatever the folder holds that would go the same way is taken over, so
 * that only the rest is played.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { deepEqual } from '../src/engine/index.ts';
import type { KeptKind, KeptRun } from '../src/simulators/kept-files.ts';
import { keptName } from '../src/simulators/kept-files.ts';
import { MATCH_UPS } from '../src/simulators/match-ups/match-up-files.ts';
import { ODDS_SAMPLES } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { shortRunId } from '../src/simulators/runs/run.ts';
import type { Variant } from '../src/simulators/variants/variant.ts';
import { headNow } from './head-now.ts';
import type { WorkKind } from './journal.ts';
import { keptIds, keptIn } from './kept-files.ts';
import {
  CAMPAIGNS,
  FIGHTS_EACH,
  ITEMS,
  LIMITS,
  SAMPLE_FIGHTS,
  changedAfter,
  launchThatMeasures,
  targetsTold,
  type Asked,
  type ByCampaigns,
} from './target-lines.ts';
import { TIERS, type Tier } from './targets.ts';

/** BALANCE, Balancing request: the runs of which the Game designer approves how many there may be. */
export const LIMITED = {
  tacticalCombats: 'Tactical combats',
  foughtCampaigns: 'Campaigns with Tactical combats',
  settledCampaigns: 'Campaigns whose Missions are settled quickly',
  diceCampaigns: 'Campaigns whose Missions dice decide',
} as const satisfies Readonly<Partial<Record<WorkKind, string>>>;
export type LimitedKind = keyof typeof LIMITED;
export const LIMITED_KINDS = Object.keys(LIMITED) as readonly LimitedKind[];

/** A command that plays something, and how many runs of each kind it takes. */
export interface Play {
  readonly command: string;
  readonly options: readonly string[];
  readonly needs: Readonly<Partial<Record<LimitedKind, number>>>;
}

/** The Balance tiers in the order in which they are played, the quickest first. */
export const QUICKEST_FIRST: readonly Tier[] = ['4', '3', 'limits', '1', '2'];

interface Wanted extends Asked {
  /** How the Variant that is tried is named for a command. */
  readonly variantOption?: string | undefined;
  /** How often each team of the Match-ups fights, in place of what the size asks. */
  readonly fights?: number;
  /** Only what was begun after this ISO time is gone on with, so that nothing older changes. */
  readonly since?: string;
}

/** The newest of what the folder keeps of a kind that this very Game build fought with the same values, by its name. */
function toGoOnWith<
  Run extends KeptRun & {
    readonly head: {
      readonly begun: string;
      readonly gameBuild: string;
      readonly seed: string;
      readonly variant?: Variant;
    };
  },
>(kind: KeptKind<Run>, { folder, tried, seed, since = '' }: Wanted): string | null {
  const { gameBuild } = headNow();
  for (const id of keptIds(folder, kind)) {
    const head = keptIn(folder, kind, id)?.head;
    if (head === undefined || head.gameBuild !== gameBuild || head.begun < since) {
      return null;
    }
    if (deepEqual(head.variant?.values ?? {}, tried?.values ?? {}) && (seed ?? head.seed) === head.seed) {
      return keptName(kind, id);
    }
  }
  return null;
}

function matchUps(wanted: Wanted): Play {
  const { folder, seed, size = 'full', fights = FIGHTS_EACH[size] } = wanted;
  const each = ['--fights', String(fights)];
  const own = toGoOnWith(MATCH_UPS, wanted);
  if (own !== null) {
    return { command: 'match-ups', options: ['--go-on', own, ...each], needs: {} };
  }
  const [last] = keptIds(folder, MATCH_UPS);
  const before = last === undefined ? undefined : keptIn(folder, MATCH_UPS, last)?.head;
  return {
    command: 'match-ups',
    options: [
      ...['--change', ITEMS.join(','), ...each],
      ...(before === undefined || (seed ?? before.seed) !== before.seed
        ? []
        : ['--take-over', keptName(MATCH_UPS, before.id)]),
    ],
    // How many are fought is known only once the Match-ups are built, so `--most` limits them.
    needs: {},
  };
}

function oddsSample(wanted: Wanted): Play {
  const { size = 'full' } = wanted;
  const fights = SAMPLE_FIGHTS[size];
  const own = toGoOnWith(ODDS_SAMPLES, wanted);
  return {
    command: 'odds-sample',
    options: [...(own === null ? [] : ['--go-on', own]), '--fights', String(fights)],
    needs: { tacticalCombats: fights },
  };
}

/** So many Tactical combats a Campaign has in the first Turns, about, and each is fought again in so many ways. */
const COMBATS_EACH = 25;
const WAYS = 3;

/**
 * The Limit cases need Tactical combats of the game as it is, which those of tier 3 are, where they are there. A small
 * sample has the usual losses of the Limit cases that were played last, so that nothing is fought for it.
 */
async function limits(wanted: Wanted): Promise<Play> {
  const { folder, size = 'full' } = wanted;
  const { cases, runs } = LIMITS[size];
  const options = ['--cases', cases, '--runs', String(runs)];
  const diceCampaigns = 2 * cases.split(',').length * runs;
  if (size === 'small') {
    const { limitCases } = await targetsTold({ folder, tiers: ['limits'] });
    const last = limitCases.find(({ dice }) => dice.losses !== undefined);
    if (last !== undefined) {
      return {
        command: 'balance-limits',
        options: [...options, '--losses-of', shortRunId(last.launch.id)],
        needs: { diceCampaigns },
      };
    }
  }
  const launch = launchThatMeasures('3', { ...wanted, size: 'full' });
  const isThere = launch !== undefined && changedAfter(launch.gameBuild)?.length === 0;
  const { runs: counted } = CAMPAIGNS.full[3];
  return {
    command: 'balance-limits',
    options: [...options, ...(isThere ? ['--counted-in', shortRunId(launch.id)] : [])],
    needs: {
      diceCampaigns,
      tacticalCombats: counted * COMBATS_EACH * WAYS,
      ...(isThere ? {} : { foughtCampaigns: counted }),
    },
  };
}

function campaigns(tier: ByCampaigns, { size = 'full' }: Wanted): Play {
  const { runs, turns, combats } = CAMPAIGNS[size][tier];
  return {
    command: 'autopilot-run',
    options: ['--runs', String(runs), '--turns', String(turns), '--combats', combats],
    needs: combats === 'tactical' ? { foughtCampaigns: runs } : { settledCampaigns: runs },
  };
}

/** What plays a Balance tier with the values that are asked about. */
export async function playOf(tier: Tier, wanted: Wanted): Promise<Play> {
  const { folder, seed, variantOption } = wanted;
  const play =
    tier === 'limits'
      ? await limits(wanted)
      : tier === '1'
        ? matchUps(wanted)
        : tier === '2'
          ? oddsSample(wanted)
          : campaigns(tier, wanted);
  return {
    ...play,
    options: [
      ...(tier === 'limits' ? [] : ['--why', `Balance targets: ${TIERS[tier]}`]),
      ...play.options,
      ...['--folder', folder],
      ...(seed === undefined ? [] : ['--seed', seed]),
      ...(variantOption === undefined ? [] : ['--variant', variantOption]),
    ],
  };
}

/** Has another command play, and gives with what it ended. */
export const ended = (
  command: string,
  options: readonly string[],
  environment: Readonly<Record<string, string>> = {},
): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(import.meta.dirname, `${command}.ts`), ...options], {
      stdio: 'inherit',
      env: { ...process.env, ...environment },
    });
    child.once('error', reject);
    child.once('exit', resolve);
  });
