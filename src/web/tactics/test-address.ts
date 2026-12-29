/**
 * TSUITE, Opening the Test suite screen: the address at which the game opens at the Test suite screen. It may name one
 * fight of the Tactical AI test suite, and a time in it, so that whoever tells of a fight hands it on as a link. Nothing
 * here reads a browser.
 */
import { COMBAT_MODES, TIME_UNIT } from '../../engine/index.ts';
import { SIMULATOR_QUERIES, simulatorAt } from '../../simulators/addresses.ts';
import { TEST_SEEDS, TEST_SUITE, isWatchedSeed } from './tactical-ai-tests.ts';
import type { TestFight } from './test-fights.ts';

/** The query of the address of a fight, which opens it at the time given, in Ticks, or else plays it from its start. */
export function testFightAddress({ mode, id, seed }: TestFight, time: number | null = null): string {
  const named = new URLSearchParams({ mode, test: id, seed });
  if (time !== null) {
    named.set('at', String(time / TIME_UNIT));
  }
  return `?${SIMULATOR_QUERIES.testSuite}&${named.toString()}`;
}

/** The fight, and the time in it, that the query of an address names; null where it names no fight of the suite. */
export function testFightOfAddress(
  search: string,
): { readonly fight: TestFight; readonly time: number | null } | null {
  const named = new URLSearchParams(search);
  const mode = COMBAT_MODES.find((each) => each === (named.get('mode') ?? 'turnBased'));
  const test = TEST_SUITE.find((each) => each.id === named.get('test'));
  const seed = named.get('seed') ?? TEST_SEEDS[0];
  if (
    simulatorAt(search) !== 'testSuite' ||
    mode === undefined ||
    test === undefined ||
    !isWatchedSeed(seed)
  ) {
    return null;
  }
  const at = Number(named.get('at') ?? Number.NaN);
  return { fight: { id: test.id, mode, seed }, time: at >= 0 ? Math.round(at * TIME_UNIT) : null };
}
