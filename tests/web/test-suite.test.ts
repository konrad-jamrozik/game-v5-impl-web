/**
 * Tests of TAITEST, Test run, as the command and the Test suite screen both judge it: what the pass condition of a test
 * asks of its fights, and that nothing is played after a Test tier that is not passed. That the screen plays the same
 * fights as the command is checked in `e2e/test-suite.spec.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createTacticalTools, type NonsenseKind, type RulesVariant } from '../../src/engine/index.ts';
import { TacticalRunner } from '../../src/web/tactical-combat/tactical-runner.ts';
import {
  NONSENSE,
  SUITE_STEPS,
  TEST_SEEDS,
  TEST_SUITE,
  type SuiteTest,
} from '../../src/web/tactics/tactical-ai-tests.ts';
import {
  begunFight,
  openArena,
  playFight,
  playOptionsOf,
  suiteTestOf,
  verdictOf,
  type TestFight,
  type TestResult,
} from '../../src/web/tactics/test-fights.ts';
import { TestJudges, resultIn, resultsIn } from '../../src/web/tactics/test-judges.ts';
import type { JudgedAnswer, JudgedAsk } from '../../src/web/tactics/test-worker.ts';

/** A fight in which everything held, without Nonsense, but for what is given. */
const resultOf = (fight: TestFight, other: Partial<TestResult> = {}): TestResult => ({
  ...fight,
  held: suiteTestOf(fight.id).expects.map(() => true),
  outcome: 'Won',
  rounds: 3,
  out: { agents: 0, enemies: 1 },
  nonsense: [],
  atStops: {},
  stops: 10,
  ...other,
});

/** Whether a test is passed when so many of its fights, the first ones, are as given and all others are without fault. */
const passesWith = (test: SuiteTest, count: number, other: Partial<TestResult>): boolean =>
  verdictOf(
    test,
    'turnBased',
    TEST_SEEDS.map((seed, place) =>
      resultOf({ id: test.id, mode: 'turnBased', seed }, place < count ? other : {}),
    ),
  ).passes;

