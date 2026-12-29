/**
 * ASIM: plays an Autopilot run, i.e. a Campaign from its start to its Campaign ending, with an engine of its own that
 * keeps nothing. The Web Workers of the Autopilot simulator and the threads of `npm run autopilot:run` both play with it,
 * so that the same seed gives the same run in both. The engine fights the Quick combats itself; the Tactical combats are
 * fought by whoever has the run played, e.g. by other Web Workers. Nothing here reads a browser.
 */
import { AUTOPILOT_AIS, BASIC_AI_THRESHOLDS } from '../../ai/index.ts';
import {
  MemoryStorage,
  createEngine,
  type CombatOutcome,
  type Engine,
  type Result,
  type TacticalCombatResult,
} from '../../engine/index.ts';
import { foughtQuickly, quickPacked, type CombatFought } from './fighting.ts';
import {
  endOfReport,
  runId,
  type LaunchHead,
  type RunBody,
  type RunCombat,
  type RunEnding,
  type RunGame,
  type RunHead,
  type RunNow,
  type RunSetup,
  type RunState,
  type RunTurn,
} from './run.ts';
import { statsDataOfGameBuild, statsOf, type RunStats } from './run-stats.ts';
import { chartEntryOf } from './turn-entry.ts';

/** What was seen of a Combat, by its number in the run. */
type SeenCombat = readonly [n: number, seen: Uint8Array<ArrayBuffer>];

/** What came about in a run since it was told last, and how it stands. */
export interface RunNews {
  readonly turns: readonly RunTurn[];
  readonly combats: readonly RunCombat[];
  /** What was seen of these Combats. */
  readonly seen: readonly SeenCombat[];
  readonly now: RunNow;
  readonly stats: RunStats;
}

/** What is known of a run before its first Turn has ended. */
export const nothingPlayed = (game: RunGame | null): RunBody => ({
  game,
  turns: [],
  now: null,
  stats: null,
  combats: [],
});

/** The same once its news has come. */
export const withNews = (body: RunBody, { turns, combats, now, stats }: RunNews): RunBody => ({
  game: body.game,
  turns: [...body.turns, ...turns],
  now,
  stats,
  combats: [...body.combats, ...combats],
});

/** How a run came to its end, whether that is its Campaign ending or not. */
export interface RunOver {
  readonly state: RunState;
  /** Why it failed; null unless it did. */
  readonly failure: string | null;
  readonly campaignSetupSeed: string;
  readonly ending: RunEnding | null;
  /** The Current Turn at its end. */
  readonly turn: number;
  /** How long it was worked on, in milliseconds, without its Tactical combats. */
  readonly msOfTurns: number;
}

/** What a run leaves to whoever has it played. */
interface RunHost {
  /** Fights a Tactical combat of the run. */
  readonly fight: (setupSeed: string) => Promise<CombatFought>;
  /** Hears the news now and then, and at the end; `msOfTurns` is as in `RunOver`, so far. */
  readonly hear: (news: RunNews, msOfTurns: number) => void;
  /** Lets others go on, e.g. another run of the same Web Worker: the run waits for it after each Turn. */
  readonly rest: () => Promise<void>;
}

export interface RunPlayed {
  /** It never fails: a run that does is over with its failure. */
  readonly over: Promise<RunOver>;
  /** Has the run stop after the Turn that it plays now, or once the Tactical combat that it waits for has failed. */
  readonly stop: () => void;
}

/** How often a run tells its news at most, in milliseconds. */
const NEWS_EVERY = 300;
/** No run reaches so many Turns: it goes on until its Campaign ending. */
const NO_LIMIT = 1_000_000;

function value<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

let statsData: ReturnType<typeof statsDataOfGameBuild> | null = null;
/** What the stats read of the Game build, which takes a moment and is read once. */
const dataOfGameBuild = (): ReturnType<typeof statsDataOfGameBuild> => (statsData ??= statsDataOfGameBuild());

/** What is kept of the Game build with each run that it plays. */
export async function gameOfRuns(): Promise<RunGame> {
  const { upgrades, panicLimit, game } = await dataOfGameBuild();
  const { combatMarginPct, enemiesPerAgent } = BASIC_AI_THRESHOLDS;
  return {
    upgrades,
    ranks: game.ranks.map(({ name, minLevel }) => ({ name, minLevel })),
    agentParameters: game.agentParameters,
    panicLimit,
    combatMarginPct,
    enemiesPerAgent,
  };
}

/** The time that a thread works on one run, where others of the same thread go on whenever that one waits. */
class Clock {
  private sum = 0;
  private since = performance.now();

  /** Waits for something that is no work on the run. */
  async pause<T>(wait: () => Promise<T>): Promise<T> {
    this.sum += performance.now() - this.since;
    try {
      return await wait();
    } finally {
      this.since = performance.now();
    }
  }

