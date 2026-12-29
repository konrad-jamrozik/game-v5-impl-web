/**
 * TSUITE: judges the fights of the Tactical AI test suite apart from the drawing, several at once, each in a Web Worker of
 * its own, and makes a whole Test run, with the game as it is or with a Variant. What came of each fight is kept until the
 * page is left, and nowhere else: the same Game build plays the same fight again, so nothing is lost with it.
 */
import type { CombatMode, RulesVariant } from '../../engine/index.ts';
import { isPlayedAlike } from '../../simulators/variants/variant.ts';
import { SUITE_STEPS, TEST_SEEDS, type SuiteTest } from './tactical-ai-tests.ts';
import { FIGHTS_AT_ONCE, verdictOf, type TestFight, type TestResult } from './test-fights.ts';
import type { JudgedAnswer, JudgedAsk } from './test-worker.ts';
import { workerFailure } from '../worker-failure.ts';

/** A Test run made on the screen: the step of `SUITE_STEPS` it is at, or at which it ended. */
interface SuiteRun {
  readonly mode: CombatMode;
  readonly step: number;
  readonly state: 'plays' | 'passed' | 'failed' | 'stopped';
}

/** What is known of the suite so far, as the fights go with one Variant or with the game as it is. */
export interface SuiteKnown {
  /** VARIANT: the one with which the fights are played; null for the game as it is. */
  readonly variant: RulesVariant | null;
  /** What came of each fight that was judged, by `keyOf`. */
  readonly results: ReadonlyMap<string, TestResult>;
  /** The Test run under way, or the one made last. */
  readonly run: SuiteRun | null;
  /** Why a fight could not be played; null where none was refused. */
  readonly failure: string | null;
}

const nothingKnown = (variant: RulesVariant | null): SuiteKnown => ({
  variant,
  results: new Map(),
  run: null,
  failure: null,
});

const keyOf = ({ mode, id, seed }: TestFight): string => `${mode} ${id} ${seed}`;

/** The fights of a test in a Combat mode, one for each seed. */
export const fightsOf = ({ id }: Pick<SuiteTest, 'id'>, mode: CombatMode): TestFight[] =>
  TEST_SEEDS.map((seed) => ({ id, mode, seed }));

/** What came of one fight, or null while it is not judged. */
export const resultIn = ({ results }: SuiteKnown, fight: TestFight): TestResult | null =>
  results.get(keyOf(fight)) ?? null;

/** What came of the fights of a test that are judged, in the order of their seeds. */
export const resultsIn = (known: SuiteKnown, test: Pick<SuiteTest, 'id'>, mode: CombatMode): TestResult[] =>
  fightsOf(test, mode).flatMap((fight) => resultIn(known, fight) ?? []);

/** How many Workers there are at most: two cores stay free for the screen. */
const workerCount = (): number =>
  Math.max(1, Math.min(FIGHTS_AT_ONCE, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2));

/** How long, in milliseconds, the Workers are kept once they have nothing to play: they hold a few gigabytes together. */
const REST_TIME = 20_000;