/** Has each Web Worker judge its fights at once, each as `holds` says; returns what they were asked so far. */
function judgeAtOnce(holds: (fight: TestFight) => boolean): JudgedAsk[] {
  const asked: JudgedAsk[] = [];
  vi.stubGlobal(
    'Worker',
    class {
      private answer: (event: { data: JudgedAnswer }) => void = () => {};
      addEventListener(kind: string, listener: (event: { data: JudgedAnswer }) => void): void {
        if (kind === 'message') {
          this.answer = listener;
        }
      }
      postMessage(ask: JudgedAsk): void {
        asked.push(ask);
        const { fight } = ask;
        const result = resultOf(fight, { held: suiteTestOf(fight.id).expects.map(() => holds(fight)) });
        queueMicrotask(() => {
          this.answer({ data: { ok: true, result } });
        });
      }
      terminate(): void {}
    },
  );
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TAITEST: Test run', () => {
  it('passes a test up to the share of its fights and stops that each line of its pass condition allows', () => {
    const test = suiteTestOf('both_sides');
    const place = test.expects.findIndex(({ mode, share }) => mode === undefined && share < 1);
    const share = test.expects[place]!.share;
    const mayBreak = TEST_SEEDS.length - Math.ceil(share * TEST_SEEDS.length);
    const broken = { held: test.expects.map((_, each) => each !== place) };
    expect(passesWith(test, mayBreak, broken)).toBe(true);
    expect(passesWith(test, mayBreak + 1, broken)).toBe(false);

    const doing = (kind: NonsenseKind): Partial<TestResult> => ({
      nonsense: [{ kind, round: 1, time: 0, side: 'agents', by: null, who: null, what: '' }],
    });
    const mostOf = (kind: NonsenseKind): number => test.allows?.[kind] ?? NONSENSE[kind].most;
    const friendly = Math.floor(mostOf('friendlyFire') * TEST_SEEDS.length);
    expect(friendly).toBeGreaterThan(0);
    expect(passesWith(test, friendly, doing('friendlyFire'))).toBe(true);
    expect(passesWith(test, friendly + 1, doing('friendlyFire'))).toBe(false);
    expect(passesWith(test, 1, doing('fidget'))).toBe(false);

    // Of 10 stops in each of 20 fights, one more than the share.
    const stops = Math.floor(mostOf('inTheOpen') * 200);
    expect(passesWith(test, 1, { atStops: { inTheOpen: stops } })).toBe(true);
    expect(passesWith(test, 1, { atStops: { inTheOpen: stops + 1 } })).toBe(false);
  });

  it('plays each fight of one Test tier after the other, and nothing after a tier that is not passed', async () => {
    let fails: string | null = SUITE_STEPS[1]!.tests.at(-1)!.id;
    const asked = judgeAtOnce(({ id }) => id !== fails);
    const judges = new TestJudges();
    const runOf = async () => {
      judges.makeRun('turnBased');
      await vi.waitFor(() => {
        expect(judges.now().run?.state).not.toBe('plays');
      });
      return judges.now().run;
    };
    const played = () => asked.splice(0).map(({ fight: { id, seed } }) => `${id} ${seed}`);
    const fightsOf = (tests: readonly SuiteTest[]): string[] =>
      tests.flatMap(({ id }) => TEST_SEEDS.map((seed) => `${id} ${seed}`)).sort();

    expect(await runOf()).toEqual({ mode: 'turnBased', step: 1, state: 'failed' });
    expect(played().sort()).toEqual(fightsOf([...SUITE_STEPS[0]!.tests, ...SUITE_STEPS[1]!.tests]));

    // The next Test run plays every fight anew.
    fails = null;
    expect(await runOf()).toEqual({ mode: 'turnBased', step: SUITE_STEPS.length - 1, state: 'passed' });
    expect(played().sort()).toEqual(fightsOf(TEST_SUITE));
    judges.close();
  });

  it('keeps the results of each Variant apart from those of the game, whatever the Variant is called', async () => {
    const asked = judgeAtOnce(() => true);
    const judges = new TestJudges();
    const [test] = SUITE_STEPS[0]!.tests;
    const judgedWith = async (variant: RulesVariant | null) => {
      judges.judgeWith(variant);
      judges.judge(test!, 'turnBased');
      await vi.waitFor(() => {
        expect(resultsIn(judges.now(), test!, 'turnBased')).toHaveLength(TEST_SEEDS.length);
      });
      return asked.splice(0).map((ask) => ask.variant?.name ?? null);
    };
    const variant: RulesVariant = { name: 'one', values: { 'tactical_ai.weigh': { to_post: 0 } } };
    const other: RulesVariant = { name: 'one', values: { 'tactical_ai.weigh': { to_post: 1 } } };
    const allWith = (name: string | null) => TEST_SEEDS.map(() => name);
    expect(await judgedWith(null)).toEqual(allWith(null));
    expect(await judgedWith(variant)).toEqual(allWith('one'));
    expect(await judgedWith(other)).toEqual(allWith('one'));
    // All three are known by now.
    expect(await judgedWith(null)).toEqual([]);
    expect(await judgedWith({ ...variant, name: 'renamed' })).toEqual([]);

    // A fight that was watched counts only where it was fought with that with which the fights are judged.
    const fight: TestFight = { id: test!.id, mode: 'turnBased', seed: TEST_SEEDS[0]! };
    judges.add(resultOf(fight, { rounds: 99 }), null);
    expect(resultIn(judges.now(), fight)?.rounds).toBe(3);
    judges.add(resultOf(fight, { rounds: 99 }), variant);
    expect(resultIn(judges.now(), fight)?.rounds).toBe(99);
    judges.close();
  });

  it('plays a fight out on the page when its Worker fails', async () => {
    /** A Worker whose file is gone from the server: it tells so after it was asked, and never answers. */
    class Gone {
      private tell: () => void = () => {};
      addEventListener(kind: string, listener: () => void): void {
        if (kind === 'error') {
          this.tell = listener;
        }
      }
      postMessage(): void {
        queueMicrotask(() => {
          this.tell();
        });
      }
      terminate(): void {}
    }
    vi.stubGlobal('Worker', Gone);
    const fight: TestFight = { id: 'nearest_cover', mode: 'simultaneous', seed: TEST_SEEDS[0]! };
    const arena = await openArena();
    const runner = new TacticalRunner(createTacticalTools());
    const options = playOptionsOf(suiteTestOf(fight.id));
    const played = await runner.record(begunFight(arena, fight), options, 1);
    expect(played.ok && played.value.record).toEqual(playFight(arena, fight).record);
  });

  it('plays a fight the same whatever its thread has played before', async () => {
    const fightsBy = async (seeds: readonly string[]) => {
      // As a thread that has played nothing yet.
      vi.resetModules();
      const { openArena, playFight } = await import('../../src/web/tactics/test-fights.ts');
      const arena = await openArena();
      return new Map(
        seeds.map((seed) => {
          const { state } = playFight(arena, { id: 'nearest_cover', mode: 'turnBased', seed });
          return [seed, state.log];
        }),
      );
    };
    const seeds = TEST_SEEDS.slice(0, 4);
    expect(await fightsBy(seeds.toReversed())).toEqual(await fightsBy(seeds));
  });
});
