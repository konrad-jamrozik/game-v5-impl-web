/// <reference lib="webworker" />
/**
 * ASIM: the Web Worker in which Autopilot runs are played, each by an engine of its own that keeps nothing. It may play
 * several, which then take turns: after each Turn of one the next goes on. A Quick combat is fought here, by the engine;
 * a Tactical combat is handed to the page, which has another Web Worker fight it, so that no run waits for that of
 * another one; see `launching.ts`.
 */
import { AUTOPILOT_AIS, BASIC_AI_THRESHOLDS } from '../../ai/index.ts';
import {
  MemoryStorage,
  createEngine,
  type Engine,
  type Result,
  type TacticalCombatResult,
} from '../../engine/index.ts';
import { chartEntryOf } from '../../simulators/runs/turn-entry.ts';
import {
  endOfReport,
  type RunCombat,
  type RunEnding,
  type RunGame,
  type RunNow,
  type RunSetup,
  type RunState,
  type RunTurn,
} from '../../simulators/runs/run.ts';
import { statsDataOfGameBuild, statsOf, type RunStats } from '../../simulators/runs/run-stats.ts';

export type RunRequest =
  /** With `turns` it is stopped after so many Turns; otherwise it goes on until its Campaign ending. */
  | { readonly kind: 'play'; readonly run: string; readonly setup: RunSetup; readonly turns?: number }
  | { readonly kind: 'stop'; readonly run: string }
  /** The answer to a `fight`. */
  | {
      readonly kind: 'fought';
      readonly ask: number;
      readonly fought:
        | { readonly result: TacticalCombatResult; readonly ms: number }
        | { readonly failure: string };
    };

/** What came about in a run since it was told last, and how it stands. */
interface RunNews {
  readonly turns: readonly RunTurn[];
  readonly combats: readonly RunCombat[];
  readonly now: RunNow;
  readonly stats: RunStats;
}

export type RunAnswer =
  /** The Worker has read the game data: it can play. */
  | { readonly kind: 'ready'; readonly game: RunGame }
  | { readonly kind: 'news'; readonly run: string; readonly news: RunNews; readonly msOfTurns: number }
  /** Asks for a Tactical combat of a run to be fought. */
  | { readonly kind: 'fight'; readonly run: string; readonly ask: number; readonly setupSeed: string }
  | {
      readonly kind: 'over';
      readonly run: string;
      readonly state: RunState;
      readonly failure: string | null;
      readonly campaignSetupSeed: string;
      readonly ending: RunEnding | null;
      readonly turn: number;
      /** How long this Worker worked on the run, without its Tactical combats. */
      readonly msOfTurns: number;
    };

/** How often a run tells its news at most, in milliseconds. */
const NEWS_EVERY = 300;
/** No run reaches so many Turns: it goes on until its Campaign ending. */
const NO_LIMIT = 1_000_000;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tell = (answer: RunAnswer): void => {
  scope.postMessage(answer);
};

function value<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

/** What the runs of this Worker wait for: the next task, after those of the others and the messages of the page. */
const waiting: (() => void)[] = [];
const channel = new MessageChannel();
channel.port1.onmessage = () => {
  waiting.shift()?.();
};
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });

const statsData = statsDataOfGameBuild();
void statsData.then(({ upgrades, panicLimit, game: { ranks, agentParameters } }) => {
  const { combatMarginPct, enemiesPerAgent } = BASIC_AI_THRESHOLDS;
  tell({
    kind: 'ready',
    game: {
      upgrades,
      ranks: ranks.map(({ name, minLevel }) => ({ name, minLevel })),
      agentParameters,
      panicLimit,
      combatMarginPct,
      enemiesPerAgent,
    },
  });
});

/** The Tactical combats that the page has fought for this Worker, by the numbers they were asked for with. */
const asked = new Map<
  number,
  {
    readonly run: string;
    readonly take: (fought: { readonly result: TacticalCombatResult; readonly ms: number }) => void;
    readonly fail: (failure: Error) => void;
  }
>();
let asks = 0;

const foughtByThePage = (
  run: string,
  setupSeed: string,
): Promise<{ readonly result: TacticalCombatResult; readonly ms: number }> =>
  new Promise((take, fail) => {
    asks += 1;
    asked.set(asks, { run, take, fail });
    tell({ kind: 'fight', run, ask: asks, setupSeed });
  });

/** The runs that are played here; each is stopped by its function. */
const playing = new Map<string, () => void>();

/** Reads what came about in a Campaign, Turn by Turn. */
class Reader {
  private readonly engine: Engine;
  private readonly initialAgents: number;
  private turns = 0;
  private combats = 0;
  private toldTurn = 0;
  private news: { turns: RunTurn[]; combats: RunCombat[] } = { turns: [], combats: [] };
  private toldAt = -Infinity;

  constructor(engine: Engine) {
    this.engine = engine;
    this.initialAgents = value(engine.player.queries.getCurrentLiveWorldState()).agents.length;
  }

