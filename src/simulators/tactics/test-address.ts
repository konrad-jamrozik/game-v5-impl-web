/**
 * TSUITE, Opening the Test suite screen: the address at which the game opens at the Test suite screen. It may name one
 * fight of the Tactical AI test suite, and a time in it, or a Test run that the folder keeps, so that whoever tells of
 * either hands it on as a link. Nothing here reads a browser.
 */
import { COMBAT_MODES, TIME_UNIT } from '../../engine/index.ts';
import { SIMULATOR_QUERIES, simulatorAt } from '../addresses.ts';
import { TEST_SEEDS, TEST_SUITE, isWatchedSeed } from './tactical-ai-tests.ts';
import type { TestFight } from './test-fights.ts';

/** What the Test suite screen is asked to show. */
export interface SuiteAsked {
  /** The name of a kept Test run, by which it tells how the tests stand; null where it judges them by itself. */
  readonly run: string | null;
  /** The fight to watch; null where that is left to the screen. */
  readonly fight: TestFight | null;
  /** The time in the fight, in Ticks, at which it stands; null where it is played from its start. */
  readonly time: number | null;
}

/** The query of the address of a fight, which opens it at the time given, in Ticks, or else plays it from its start. */
export function testFightAddress({ mode, id, seed }: TestFight, time: number | null = null): string {
  const named = new URLSearchParams({ mode, test: id, seed });
  if (time !== null) {
    named.set('at', String(time / TIME_UNIT));
  }
  return `?${SIMULATOR_QUERIES.testSuite}&${named.toString()}`;
}

/** The query of the address of a kept Test run, and of a fight of it where one is given. */
export const testRunAddress = (run: string, fight?: TestFight): string =>
  `${fight === undefined ? `?${SIMULATOR_QUERIES.testSuite}` : testFightAddress(fight)}&run=${run}`;

function fightIn(named: URLSearchParams): TestFight | null {
  const mode = COMBAT_MODES.find((each) => each === (named.get('mode') ?? 'turnBased'));
  const test = TEST_SUITE.find((each) => each.id === named.get('test'));
  const seed = named.get('seed') ?? TEST_SEEDS[0];
  return mode === undefined || test === undefined || !isWatchedSeed(seed)
    ? null
    : { id: test.id, mode, seed };
}

/**
 * What an address, or the query of one, asks the Test suite screen to show; null where it opens it without a word on that,
 * and for any other text.
 */
export function suiteAskedBy(address: string): SuiteAsked | null {
  const [search = ''] = address.slice(Math.max(0, address.indexOf('?'))).split('#');
  const named = new URLSearchParams(search);
  const [run, fight] = [named.get('run'), fightIn(named)];
  if (simulatorAt(search) !== 'testSuite' || (run === null && fight === null)) {
    return null;
  }
  const at = fight === null ? Number.NaN : Number(named.get('at') ?? Number.NaN);
  return { run, fight, time: at >= 0 ? Math.round(at * TIME_UNIT) : null };
}