  /** In milliseconds. */
  worked(): number {
    return this.sum + performance.now() - this.since;
  }
}

/** Reads what came about in a Campaign, Turn by Turn. */
class Reader {
  private readonly engine: Engine;
  private readonly setup: RunSetup;
  private readonly clock: Clock;
  private readonly initialAgents: number;
  private turns = 0;
  private toldTurn = 0;
  private numbered = 0;
  private combats: RunCombat[] = [];
  private seen: SeenCombat[] = [];
  private toldAt = -Infinity;

  constructor(engine: Engine, setup: RunSetup, clock: Clock) {
    this.engine = engine;
    this.setup = setup;
    this.clock = clock;
    this.initialAgents = value(engine.player.queries.getCurrentLiveWorldState()).agents.length;
  }

  /** Takes the Combats of the Advance turn that was the last; `fought` has its Tactical combats by their setup seeds. */
  async readCombats(fought: ReadonlyMap<string, CombatFought>): Promise<void> {
    const report = value(this.engine.player.queries.getTurnReport());
    if (report === null || report.turn === this.toldTurn) {
      return;
    }
    this.toldTurn = report.turn;
    if (report.tacticalCombats.length === 0) {
      return;
    }
    const live = value(this.engine.player.queries.getCurrentLiveWorldState());
    const retired = value(this.engine.player.queries.getCurrentRetiredWorldState());
    const sites = new Map([...retired.missionSites, ...live.missionSites].map((site) => [site.id, site]));
    const factions = new Map(live.factions.map(({ id, name }) => [id, name]));
    for (const mission of report.missions) {
      const combat = report.tacticalCombats.find((each) => each.mission === mission.mission);
      if (combat === undefined || combat.setupSeed === null) {
        continue;
      }
      const { setupSeed } = combat;
      const site = sites.get(mission.missionSite);
      const own = fought.get(setupSeed) ?? null;
      this.numbered += 1;
      this.combats.push({
        n: this.numbered,
        turn: report.turn,
        mission: mission.mission,
        archetype: mission.missionSiteArchetype,
        name: site?.name ?? mission.missionSiteArchetype,
        kind: mission.kind,
        faction: site === undefined ? '' : (factions.get(site.targetFaction) ?? site.targetFaction),
        result: mission.result,
        ratings: { start: combat.ratingsStart, end: combat.ratingsEnd },
        setupSeed,
        end: endOfReport(combat),
        ms: own?.ms ?? null,
      });
      if (own !== null) {
        this.seen.push([this.numbered, own.seen]);
      } else if (this.setup.combats === 'quick') {
        // The engine tells only how the Quick combat of a Mission ended. To fight it once more takes a millisecond.
        const quick = foughtQuickly(setupSeed);
        this.seen.push([this.numbered, await this.clock.pause(() => quickPacked(quick))]);
      }
    }
  }

  /** What has not been told yet, where it is time to tell it. */
  async newsNow(atOnce: boolean): Promise<RunNews | null> {
    const at = performance.now();
    if (!atOnce && at - this.toldAt < NEWS_EVERY) {
      return null;
    }
    this.toldAt = at;
    const { player } = this.engine;
    const history = value(player.queries.getHistory());
    const live = value(player.queries.getCurrentLiveWorldState());
    const retired = value(player.queries.getCurrentRetiredWorldState());
    const money = new Map(
      history.turnSeries.moneyAtStartOfTurn.map(({ turn, value: amount }) => [turn, amount]),
    );
    const fresh = history.entries.slice(this.turns);
    this.turns += fresh.length;
    const { openEntry } = history;
    const { combats, seen } = this;
    this.combats = [];
    this.seen = [];
    return {
      turns: fresh.map((entry) => ({
        entry: chartEntryOf(entry),
        moneyAtStart: money.get(entry.turn) ?? null,
        panicAfterHundredths: entry.report.panicAfterHundredths,
      })),
      combats,
      seen,
      now: {
        open: { turn: openEntry.turn, turnStart: openEntry.turnStart, turnEnd: openEntry.turnEnd },
        moneyAtStart: money.get(openEntry.turn) ?? null,
        sites: [...live.missionSites, ...retired.missionSites].map(
          ({ id, turnCreated, creationCombatRating }) => ({ id, turnCreated, creationCombatRating }),
        ),
      },
      stats: statsOf(player, await dataOfGameBuild(), BASIC_AI_THRESHOLDS, this.initialAgents),
    };
  }
}

/** What `RunPlayed.stop` changes: whether the run is to stop, and what tells its Autopilot so once that is engaged. */
interface Stopping {
  asked: boolean;
  disengage: () => void;
}

