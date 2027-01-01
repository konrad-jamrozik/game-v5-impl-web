/**
 * MENU, Simulators: the screens on which the Game designer tries the game, and the key of an address's query that opens
 * the game at each. Nothing here reads a browser.
 */

/**
 * The key of each. CSIM, Opening the Combat simulator, and Demolition simulator; SSIM, Opening the Shooting simulator; TSIM, Opening the Tactics
 * simulator; TSUITE, Opening the Test suite screen, beside whose key the query may name a fight and a kept Test run,
 * see `tactics/test-address.ts`; ASIM, Opening the Autopilot simulator; OSIM, Opening the One-on-one simulator; and
 * CRVIEW, Opening the Combat rating viewer.
 */
export const SIMULATOR_QUERIES = {
  autopilotSimulator: 'autopilot-simulator',
  combatRatingViewer: 'combat-rating-viewer',
  combatSimulator: 'combat-simulator',
  demolitionSimulator: 'demolition-simulator',
  oneOnOneSimulator: 'one-on-one-simulator',
  shootingSimulator: 'shooting-simulator',
  tacticsSimulator: 'tactics-simulator',
  testSuite: 'tactical-ai-tests',
  valuesScreen: 'values',
} as const;

/** A screen on which the Game designer tries the game. */
export type Simulator = keyof typeof SIMULATOR_QUERIES;

const SIMULATORS = Object.keys(SIMULATOR_QUERIES) as readonly Simulator[];

/** The key that the Combat simulator had before 2026-12-28, which a kept link still has. */
const FORMER_COMBAT_SIMULATOR_QUERY = 'combat-simulator-v2';

/** QSIM, Opening the Quick combat simulator: the key that opens the Combat simulator with Quick combats. */
const QUICK_COMBATS_QUERY = 'quick-combat-simulator';

/** The simulator at which `search`, the query of an address with its question mark, opens the game; null for none. */
export function simulatorAt(search: string): Simulator | null {
  const query = new URLSearchParams(search);
  return (
    SIMULATORS.find((simulator) => query.has(SIMULATOR_QUERIES[simulator])) ??
    ([FORMER_COMBAT_SIMULATOR_QUERY, QUICK_COMBATS_QUERY].some((key) => query.has(key))
      ? 'combatSimulator'
      : null)
  );
}

/** Whether such a query opens the Combat simulator with Quick combats, whichever kind it was left with. */
export const opensQuickCombats = (search: string): boolean =>
  new URLSearchParams(search).has(QUICK_COMBATS_QUERY);