  /** Takes the Combats of the Advance turn that was the last; `ms` has how long each Tactical combat took. */
  readCombats(ms: ReadonlyMap<string, number>): void {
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
      const fought = report.tacticalCombats.find((each) => each.mission === mission.mission);
      if (fought === undefined || fought.setupSeed === null) {
        continue;
      }
      const site = sites.get(mission.missionSite);
      this.combats += 1;
      this.news.combats.push({
        n: this.combats,
        turn: report.turn,
        mission: mission.mission,
        archetype: mission.missionSiteArchetype,
        name: site?.name ?? mission.missionSiteArchetype,
        kind: mission.kind,
        faction: site === undefined ? '' : (factions.get(site.targetFaction) ?? site.targetFaction),
        result: mission.result,
        ratings: { start: fought.ratingsStart, end: fought.ratingsEnd },
        setupSeed: fought.setupSeed,
        end: endOfReport(fought),
        ms: ms.get(fought.setupSeed) ?? null,
      });
    }
  }

  /** What has not been told yet, where it is time to tell it. */
  async newsNow(force: boolean): Promise<RunNews | null> {
    const at = performance.now();
    if (!force && at - this.toldAt < NEWS_EVERY) {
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
    const news: RunNews = {
      turns: [
        ...this.news.turns,
        ...fresh.map((entry) => ({
          entry: chartEntryOf(entry),
          moneyAtStart: money.get(entry.turn) ?? null,
          panicAfterHundredths: entry.report.panicAfterHundredths,
        })),
      ],
      combats: this.news.combats,
      now: {
        open: { turn: openEntry.turn, turnStart: openEntry.turnStart, turnEnd: openEntry.turnEnd },
        moneyAtStart: money.get(openEntry.turn) ?? null,
        sites: [...live.missionSites, ...retired.missionSites].map(
          ({ id, turnCreated, creationCombatRating }) => ({ id, turnCreated, creationCombatRating }),
        ),
      },
      stats: statsOf(player, await statsData, BASIC_AI_THRESHOLDS, this.initialAgents),
    };
    this.news = { turns: [], combats: [] };
    return news;
  }
}

async function play(run: string, setup: RunSetup, turns = NO_LIMIT): Promise<void> {
  // The work on this run alone: the others of this Worker go on whenever it waits.
  let msOfTurns = 0;
  let since = performance.now();
  const rest = async <T>(wait: () => Promise<T>): Promise<T> => {
    msOfTurns += performance.now() - since;
    try {
      return await wait();
    } finally {
      since = performance.now();
    }
  };
  let stopped = false;
  let reader: Reader | null = null;
  let engagement: string | null = null;
  let ids = 0;
  const ms = new Map<string, number>();
  const engine = await createEngine(
    {
      storage: new MemoryStorage(),
      newId: () => `${run}-${(ids += 1)}`,
      randomNumbers: (count) => Array.from({ length: count }, (_, place) => place + 1),
      // Between two steps of the Autopilot AI, i.e. after each Turn.
      yieldToHost: async () => {
        if (reader !== null) {
          reader.readCombats(ms);
          ms.clear();
          const news = await reader.newsNow(false);
          if (news !== null) {
            tell({ kind: 'news', run, news, msOfTurns });
          }
        }
        await rest(nextTask);
      },
      // One after the other, so that a run is one thread's work, as it is where it is played alone.
      fightTacticalCombats: async (setupSeeds) => {
        // The run stands still until they are fought, so what it has not told yet is told before.
        const news = (await reader?.newsNow(true)) ?? null;
        if (news !== null) {
          tell({ kind: 'news', run, news, msOfTurns });
        }
        return rest(async () => {
          const results: TacticalCombatResult[] = [];
          for (const setupSeed of setupSeeds) {
            const fought = await foughtByThePage(run, setupSeed);
            ms.set(setupSeed, fought.ms);
            results.push(fought.result);
          }
          return results;
        });
      },
    },
    { autopilotAis: [...AUTOPILOT_AIS] },
  );
  let state: RunState = 'failed';
  let failure: string | null;
  try {
    playing.set(run, () => {
      stopped = true;
      for (const [ask, { run: of, fail }] of asked) {
        if (of === run) {
          asked.delete(ask);
          fail(new Error('The run was stopped.'));
        }
      }
      if (engagement !== null) {
        void engine.session.autopilot.disengage(engagement);
      }
    });
    value(await engine.session.globalConfiguration.set('autosaveLimit', 0));
    value(await engine.session.campaign.create({ seed: setup.seed }));
    reader = new Reader(engine);
    const engaged = value(
      await engine.session.autopilot.engage(
        setup.ai,
        { kind: 'turnAdvancements', count: turns },
        { quickCombats: setup.combats === 'quick' },
      ),
    );
    engagement = engaged.engagementId;
    const { reason, detail } = value(await engine.session.autopilot.whenDisengaged(engagement));
    state =
      reason === 'campaignEnded' ? 'ended' : stopped || reason === 'limitReached' ? 'stopped' : 'failed';
    failure = state === 'failed' ? (detail ?? `Autopilot was disengaged: ${reason}`) : null;
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  playing.delete(run);
  const live = engine.player.queries.getCurrentLiveWorldState();
  const status = engine.session.getStatus();
  if (live.ok && reader !== null) {
    reader.readCombats(ms);
    const news = await reader.newsNow(true);
    if (news !== null) {
      tell({ kind: 'news', run, news, msOfTurns });
    }
  }
  msOfTurns += performance.now() - since;
  const ending = live.ok ? live.value.ending : null;
  tell({
    kind: 'over',
    run,
    state,
    failure,
    campaignSetupSeed: (status.ok ? status.value.campaignSetupSeed : null) ?? setup.seed,
    ending: ending === null ? null : { ending: ending.ending, reasons: ending.reasons, turn: ending.turn },
    turn: live.ok ? live.value.turn : 0,
    msOfTurns,
  });
}

scope.addEventListener('message', ({ data }: MessageEvent<RunRequest>) => {
  if (data.kind === 'play') {
    void play(data.run, data.setup, data.turns);
  } else if (data.kind === 'stop') {
    playing.get(data.run)?.();
  } else {
    const answer = asked.get(data.ask);
    asked.delete(data.ask);
    if ('failure' in data.fought) {
      answer?.fail(new Error(data.fought.failure));
    } else {
      answer?.take(data.fought);
    }
  }
});
