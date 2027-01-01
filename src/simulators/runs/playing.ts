/**
 * ASIM: plays an Autopilot run, i.e. a Campaign from its start to its Campaign ending, with an engine of its own that
 * keeps nothing. The Web Workers of the Autopilot simulator and the threads of `npm run autopilot:run` both play with it,
 * so that the same seed gives the same run in both. The Tactical combats are fought by whoever has the run played, e.g. by
 * other Web Workers. Where Modeled odds or the Assumed odds of its Variant decide the Missions, nobody fights.
 * Nothing here reads a browser.
 */
import { autopilotAisWith, type BasicAiThresholds } from '../../ai/index.ts';
import {
  MemoryStorage,
  createEngine,
  type CombatOutcome,
  type CombatTools,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
  type Engine,
  type GameDataView,
  type HistoryEntry,
  type Result,
  type RulesVariant,
  type TacticalCombatResult,
} from '../../engine/index.ts';
import { diceOf, rulesVariantOf, tuningOf, type MissionsByDice, type Variant } from '../variants/variant.ts';
import { resultByDice } from './dice.ts';
import type { CombatFought } from './fighting.ts';
import { TurnReader } from './turn-measures.ts';
import {
  decidedBy,
  endOfReport,
  runId,
  setupOf,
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
  type SettledSite,
  type TurnMeasures,
  type TurnTold,
} from './run.ts';
import { readStatsData, statsOf, type RunStats, type StatsData } from './run-stats.ts';
import { chartEntryOf } from './turn-entry.ts';

/** What was seen of a Combat, by its number in the run. */
type SeenCombat = readonly [n: number, seen: Uint8Array<ArrayBuffer>];

/** What came about in a run since it was told last, and how it stands. */
export interface RunNews {
  readonly game: RunGame;
  readonly turns: readonly RunTurn[];
  readonly combats: readonly RunCombat[];
  readonly settled: readonly SettledSite[];
  /** What was seen of these Combats, where the run keeps them from beginning to end. */
  readonly seen: readonly SeenCombat[];
  readonly now: RunNow;
  readonly stats: RunStats;
}

/** What is known of a run before its first Turn has ended. */
export const NOTHING_PLAYED: RunBody = {
  game: null,
  turns: [],
  now: null,
  stats: null,
  combats: [],
  settled: [],
};

