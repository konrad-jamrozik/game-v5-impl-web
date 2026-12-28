/**
 * MENU, Simulators: which screens the Simulators dialog of the Main menu offers, and what one line under each says it
 * is for. SSIM, Opening the Shooting simulator, TSIM, Opening the Tactics simulator, and TSUITE, Opening the Test suite
 * screen: which address opens the game at each. Nothing here reads a browser.
 */
import type { GlobalConfigurationReport } from '../engine/index.ts';
import { combatSimulatorV2ButtonShown } from './combat-simulator-v2.ts';

/** A screen that the Simulators dialog may offer. */
export type Simulator =
  | 'autopilotSimulator'
  | 'quickCombatSimulator'
  | 'combatSimulatorV2'
  | 'shootingSimulator'
  | 'tacticsSimulator'
  | 'testSuite';

/** One screen the Simulators dialog offers: its button, and the line under it that says what the screen is for. */
export interface OfferedSimulator {
  readonly simulator: Simulator;
  readonly name: string;
  readonly purpose: string;
}

const SIMULATORS: readonly OfferedSimulator[] = [
  {
    simulator: 'autopilotSimulator',
    name: 'Autopilot simulator',
    purpose:
      'Autopilot plays whole Campaigns, up to 50 at once, and each Combat in them is watched and tried again.',
  },
  {
    simulator: 'quickCombatSimulator',
    name: 'Quick combat simulator',
    purpose: 'Two teams fight a Quick combat, watched in its replay, or a hundred at once to see the odds.',
  },
  {
    simulator: 'combatSimulatorV2',
    name: 'Combat simulator V2',
    purpose: 'A Combat map in three dimensions, on which a Tactical combat is built and tried.',
  },
  {
    simulator: 'shootingSimulator',
    name: 'Shooting simulator',
    purpose: 'The shots of one shooter at one target, measured and tuned.',
  },
  {
    simulator: 'tacticsSimulator',
    name: 'Tactics simulator',
    purpose: 'How each side decides to bound, flank, and fall back, in one small situation at a time.',
  },
  {
    simulator: 'testSuite',
    name: 'Tactical AI test suite',
    purpose: 'Every fight by which the Tactical AI is judged, watched just as the Test run plays it.',
  },
];

/**
 * CSIM, Opening the Quick combat simulator: it is shown while the Global configuration setting Quick combat simulator
 * shown is on.
 */
export function quickCombatSimulatorShown(configuration: GlobalConfigurationReport): boolean {
  return (
    configuration.settings.find((item) => item.setting === 'combatSimulatorShown')?.effectiveValue === true
  );
}

/**
 * SSIM, Opening the Shooting simulator: the same gate hides it and the Combat simulator V2: the settings Combat
 * simulator V2 shown and Dev mode on.
 */
export const shootingSimulatorShown = combatSimulatorV2ButtonShown;

/** TSIM, Opening the Tactics simulator: the same gate hides it and the Combat simulator V2. */
export const tacticsSimulatorShown = combatSimulatorV2ButtonShown;

/** TSUITE, Opening the Test suite screen: the same gate hides it and the Combat simulator V2. */
export const testSuiteShown = combatSimulatorV2ButtonShown;

/** ASIM, Opening the Autopilot simulator: the same gate hides it and the Combat simulator V2. */
export const autopilotSimulatorShown = combatSimulatorV2ButtonShown;

/**
 * MENU, Simulators: the screens the Simulators dialog offers, in the order of `SIMULATORS`, each while it is shown. The
 * Main menu shows the Simulators button while this is not empty.
 */
export function offeredSimulators(configuration: GlobalConfigurationReport): readonly OfferedSimulator[] {
  const shown: Readonly<Record<Simulator, boolean>> = {
    autopilotSimulator: autopilotSimulatorShown(configuration),
    quickCombatSimulator: quickCombatSimulatorShown(configuration),
    combatSimulatorV2: combatSimulatorV2ButtonShown(configuration),
    shootingSimulator: shootingSimulatorShown(configuration),
    tacticsSimulator: tacticsSimulatorShown(configuration),
    testSuite: testSuiteShown(configuration),
  };
  return SIMULATORS.filter((item) => shown[item.simulator]);
}

/** CSIM, Opening the Quick combat simulator: the key of an address's query that opens the game at the screen. */
export const QUICK_COMBAT_SIMULATOR_QUERY = 'quick-combat-simulator';

/** Whether `search`, the query of an address with its question mark, opens the game at the Quick combat simulator. */
export function opensAtQuickCombatSimulator(search: string): boolean {
  return new URLSearchParams(search).has(QUICK_COMBAT_SIMULATOR_QUERY);
}

/** SSIM, Opening the Shooting simulator: the key of an address's query that opens the game at the screen. */
export const SHOOTING_SIMULATOR_QUERY = 'shooting-simulator';

/** Whether `search`, the query of an address with its question mark, opens the game at the Shooting simulator. */
export function opensAtShootingSimulator(search: string): boolean {
  return new URLSearchParams(search).has(SHOOTING_SIMULATOR_QUERY);
}

/** TSIM, Opening the Tactics simulator: the key of an address's query that opens the game at the screen. */
export const TACTICS_SIMULATOR_QUERY = 'tactics-simulator';

/** Whether `search`, the query of an address with its question mark, opens the game at the Tactics simulator. */
export function opensAtTacticsSimulator(search: string): boolean {
  return new URLSearchParams(search).has(TACTICS_SIMULATOR_QUERY);
}

/**
 * TSUITE, Opening the Test suite screen: the key of an address's query that opens the game at the screen, beside which
 * the query may name a fight; see `tactics/test-address.ts`.
 */
export const TEST_SUITE_QUERY = 'tactical-ai-tests';

/** Whether `search`, the query of an address with its question mark, opens the game at the Test suite screen. */
export function opensAtTestSuite(search: string): boolean {
  return new URLSearchParams(search).has(TEST_SUITE_QUERY);
}