async function played(
  run: string,
  setup: RunSetup,
  { fight, hear, rest }: RunHost,
  turns: number,
  stopping: Stopping,
): Promise<RunOver> {
  const clock = new Clock();
  let reader: Reader | null = null;
  let ids = 0;
  const fought = new Map<string, CombatFought>();
  const tell = async (atOnce: boolean): Promise<void> => {
    const news = (await reader?.newsNow(atOnce)) ?? null;
    if (news !== null) {
      hear(news, clock.worked());
    }
  };
  const read = async (atOnce: boolean): Promise<void> => {
    await reader?.readCombats(fought);
    fought.clear();
    await tell(atOnce);
  };
  let engine: Engine | null = null;
  let state: RunState;
  let failure: string | null;
  try {
    engine = await createEngine(
      {
        storage: new MemoryStorage(),
        newId: () => `${run}-${(ids += 1)}`,
        randomNumbers: (count) => Array.from({ length: count }, (_, place) => place + 1),
        // Between two steps of the Autopilot AI, i.e. after each Turn.
        yieldToHost: async () => {
          await read(false);
          await clock.pause(rest);
        },
        // One after the other, so that a run is one thread's work, as it is where it is played alone.
        fightTacticalCombats: async (setupSeeds) => {
          // The run stands still until they are fought, so what it has not told yet is told before.
          await tell(true);
          return clock.pause(async () => {
            const results: TacticalCombatResult[] = [];
            for (const setupSeed of setupSeeds) {
              const own = await fight(setupSeed);
              fought.set(setupSeed, own);
              results.push(own.result);
            }
            return results;
          });
        },
      },
      { autopilotAis: [...AUTOPILOT_AIS] },
    );
    const { globalConfiguration, campaign, autopilot } = engine.session;
    value(await globalConfiguration.set('autosaveLimit', 0));
    value(await campaign.create({ seed: setup.seed }));
    reader = new Reader(engine, setup, clock);
    const { engagementId } = value(
      await autopilot.engage(
        setup.ai,
        { kind: 'turnAdvancements', count: turns },
        { quickCombats: setup.combats === 'quick' },
      ),
    );
    stopping.disengage = () => {
      void autopilot.disengage(engagementId);
    };
    if (stopping.asked) {
      stopping.disengage();
    }
    const { reason, detail } = value(await autopilot.whenDisengaged(engagementId));
    state =
      reason === 'campaignEnded'
        ? 'ended'
        : stopping.asked || reason === 'limitReached'
          ? 'stopped'
          : 'failed';
    failure = state === 'failed' ? (detail ?? `Autopilot was disengaged: ${reason}`) : null;
    await read(true);
  } catch (error) {
    state = 'failed';
    failure = error instanceof Error ? error.message : String(error);
  }
  const live = engine?.player.queries.getCurrentLiveWorldState();
  const status = engine?.session.getStatus();
  const { ending, turn } = live?.ok === true ? live.value : { ending: null, turn: 0 };
  return {
    state,
    failure,
    campaignSetupSeed: (status?.ok === true ? status.value.campaignSetupSeed : null) ?? setup.seed,
    ending: ending === null ? null : { ending: ending.ending, reasons: ending.reasons, turn: ending.turn },
    turn,
    msOfTurns: clock.worked(),
  };
}

/**
 * Plays a run with an identifier. With `turns` it is stopped after so many Turns; otherwise it goes on until its Campaign
 * ending.
 */
export function playRun(run: string, setup: RunSetup, host: RunHost, turns = NO_LIMIT): RunPlayed {
  const stopping: Stopping = { asked: false, disengage: () => undefined };
  return {
    over: played(run, setup, host, turns, stopping),
    stop: () => {
      stopping.asked = true;
      stopping.disengage();
    },
  };
}

const outcomesOf = (combats: readonly RunCombat[]): Record<CombatOutcome, number> => {
  const counts: Record<CombatOutcome, number> = { Won: 0, Retreated: 0, Wiped: 0 };
  for (const { end } of combats) {
    counts[end.outcome] += 1;
  }
  return counts;
};

/** What a list tells of a run once it is over; `msOfCombats` is how long its Tactical combats were worked on. */
export function headOfRun({
  launch,
  place,
  setup,
  replayOf,
  over,
  combats,
  msOfCombats,
}: {
  readonly launch: Pick<LaunchHead, 'id' | 'gameBuild'>;
  readonly place: number;
  readonly setup: RunSetup;
  readonly replayOf: RunHead['replayOf'];
  readonly over: RunOver;
  readonly combats: readonly RunCombat[];
  readonly msOfCombats: number;
}): RunHead {
  const { state, failure, campaignSetupSeed, ending, turn, msOfTurns } = over;
  return {
    ...setup,
    id: runId(launch.id, place),
    launch: launch.id,
    place,
    gameBuild: launch.gameBuild,
    campaignSetupSeed,
    ended: new Date().toISOString(),
    state,
    failure,
    turn,
    ending,
    outcomes: outcomesOf(combats),
    ms: { turns: msOfTurns, combats: msOfCombats },
    replayOf,
  };
}