/** The same once its news has come. */
export const withNews = (body: RunBody, news: RunNews): RunBody => ({
  game: news.game,
  turns: [...body.turns, ...news.turns],
  now: news.now,
  stats: news.stats,
  combats: [...body.combats, ...news.combats],
  settled: [...(body.settled ?? []), ...news.settled],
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

/** A Campaign as it stands, from which the names come that are told of its Turns. */
export interface NamedIn {
  readonly live: CurrentLiveWorldStateView;
  readonly retired: CurrentRetiredWorldStateView;
  readonly game: GameDataView;
}

/** What a run leaves to whoever has it played. */
interface RunHost {
  /** Gives what puts the Turns of a Campaign into words, by how it stands now. The words are those of the game's screens. */
  readonly tellTurns: (names: NamedIn) => (entry: HistoryEntry) => TurnTold;
  /** Whether it tells what was seen of its Combats, so that they are kept from beginning to end. */
  readonly whole: boolean;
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
/** No run reaches so many Turns: one without a limit goes on until its Campaign ending. */
const NO_LIMIT = 1_000_000;

function value<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

/** What the stats read of the game, and of the Variants played last, which takes a moment for each: by all it holds. */
const statsData = new Map<string, Promise<StatsData>>();
/** For so many Variants beside the game it is kept. */
const VARIANTS_KEPT = 4;

function dataOf(variant: RulesVariant | undefined): Promise<StatsData> {
  const key = JSON.stringify(variant ?? null);
  const data = statsData.get(key) ?? readStatsData(variant);
  statsData.delete(key);
  statsData.set(key, data);
  for (const [oldest] of [...statsData].slice(0, -VARIANTS_KEPT - 1)) {
    statsData.delete(oldest);
  }
  return data;
}

/** Reads the game data, which takes a second, so that a run begins at once after it. */
export async function readyToPlay(variant?: Variant): Promise<void> {
  await dataOf(rulesVariantOf(variant));
}

/** What a run is played with and measured by: the values of the game, with what its Variant changes. */
interface Played {
  readonly rules: RulesVariant | undefined;
  readonly data: StatsData;
  readonly thresholds: BasicAiThresholds;
  /** What decides its Missions in place of Combats; undefined where these do. */
  readonly dice: MissionsByDice | undefined;
}

async function playedIn(variant: Variant | undefined): Promise<Played> {
  const rules = rulesVariantOf(variant);
  return { rules, data: await dataOf(rules), thresholds: tuningOf(variant), dice: diceOf(variant) };
}

/** What the Assumed odds of a run make of the Combat that its engine asks for. */
function thrown(
  setupSeed: string,
  dice: MissionsByDice,
  { rules, game }: StatsData,
  tools: Pick<CombatTools, 'drawAftermath'>,
): TacticalCombatResult {
  const held = setupOf(setupSeed);
  if (held === null) {
    throw new Error('The Tactical setup seed of a Mission is damaged.');
  }
  return resultByDice(held, dice, {
    rules,
    armors: game.armors,
    drawAftermath: (setup, isWon) => tools.drawAftermath(setup, isWon),
  });
}

/** What is kept of the values with which a run was played. */
const gameOf = ({ data: { upgrades, panicLimit, game }, thresholds }: Played): RunGame => ({
  upgrades,
  ranks: game.ranks.map(({ name, minLevel }) => ({ name, minLevel })),
  agentParameters: game.agentParameters,
  ammoTypes: game.ammoTypes.map(({ id }) => id),
  panicLimit,
  leastOddsPct: thresholds.leastOddsPct,
  enemiesPerAgent: thresholds.enemiesPerAgent,
});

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
  private readonly whole: boolean;
  private readonly game: Played;
  private readonly tellTurns: RunHost['tellTurns'];
  private readonly initialAgents: number;
  private readonly turnReader: TurnReader;
  private turns = 0;
  private toldTurn = 0;
  private numbered = 0;
  private measures = new Map<number, Omit<TurnMeasures, 'actions'>>();
  private combats: RunCombat[] = [];
  private seen: SeenCombat[] = [];
  private toldAt = -Infinity;

  constructor(engine: Engine, { whole, tellTurns }: Pick<RunHost, 'whole' | 'tellTurns'>, game: Played) {
    this.engine = engine;
    this.whole = whole;
    this.tellTurns = tellTurns;
    this.game = game;
    this.initialAgents = value(engine.player.queries.getCurrentLiveWorldState()).agents.length;
    this.turnReader = new TurnReader(game.data.game, game.thresholds);
  }

  /** Takes what the Turn that has just ended brought; `fought` has its Tactical combats by their setup seeds. */
  readTurn(fought: ReadonlyMap<string, CombatFought>): void {
    const report = value(this.engine.player.queries.getTurnReport());
    if (report === null || report.turn === this.toldTurn) {
      return;
    }
    this.toldTurn = report.turn;
    const live = value(this.engine.player.queries.getCurrentLiveWorldState());
    const retired = value(this.engine.player.queries.getCurrentRetiredWorldState());
    this.measures.set(report.turn, this.turnReader.measure(live, retired));
    if (report.tacticalCombats.length === 0) {
      return;
    }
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
        odds: value(this.engine.session.combatSimulator.getOdds(setupSeed)),
        setupSeed,
        end: endOfReport(combat),
        ms: own?.ms ?? null,
      });
      if (this.whole && own !== null) {
        this.seen.push([this.numbered, own.seen]);
      }
    }
  }

  /** What has not been told yet, where it is time to tell it. */
  newsNow(atOnce: boolean): RunNews | null {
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
    const tell = fresh.length === 0 ? null : this.tellTurns({ live, retired, game: this.game.data.game });
    const { combats, seen, measures } = this;
    this.combats = [];
    this.seen = [];
    this.measures = new Map();
    return {
      game: gameOf(this.game),
      turns: fresh.map((entry): RunTurn => {
        const measured = measures.get(entry.turn);
        return {
          entry: chartEntryOf(entry),
          moneyAtStart: money.get(entry.turn) ?? null,
          panicAfterHundredths: entry.report.panicAfterHundredths,
          ...(tell === null ? {} : { told: tell(entry) }),
          ...(measured === undefined ? {} : { measures: { ...measured, actions: entry.actions.length } }),
        };
      }),
      combats,
      settled: this.turnReader.settledSince(live, retired),
      seen,
      now: {
        open: { turn: openEntry.turn, turnStart: openEntry.turnStart, turnEnd: openEntry.turnEnd },
        moneyAtStart: money.get(openEntry.turn) ?? null,
        sites: [...live.missionSites, ...retired.missionSites].map(
          ({ id, turnCreated, creationCombatRating }) => ({ id, turnCreated, creationCombatRating }),
        ),
      },
      stats: statsOf(player, this.game.data, this.game.thresholds, this.initialAgents),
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
  { whole, tellTurns, fight, hear, rest }: RunHost,
  stopping: Stopping,
): Promise<RunOver> {
  const clock = new Clock();
  let reader: Reader | null = null;
  let ids = 0;
  const fought = new Map<string, CombatFought>();
  const tell = (atOnce: boolean): void => {
    const news = reader?.newsNow(atOnce) ?? null;
    if (news !== null) {
      hear(news, clock.worked());
    }
  };
  const read = (atOnce: boolean): void => {
    reader?.readTurn(fought);
    fought.clear();
    tell(atOnce);
  };
  let engine: Engine | null = null;
  let state: RunState;
  let failure: string | null;
  try {
    const game = await playedIn(setup.variant);
    const { dice, rules } = game;
    const own = await createEngine(
      {
        storage: new MemoryStorage(),
        newId: () => `${run}-${(ids += 1)}`,
        randomNumbers: (count) => Array.from({ length: count }, (_, place) => place + 1),
        // Between two steps of the Autopilot AI, i.e. after each Turn.
        yieldToHost: async () => {
          read(false);
          await clock.pause(rest);
        },
        // One after the other, so that a run is one thread's work, as it is where it is played alone.
        fightTacticalCombats: async (setupSeeds) => {
          if (dice !== undefined) {
            return setupSeeds.map((setupSeed) =>
              thrown(setupSeed, dice, game.data, own.session.combatSimulator),
            );
          }
          // The run stands still until they are fought, so what it has not told yet is told before.
          tell(true);
          return clock.pause(async () => {
            const results: TacticalCombatResult[] = [];
            for (const setupSeed of setupSeeds) {
              const combat = await fight(setupSeed);
              fought.set(setupSeed, combat);
              results.push(combat.result);
            }
            return results;
          });
        },
      },
      { autopilotAis: autopilotAisWith(game.thresholds), ...(rules === undefined ? {} : { variant: rules }) },
    );
    engine = own;
    const { globalConfiguration, campaign, autopilot } = own.session;
    value(await globalConfiguration.set('autosaveLimit', 0));
    value(await campaign.create({ seed: setup.seed }));
    reader = new Reader(own, { whole, tellTurns }, game);
    const { engagementId } = value(
      await autopilot.engage(
        setup.ai,
        { kind: 'turnAdvancements', count: setup.turns ?? NO_LIMIT },
        { settlesQuickly: decidedBy(setup) === 'settled' },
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
    read(true);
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

/** Plays a run with an identifier. */
export function playRun(run: string, setup: RunSetup, host: RunHost): RunPlayed {
  const stopping: Stopping = { asked: false, disengage: () => undefined };
  return {
    over: played(run, setup, host, stopping),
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
