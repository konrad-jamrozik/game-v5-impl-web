/**
 * MENU, Simulators: which screens the Simulators dialog of the Main menu offers, and what one line under each says it
 * is for. Nothing here reads a browser.
 */
import type { GlobalConfigurationReport } from '../engine/index.ts';
import type { Simulator } from '../simulators/addresses.ts';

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
    simulator: 'combatSimulator',
    name: 'Combat simulator',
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

const settingOn = (configuration: GlobalConfigurationReport, setting: string): boolean =>
  configuration.settings.find((item) => item.setting === setting)?.effectiveValue === true;

/**
 * CSIM, Opening the Combat simulator; SSIM, Opening the Shooting simulator; TSIM, Opening the Tactics simulator; TSUITE,
 * Opening the Test suite screen; ASIM, Opening the Autopilot simulator: one pair of settings shows them all, Simulators
 * shown and Dev mode on.
 */
export const simulatorsShown = (configuration: GlobalConfigurationReport): boolean =>
  settingOn(configuration, 'simulatorsShown') && settingOn(configuration, 'devModeOn');

/**
 * MENU, Simulators: the screens the Simulators dialog offers, in the order of `SIMULATORS`, each while it is shown. The
 * Main menu shows the Simulators button while this is not empty. QSIM, Opening the Quick combat simulator: that one has
 * a setting of its own.
 */
export function offeredSimulators(configuration: GlobalConfigurationReport): readonly OfferedSimulator[] {
  const shown = simulatorsShown(configuration);
  const quickShown = settingOn(configuration, 'combatSimulatorShown');
  return SIMULATORS.filter(({ simulator }) => (simulator === 'quickCombatSimulator' ? quickShown : shown));
}
