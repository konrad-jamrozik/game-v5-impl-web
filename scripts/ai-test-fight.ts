/**
 * TAITEST, Test run: the worker thread that `ai-test.ts` and `ai-compare.ts` hand each fight to. It plays one Tactical AI
 * test or one Normal map on one seed, as the Test suite screen of the game does, and returns what the pass condition reads
 * of the fight.
 */
import { LOOK_AHEAD } from '../src/engine/mechanics/tactical-combat/tactical-ai/forecast.ts';
import { WEIGHTS, forgetKept } from '../src/engine/mechanics/tactical-combat/tactical-ai/weigh.ts';
import {
  openArena,
  playFight,
  resultOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../src/web/tactics/test-fights.ts';
import { serveJobs } from './side-by-side.ts';
import type { TriedValue } from './tried-values.ts';

/** One fight to play. */
export interface TestJob extends TestFight {
  /** Values to try in place of those of the game. */
  readonly tried: readonly TriedValue[];
}

/** The numbers by which the Tactical AI weighs and looks ahead, and what they are while nothing is tried. */
const NUMBERS = { weigh: WEIGHTS, forecast: LOOK_AHEAD } as const;
const PLAIN = { weigh: { ...WEIGHTS }, forecast: { ...LOOK_AHEAD } } as const;
let numbersNow = '[]';

/** Has the Tactical AI weigh and look ahead by those of the values that are numbers of its own, and by no others. */
function weighBy(tried: readonly TriedValue[]): void {
  const own = tried.filter((each) => each.of === 'weigh' || each.of === 'forecast');
  const text = JSON.stringify(own);
  if (text === numbersNow) {
    return;
  }
  numbersNow = text;
  Object.assign(WEIGHTS, PLAIN.weigh);
  Object.assign(LOOK_AHEAD, PLAIN.forecast);
  for (const { of, property, value } of own) {
    const numbers = NUMBERS[of as keyof typeof NUMBERS];
    if (!(property in numbers)) {
      throw new Error(`There is no ${of}.${property}.`);
    }
    Object.assign(numbers, { [property]: value });
  }
  // What was worked out for a ground by the other numbers holds no more.
  forgetKept();
}

/** Has what is played from now on go by the values to try, and gives the arena for that. */
export function tryIn(opened: Arena, tried: readonly TriedValue[]): Arena {
  weighBy(tried);
  const values = { ...opened.values };
  for (const { of, property, value } of tried) {
    if (of === 'weigh' || of === 'forecast') {
      continue;
    }
    if (!(property in values[of])) {
      throw new Error(`The ${of} values have no ${property}.`);
    }
    values[of] = { ...values[of], [property]: value } as never;
  }
  return { ...opened, values };
}

let opened: Promise<Arena> | null = null;

serveJobs(async ({ tried, ...fight }: TestJob): Promise<TestResult> => {
  const arena = tryIn(await (opened ??= openArena()), tried);
  const { record } = playFight(arena, fight);
  return resultOf(fight, record);
});
