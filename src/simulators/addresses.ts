/**
 * MENU, Simulators: the screens on which the Game designer tries the game, and the key of an address's query that opens
 * the game at each. Nothing here reads a browser.
 */

/**
 * The key of each. QSIM, Opening the Quick combat simulator; CSIM, Opening the Combat simulator; SSIM, Opening the Shooting
 * simulator; TSIM, Opening the Tactics simulator; TSUITE, Opening the Test suite screen, beside whose key the query may
 * name a fight, see `src/web/tactics/test-address.ts`; and ASIM, Opening the Autopilot simulator.
 */
export const SIMULATOR_QUERIES = {
  autopilotSimulator: 'autopilot-simulator',
  combatSimulator: 'combat-simulator',
  shootingSimulator: 'shooting-simulator',
  tacticsSimulator: 'tactics-simulator',
  testSuite: 'tactical-ai-tests',
  quickCombatSimulator: 'quick-combat-simulator',
} as const;

/** A screen on which the Game designer tries the game. */
export type Simulator = keyof typeof SIMULATOR_QUERIES;

const SIMULATORS = Object.keys(SIMULATOR_QUERIES) as readonly Simulator[];

/** The key that the Combat simulator had before 2026-12-28, which a kept link still has. */
const FORMER_COMBAT_SIMULATOR_QUERY = 'combat-simulator-v2';

/** The simulator at which `search`, the query of an address with its question mark, opens the game; null for none. */
export function simulatorAt(search: string): Simulator | null {
  const query = new URLSearchParams(search);
  return (
    SIMULATORS.find((simulator) => query.has(SIMULATOR_QUERIES[simulator])) ??
    (query.has(FORMER_COMBAT_SIMULATOR_QUERY) ? 'combatSimulator' : null)
  );
}
