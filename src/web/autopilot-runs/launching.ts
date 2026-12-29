/**
 * ASIM, Launch: plays Autopilot runs at once and tells how each of them stands. A few Web Workers play the Campaigns, and
 * the Combat pool fights their Tactical combats, so that however many runs go on, no more threads work than the computer
 * has. Each run is kept as soon as it has ended; see `kept-runs.ts`.
 */
import { useSyncExternalStore } from 'react';
import { GAME_BUILD, type CombatOutcome } from '../../engine/index.ts';
import { workerFailure } from '../worker-failure.ts';
import { MOST_RUNS } from './choices.ts';
import { CombatPool, CombatStopped, threadsOffered, type CombatAsked } from './combat-pool.ts';
import type { CombatStanding } from './combat-worker.ts';
import { keepLaunch, keepRun } from './kept-runs.ts';
import { shareOfCombats, shareOfRun } from './measuring.ts';
import {
  launchId,
  otherwiseIn,
  runId,
  type LaunchHead,
  type LaunchTimes,
  type Otherwise,
  type Run,
  type RunBody,
  type RunCombat,
  type RunGame,
  type RunHead,
  type RunSetup,
  type RunState,
} from '../../simulators/runs/run.ts';
import type { RunAnswer, RunRequest } from './run-worker.ts';

/** How many Web Workers play the Campaigns of runs whose Tactical combats others fight: that is little work. */
const WORKERS_BESIDE_COMBATS = 4;
/** How often the screen hears what is new, in milliseconds. */
const SHOWN_EVERY = 250;

/** The Tactical combat that a run waits for: that of its Mission by its Tactical setup seed, and how it stands. */
interface CombatUnderWay {
  readonly setupSeed: string;
  /** Null while no Web Worker has begun it. */
  readonly standing: CombatStanding | null;
}

/** An Autopilot run of the launch that goes on or was the last. */
export interface PlayedRun {
  readonly id: string;
  readonly place: number;
  readonly setup: RunSetup;
  readonly state: 'playing' | RunState;
  readonly failure: string | null;
  readonly body: RunBody;
  readonly underWay: CombatUnderWay | null;
  readonly ms: RunHead['ms'];
  /** The run that this one plays again, and where it first went otherwise. */
  readonly replay: { readonly of: Run; readonly otherwise: Otherwise | null } | null;
  /** Once it has ended. */
  readonly head: RunHead | null;
}

export interface Launch {
  readonly head: LaunchHead;
  /** Whether its runs play again what others played. */
  readonly replays: boolean;
  /** `starting` until the Web Workers are there; `measuring` while it is measured how long the runs take alone. */
  readonly state: 'starting' | 'playing' | 'measuring' | 'over';
  readonly runs: readonly PlayedRun[];
  /** When its runs began, by `performance.now`. */
  readonly begunAt: number;
}

const NOTHING: RunBody = { game: null, turns: [], now: null, stats: null, combats: [] };

/** The Combat pool of the page: the runs and the What-ifs share it. */
let pool: CombatPool | null = null;
export const combatPool = (): CombatPool => (pool ??= new CombatPool());

let current: Launch | null = null;
let shown: Launch | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows how the launch stands: at once, or soon with whatever else is new by then. */
function show(atOnce: boolean): void {
  const tell = () => {
    clearTimeout(timer);
    timer = undefined;
    shown = current;
    for (const listener of listeners) {
      listener();
    }
  };
  if (atOnce) {
    tell();
  } else {
    timer ??= setTimeout(tell, SHOWN_EVERY);
  }
}

/** What is played now, beside what `current` shows of it: the Web Workers, and what stops a run's Tactical combat. */
interface Players {
  readonly workers: readonly Worker[];
  readonly workerOf: ReadonlyMap<string, Worker>;
  readonly combats: Map<string, CombatAsked>;
  /** Whether a run of the launch is kept already, and the launch with it. */
  kept: boolean;
}
let players: Players | null = null;

