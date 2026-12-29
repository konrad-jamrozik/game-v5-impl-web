/// <reference lib="webworker" />
/**
 * ASIM: the Web Worker in which Autopilot runs are played; see `playing.ts`. It may play several, which then take turns:
 * after each Turn of one the next goes on. A Tactical combat is handed to the page, which has another Web Worker fight
 * it, so that no run waits for that of another one; see `launching.ts`.
 */
import type { CombatFought } from '../../simulators/runs/fighting.ts';
import {
  gameOfRuns,
  playRun,
  type RunNews,
  type RunOver,
  type RunPlayed,
} from '../../simulators/runs/playing.ts';
import type { RunGame, RunSetup } from '../../simulators/runs/run.ts';

export type RunRequest =
  /** With `turns` it is stopped after so many Turns; otherwise it goes on until its Campaign ending. */
  | { readonly kind: 'play'; readonly run: string; readonly setup: RunSetup; readonly turns?: number }
  | { readonly kind: 'stop'; readonly run: string }
  /** The answer to a `fight`. */
  | {
      readonly kind: 'fought';
      readonly ask: number;
      readonly fought: CombatFought | { readonly failure: string };
    };

export type RunAnswer =
  /** The Worker has read the game data: it can play. */
  | { readonly kind: 'ready'; readonly game: RunGame }
  | { readonly kind: 'news'; readonly run: string; readonly news: RunNews; readonly msOfTurns: number }
  /** Asks for a Tactical combat of a run to be fought. */
  | { readonly kind: 'fight'; readonly run: string; readonly ask: number; readonly setupSeed: string }
  | { readonly kind: 'over'; readonly run: string; readonly over: RunOver };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tell = (answer: RunAnswer, given: Transferable[] = []): void => {
  scope.postMessage(answer, given);
};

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

void gameOfRuns().then((game) => {
  tell({ kind: 'ready', game });
});

/** The Tactical combats that the page has fought for this Worker, by the numbers they were asked for with. */
const asked = new Map<
  number,
  {
    readonly run: string;
    readonly take: (fought: CombatFought) => void;
    readonly fail: (failure: Error) => void;
  }
>();
let asks = 0;

const foughtByThePage = (run: string, setupSeed: string): Promise<CombatFought> =>
  new Promise((take, fail) => {
    asks += 1;
    asked.set(asks, { run, take, fail });
    tell({ kind: 'fight', run, ask: asks, setupSeed });
  });

const playing = new Map<string, RunPlayed>();

scope.addEventListener('message', ({ data }: MessageEvent<RunRequest>) => {
  switch (data.kind) {
    case 'play': {
      const { run, setup, turns } = data;
      const own = playRun(
        run,
        setup,
        {
          fight: (setupSeed) => foughtByThePage(run, setupSeed),
          hear: (news, msOfTurns) => {
            tell(
              { kind: 'news', run, news, msOfTurns },
              news.seen.map(([, seen]) => seen.buffer),
            );
          },
          rest: nextTask,
        },
        turns,
      );
      playing.set(run, own);
      void own.over.then((over) => {
        playing.delete(run);
        tell({ kind: 'over', run, over });
      });
      return;
    }
    case 'stop':
      playing.get(data.run)?.stop();
      for (const [ask, { run, fail }] of asked) {
        if (run === data.run) {
          asked.delete(ask);
          fail(new Error('The run was stopped.'));
        }
      }
      return;
    case 'fought': {
      const answer = asked.get(data.ask);
      asked.delete(data.ask);
      if ('failure' in data.fought) {
        answer?.fail(new Error(data.fought.failure));
      } else {
        answer?.take(data.fought);
      }
    }
  }
});
