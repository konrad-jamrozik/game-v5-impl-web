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
import { ODDS_SAMPLES } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { builtMeetings } from '../src/simulators/rating-duels/building.ts';
import { JUDGED_KINDS, fightsOf } from '../src/simulators/rating-duels/rating-duel-run.ts';
import { rulesVariantOf, type Variant } from '../src/simulators/variants/variant.ts';
import { headNow } from './head-now.ts';
import type { WorkKind } from './journal.ts';
import { keptIds, keptIn } from './kept-files.ts';
import {
  CAMPAIGNS,
  LIMITS,
  RATING_DUELS_EACH,
  SAMPLE_FIGHTS,
  type Asked,
  type ByCampaigns,
} from './target-lines.ts';
import { TIERS, type Tier } from './targets.ts';
import { gdrsWith } from './variant-file.ts';

/** BALANCE, Balancing request: the runs of which the Game designer approves how many there may be. */
export const LIMITED = {
  tacticalCombats: 'Tactical combats',
  foughtCampaigns: 'Campaigns with Tactical combats',
  settledCampaigns: 'Campaigns with Modeled odds',
  diceCampaigns: 'Campaigns with Assumed odds',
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
  /** How often two with different Items meet in each Rating duel, in place of what the size asks. */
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

/** CREVAL: all that the Rating duels judge. What has to be fought is counted by who meets whom. */
function ratingDuels({ size = 'full', tried, seed = '', fights }: Wanted): Play {
  const amount = { ...RATING_DUELS_EACH[size], ...(fights === undefined ? {} : { items: fights }) };
  const meetings = builtMeetings(gdrsWith(rulesVariantOf(tried)), JUDGED_KINDS, amount, seed);
  return {
    command: 'rating-duels',
    options: [
      ...['--judge', JUDGED_KINDS.join(',')],
      ...['--times', String(amount.items), '--checks', String(amount.attributes)],
      ...['--pairs', String(amount.pairs)],
    ],
    needs: {
      tacticalCombats: meetings.reduce((sum, meeting) => sum + fightsOf(meeting, seed).length, 0),
    },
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

/** The Limit cases with Assumed odds, in which nobody fights. */
function limits({ size = 'full' }: Wanted): Play {
  const { cases, runs } = LIMITS[size];
  // Each has No aftermath once, and a Modeled aftermath once, but for the one that a single Agent wins.
  const played = cases.split(',').reduce((sum, each) => sum + (each.endsWith('-known') ? 1 : 2), 0);
  return {
    command: 'balance-limits',
    options: ['--cases', cases, '--runs', String(runs)],
    needs: { diceCampaigns: played * runs },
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
      ? limits(wanted)
      : tier === '1'
        ? ratingDuels(wanted)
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