function changeRun(id: string, change: (run: PlayedRun) => PlayedRun): void {
  if (current !== null) {
    current = { ...current, runs: current.runs.map((run) => (run.id === id ? change(run) : run)) };
    show(false);
  }
}

const runWith = (id: string): PlayedRun | null => current?.runs.find((run) => run.id === id) ?? null;

const outcomesOf = (combats: readonly RunCombat[]): Record<CombatOutcome, number> => {
  const counts: Record<CombatOutcome, number> = { Won: 0, Retreated: 0, Wiped: 0 };
  for (const { end } of combats) {
    counts[end.outcome] += 1;
  }
  return counts;
};

/** Has the Combat pool fight a Tactical combat of a run, and tells its Worker how it ended. */
async function fightFor(
  worker: Worker,
  { run, ask, setupSeed }: Extract<RunAnswer, { kind: 'fight' }>,
): Promise<void> {
  const own = players;
  changeRun(run, (was) => ({ ...was, underWay: { setupSeed, standing: null } }));
  const asked = combatPool().fight({ setupSeed, kind: 'tactical' }, (standing) => {
    changeRun(run, (was) => ({ ...was, underWay: { setupSeed, standing } }));
  });
  own?.combats.set(run, asked);
  let fought: Extract<RunRequest, { kind: 'fought' }>['fought'];
  try {
    const { result, ms } = await asked.fought;
    fought = { result, ms };
    changeRun(run, (was) => ({ ...was, underWay: null, ms: { ...was.ms, combats: was.ms.combats + ms } }));
  } catch (error) {
    fought = { failure: error instanceof Error ? error.message : String(error) };
    // What was done of a Tactical combat that was stopped is work of the run as well.
    changeRun(run, (was) =>
      error instanceof CombatStopped
        ? { ...was, underWay: null, ms: { ...was.ms, combats: was.ms.combats + error.ms } }
        : { ...was, underWay: null, failure: was.failure ?? String(error) },
    );
  }
  own?.combats.delete(run);
  if (players === own) {
    worker.postMessage({ kind: 'fought', ask, fought } satisfies RunRequest);
  }
}

/** Takes the end of a run: from now on it has a head, and it is kept. */
function endRun(id: string, end: Omit<Extract<RunAnswer, { kind: 'over' }>, 'kind' | 'run'>): void {
  const run = runWith(id);
  if (current === null || run === null || run.head !== null) {
    return;
  }
  const failure = end.failure ?? (end.state === 'failed' ? run.failure : null);
  const head: RunHead = {
    ...run.setup,
    id,
    launch: current.head.id,
    place: run.place,
    gameBuild: GAME_BUILD,
    campaignSetupSeed: end.campaignSetupSeed,
    ended: new Date().toISOString(),
    state: end.state,
    failure,
    turn: end.turn,
    ending: end.ending,
    outcomes: outcomesOf(run.body.combats),
    ms: { turns: end.msOfTurns, combats: run.ms.combats },
    replayOf:
      run.replay === null
        ? null
        : { run: run.replay.of.head.id, otherwiseFrom: run.replay.otherwise?.turn ?? null },
  };
  changeRun(id, (was) => ({ ...was, state: end.state, failure, head, ms: head.ms, underWay: null }));
  // A run that never began has nothing to keep, and a Replay that went as its run did has nothing new.
  if (run.body.now !== null && (run.replay === null || run.replay.otherwise !== null)) {
    if (players !== null && !players.kept) {
      players.kept = true;
      keepLaunch(current.head);
    }
    keepRun({ head, body: run.body });
  }
  if (current.runs.every((each) => each.head !== null)) {
    void endLaunch();
  }
}

