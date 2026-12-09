/**
 * MENU, Simulators: which screens the Simulators dialog of the Main menu offers, and what one line under each says it
 * is for. SSIM, Opening the Shooting simulator, and TSIM, Opening the Tactics simulator: which address opens the game at
 * each. Nothing here reads a browser.
 */
import type { GlobalConfigurationReport } from '../engine/index.ts';
import { combatSimulatorV2ButtonShown } from './combat-simulator-v2.ts';

/** A screen that the Simulators dialog may offer. */
export type Simulator = 'combatSimulator' | 'combatSimulatorV2' | 'shootingSimulator' | 'tacticsSimulator';

/** One screen the Simulators dialog offers: its button, and the line under it that says what the screen is for. */
export interface OfferedSimulator {
  readonly simulator: Simulator;
  readonly name: string;
  readonly purpose: string;
}

const SIMULATORS: readonly OfferedSimulator[] = [
  {
    simulator: 'combatSimulator',
    name: 'Combat simulator',
    purpose: 'Two teams fight a Detached Combat, watched in the Combat replay.',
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
];

/**
 * CSIM, Opening the Combat simulator: it is shown while the Global configuration setting Combat simulator shown is on.
 */
export function combatSimulatorShown(configuration: GlobalConfigurationReport): boolean {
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

/**
 * MENU, Simulators: the screens the Simulators dialog offers, in its order: the Combat simulator, the Combat simulator
 * V2, the Shooting simulator, and the Tactics simulator, each while it is shown. The Main menu shows the Simulators button while this is not
 * empty.
 */
export function offeredSimulators(configuration: GlobalConfigurationReport): readonly OfferedSimulator[] {
  const shown: Readonly<Record<Simulator, boolean>> = {
    combatSimulator: combatSimulatorShown(configuration),
    combatSimulatorV2: combatSimulatorV2ButtonShown(configuration),
    shootingSimulator: shootingSimulatorShown(configuration),
    tacticsSimulator: tacticsSimulatorShown(configuration),
  };
  return SIMULATORS.filter((item) => shown[item.simulator]);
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