export class TestJudges {
  private known: SuiteKnown = nothingKnown(null);
  /** What is known with every other Variant with which fights were judged. */
  private others: readonly SuiteKnown[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly workers = new Map<Worker, TestFight | null>();
  /** What ends the Workers once they have had nothing to play for `REST_TIME`. */
  private rest: ReturnType<typeof setTimeout> | undefined;
  /** The fights still to be played, the next one first. */
  private waiting: TestFight[] = [];
  /** The step of a Test run whose fights are awaited, and what goes on once all of them are judged. */
  private awaited: { readonly fights: readonly TestFight[]; readonly then: () => void } | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly now = (): SuiteKnown => this.known;

  /**
   * VARIANT: judges with a Variant, or with the game as it is, from now on. What was judged with another one stays, and is
   * known again once that is judged with again.
   */
  judgeWith(variant: RulesVariant | null): void {
    const isWith = (known: SuiteKnown): boolean => isPlayedAlike(known.variant, variant);
    if (isWith(this.known)) {
      if (this.known.variant !== variant) {
        // The same under another name, e.g. since it was kept.
        this.change({ variant });
      }
      return;
    }
    // Their Workers play with the one before.
    this.close();
    const known = this.others.find(isWith) ?? nothingKnown(variant);
    this.others = [...this.others.filter((other) => other !== known), this.known];
    this.change({ ...known, variant });
  }

  /** Judges the fights of a test that are not judged yet, before whatever else waits. */
  judge(test: SuiteTest, mode: CombatMode): void {
    const wanted = fightsOf(test, mode).filter((fight) => resultIn(this.known, fight) === null);
    if (wanted.length > 0 && this.known.failure !== null) {
      // They are tried anew, so what kept others from being played may no longer hold.
      this.change({ failure: null });
    }
    const keys = new Set(wanted.map(keyOf));
    this.waiting = [...wanted, ...this.waiting.filter((fight) => !keys.has(keyOf(fight)))];
    this.give();
  }

  /**
   * Keeps what came of a fight that was played elsewhere, i.e. of the one that is watched, where it was fought with that
   * with which the fights are judged now.
   */
  add(result: TestResult, variant: RulesVariant | null): void {
    if (isPlayedAlike(variant, this.known.variant)) {
      this.change({ results: new Map(this.known.results).set(keyOf(result), result) });
      this.goOn();
    }
  }

  /** TAITEST, Test run: plays every step of the suite anew, in order, up to the first that is not passed whole. */
  makeRun(mode: CombatMode): void {
    const others = [...this.known.results].filter(([, result]) => result.mode !== mode);
    this.waiting = [];
    this.change({ results: new Map(others), failure: null });
    this.play(mode, 0);
  }

  /** Stops the Test run under way; what it has judged so far stays. */
  stopRun(): void {
    const { run } = this.known;
    if (run?.state === 'plays') {
      this.waiting = [];
      this.awaited = null;
      this.change({ run: { ...run, state: 'stopped' } });
    }
  }

  /** A fight that cannot be played ends whatever is being judged: it is a mistake in the Game build. */
  fail(message: string): void {
    this.stopRun();
    this.waiting = [];
    this.change({ failure: message });
  }

  /** Ends the Workers, e.g. when the screen closes. What is known stays. */
  close(): void {
    this.stopRun();
    this.waiting = [];
    this.endWorkers();
  }

  private endWorkers(): void {
    clearTimeout(this.rest);
    for (const worker of this.workers.keys()) {
      worker.terminate();
    }
    this.workers.clear();
  }

  private play(mode: CombatMode, step: number): void {
    const { tests } = SUITE_STEPS[step] as (typeof SUITE_STEPS)[number];
    const fights = tests.flatMap((test) => fightsOf(test, mode));
    this.awaited = {
      fights,
      then: () => {
        const passed = tests.every((test) => verdictOf(test, mode, resultsIn(this.known, test, mode)).passes);
        if (!passed || step === SUITE_STEPS.length - 1) {
          this.change({ run: { mode, step, state: passed ? 'passed' : 'failed' } });
        } else {
          this.play(mode, step + 1);
        }
      },
    };
    this.change({ run: { mode, step, state: 'plays' } });
    this.waiting = [...this.waiting, ...fights.filter((fight) => resultIn(this.known, fight) === null)];
    this.give();
    this.goOn();
  }

  /** Goes on with the Test run once every fight of its step is judged. */
  private goOn(): void {
    const { awaited } = this;
    if (awaited !== null && awaited.fights.every((fight) => resultIn(this.known, fight) !== null)) {
      this.awaited = null;
      awaited.then();
    }
  }

  /** Gives the fights that wait to the Workers that have none, of which there are only as many as have been needed. */
  private give(): void {
    clearTimeout(this.rest);
    const played = new Set(
      [...this.workers.values()].flatMap((fight) => (fight === null ? [] : [keyOf(fight)])),
    );
    this.waiting = this.waiting.filter(
      (fight) => !played.has(keyOf(fight)) && resultIn(this.known, fight) === null,
    );
    const idle = [...this.workers].flatMap(([worker, fight]) => (fight === null ? [worker] : []));
    while (this.waiting.length > 0) {
      const worker = idle.pop() ?? (this.workers.size < workerCount() ? this.open() : null);
      if (worker === null) {
        return;
      }
      const fight = this.waiting.shift() as TestFight;
      this.workers.set(worker, fight);
      worker.postMessage({ fight, variant: this.known.variant } satisfies JudgedAsk);
    }
    if ([...this.workers.values()].every((fight) => fight === null)) {
      this.rest = setTimeout(() => {
        this.endWorkers();
      }, REST_TIME);
    }
  }

  private open(): Worker {
    const worker = new Worker(new URL('./test-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (event: MessageEvent<JudgedAnswer>) => {
      this.workers.set(worker, null);
      const answer = event.data;
      if (answer.ok) {
        this.add(answer.result, this.known.variant);
      } else {
        this.fail(answer.message);
      }
      this.give();
    });
    worker.addEventListener('error', (event) => {
      // It answers no more, so it neither keeps its fight nor is given another.
      worker.terminate();
      this.workers.delete(worker);
      this.fail(workerFailure(event));
    });
    return worker;
  }

  private change(change: Partial<SuiteKnown>): void {
    this.known = { ...this.known, ...change };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** One for the whole page, so that what was judged is still known when the screen is opened again. */
export const testJudges = new TestJudges();