/** Once the last run has ended: measures how long they take alone, and keeps what the launch came to. */
async function endLaunch(): Promise<void> {
  const own = current;
  if (own === null) {
    return;
  }
  const elapsed = performance.now() - own.begunAt;
  const tactical = own.head.combats === 'tactical';
  const threads = tactical ? combatPool().takeBusiest() : (players?.workers.length ?? 1);
  const { kept } = players ?? { kept: false };
  closePlayers();
  const finish = (alone: number | null) => {
    if (current?.head.id !== own.head.id) {
      return;
    }
    const times: LaunchTimes = { elapsed, alone, threads };
    current = { ...current, head: { ...current.head, times }, state: 'over' };
    show(true);
    if (kept) {
      keepLaunch(current.head);
    }
  };
  const played = own.runs.filter(({ ms }) => ms.turns > 0).length;
  if (played < 2) {
    // One run took as long as the launch, and where none began there is nothing to measure.
    finish(played === 0 ? null : elapsed);
    return;
  }
  const worked = own.runs.reduce((sum, { ms }) => sum + ms.turns + ms.combats, 0);
  // Until it is measured, the time that the runs take one after the other is not known; it is kept so, if the page is closed.
  const head: LaunchHead = { ...own.head, times: { elapsed, alone: null, threads } };
  current = { ...own, head, state: 'measuring' };
  if (kept) {
    keepLaunch(head);
  }
  show(true);
  const share = await combatPool().alone(async (fight) => {
    const combats = own.runs.flatMap(({ body }) =>
      body.combats.flatMap(({ setupSeed, ms }) => (ms === null ? [] : [{ setupSeed, ms }])),
    );
    if (tactical) {
      return shareOfCombats(combats, fight).catch(() => null);
    }
    const played = own.runs
      .filter(({ body }) => body.turns.length > 0)
      .sort((a, b) => a.ms.turns - b.ms.turns);
    const middle = played[Math.floor(played.length / 2)];
    return middle === undefined ? null : shareOfRun(middle.setup, middle.body.turns.length, middle.ms.turns);
  });
  // Alone a run never takes longer than among the others, even if another program slowed the computer down just then.
  finish(share === null ? null : worked * Math.min(1, share));
}

function hear(worker: Worker, answer: Exclude<RunAnswer, { kind: 'ready' }>): void {
  switch (answer.kind) {
    case 'news': {
      const { run, news, msOfTurns } = answer;
      changeRun(run, (was) => {
        const body: RunBody = {
          game: was.body.game,
          turns: [...was.body.turns, ...news.turns],
          combats: [...was.body.combats, ...news.combats],
          now: news.now,
          stats: news.stats,
        };
        const replay =
          was.replay === null || was.replay.otherwise !== null
            ? was.replay
            : {
                ...was.replay,
                otherwise: otherwiseIn(was.replay.of.body, body, was.body.turns.length),
              };
        return { ...was, body, replay, ms: { ...was.ms, turns: msOfTurns } };
      });
      return;
    }
    case 'fight':
      void fightFor(worker, answer);
      return;
    case 'over':
      endRun(answer.run, answer);
  }
}

/** One run to be played, and the run that it plays again, if any. */
export interface RunPlan {
  readonly setup: RunSetup;
  readonly was: Run | null;
}

