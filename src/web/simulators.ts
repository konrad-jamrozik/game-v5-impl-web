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
    simulator: 'combatRatingViewer',
    name: 'Combat rating viewer',
    purpose:
      'Who won how often in the fights by which the Combat rating is judged, and each of these fights watched.',
  },
  {
    simulator: 'combatSimulator',
    name: 'Combat simulator',
    purpose:
      'Two teams fight a Tactical combat on a Combat map in three dimensions, or a Quick combat without one.',
  },
  {
    simulator: 'demolitionSimulator',
    name: 'Demolition simulator',
    purpose: 'One Combatant breaks a Combat map with the Explosives of the game, with no fight around them.',
  },
  {
    simulator: 'oneOnOneSimulator',
    name: 'One-on-one simulator',
    purpose: 'Two Combatants side by side, Stat by Stat, and who wins how often when they fight Duels.',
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
  {
    simulator: 'valuesScreen',
    name: 'Values',
    purpose: 'Every value of the game, what follows from it, and other values tried.',
  },
];

const settingOn = (configuration: GlobalConfigurationReport, setting: string): boolean =>
  configuration.settings.find((item) => item.setting === setting)?.effectiveValue === true;

/**
 * MENU, Simulators: the screens the Simulators dialog offers, which one pair of settings shows, Simulators shown and Dev
 * mode on. The Main menu shows the Simulators button while there is any.
 */
export const offeredSimulators = (configuration: GlobalConfigurationReport): readonly OfferedSimulator[] =>
  settingOn(configuration, 'simulatorsShown') && settingOn(configuration, 'devModeOn') ? SIMULATORS : [];