/** Launches Autopilot runs, unless a launch still goes on. */
export function launchRuns(plans: readonly RunPlan[]): void {
  const first = plans[0];
  if (first === undefined || (current !== null && current.state !== 'over')) {
    return;
  }
  const now = new Date();
  const id = launchId(now, Math.random());
  const { combats, ai } = first.setup;
  const runs = plans.slice(0, MOST_RUNS).map(({ setup, was }, index): PlayedRun => ({
    id: runId(id, index + 1),
    place: index + 1,
    setup,
    state: 'playing',
    failure: null,
    body: NOTHING,
    underWay: null,
    ms: { turns: 0, combats: 0 },
    replay: was === null ? null : { of: was, otherwise: null },
    head: null,
  }));
  current = {
    head: {
      id,
      begun: now.toISOString(),
      combats,
      ai,
      runs: runs.length,
      gameBuild: GAME_BUILD,
      times: null,
    },
    replays: runs.some(({ replay }) => replay !== null),
    state: 'starting',
    runs,
    begunAt: performance.now(),
  };
  // Runs of both kinds may be played again together: each kind asks for its own number of Workers.
  const quick = runs.filter(({ setup }) => setup.combats === 'quick').length;
  const count = Math.max(
    Math.min(quick, threadsOffered()),
    Math.min(runs.length - quick, WORKERS_BESIDE_COMBATS),
  );
  const workers = Array.from(
    { length: count },
    () => new Worker(new URL('./run-worker.ts', import.meta.url), { type: 'module' }),
  );
  const workerOf = new Map<string, Worker>();
  runs.forEach((run, index) => {
    const worker = workers[index % workers.length];
    if (worker !== undefined) {
      workerOf.set(run.id, worker);
    }
  });
  const own: Players = { workers, workerOf, combats: new Map(), kept: false };
  players = own;
  combatPool().takeBusiest();
  const starting = new Set(workers);
  let game: RunGame | null = null;
  /**
   * Takes that a Worker has read the game data, which takes it a second, or that it could not be loaded. After the last
   * of them the clock starts, and with it every run that was not stopped meanwhile.
   */
  const started = (worker: Worker): void => {
    if (!starting.delete(worker) || starting.size > 0 || current === null || current.state !== 'starting') {
      return;
    }
    current = {
      ...current,
      state: 'playing',
      begunAt: performance.now(),
      runs: current.runs.map((run) => ({ ...run, body: { ...run.body, game } })),
    };
    show(true);
    for (const { id: run, setup, head } of current.runs) {
      if (head === null) {
        workerOf.get(run)?.postMessage({ kind: 'play', run, setup } satisfies RunRequest);
      }
    }
  };
  for (const worker of workers) {
    worker.addEventListener('message', ({ data }: MessageEvent<RunAnswer>) => {
      if (players !== own || current === null) {
        return;
      }
      if (data.kind === 'ready') {
        ({ game } = data);
        started(worker);
      } else {
        hear(worker, data);
      }
    });
    worker.addEventListener('error', (event) => {
      if (players !== own) {
        return;
      }
      for (const run of current?.runs ?? []) {
        if (workerOf.get(run.id) === worker) {
          endRun(run.id, {
            state: 'failed',
            failure: workerFailure(event),
            campaignSetupSeed: run.setup.seed,
            ending: null,
            turn: run.body.stats?.turn ?? 1,
            msOfTurns: run.ms.turns,
          });
        }
      }
      started(worker);
    });
  }
  show(true);
}

/** Stops a run after what it has played so far, which is kept. */
export function stopRun(id: string): void {
  const run = runWith(id);
  if (run !== null && current?.state === 'starting') {
    // Its Worker still reads the game data, and does not know the run yet.
    const { seed } = run.setup;
    endRun(id, {
      state: 'stopped',
      failure: null,
      campaignSetupSeed: seed,
      ending: null,
      turn: 1,
      msOfTurns: 0,
    });
    return;
  }
  players?.workerOf.get(id)?.postMessage({ kind: 'stop', run: id } satisfies RunRequest);
  players?.combats.get(id)?.stop();
}

export function stopLaunch(): void {
  for (const run of current?.runs ?? []) {
    if (run.head === null) {
      stopRun(run.id);
    }
  }
}

function closePlayers(): void {
  for (const worker of players?.workers ?? []) {
    worker.terminate();
  }
  players = null;
}

/** Whether runs still go on. */
export const runsGoOn = (): boolean => current !== null && current.runs.some(({ head }) => head === null);

/** Lets go of everything as the Autopilot simulator closes: what still goes on is lost. */
export function closeLaunch(): void {
  closePlayers();
  pool?.close();
  pool = null;
  current = null;
  show(true);
}

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The launch that goes on, or the one that was the last since the Autopilot simulator was opened. */
export const useLaunch = (): Launch | null => useSyncExternalStore(listeningTo, () => shown);
