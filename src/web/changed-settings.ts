/**
 * GUI, Changed settings: the Settings panel lists every Global configuration setting whose stored value overrides its
 * Game build default, as `session.globalConfiguration.get()` reports them, in the order of the Global configuration
 * table in CONFIG, each in plain words with its value and its Game build default.
 */
import { combatMapsOfText, type SettingReport } from '../engine/index.ts';
import { checkedCharts } from './chart-range.ts';
import { groupDigits } from './format.ts';
import { triedOf } from './variants/tried-variant.ts';

type Words = (value: unknown) => string;

const onOff: Words = (value) => (value === true ? 'on' : 'off');
const percent: Words = (value) => `${String(value)}%`;
/** The charts on Last 100 Turns, by name, or "none". */
const chartList: Words = (value) => {
  const charts = checkedCharts(value);
  return charts.length === 0 ? 'none' : charts.join(', ');
};

/** How many Custom Combat maps the setting holds, e.g. "none" or "2 Combat maps". */
const customMapCount: Words = (value) => {
  const count = combatMapsOfText(value)?.length ?? 0;
  return count === 0 ? 'none' : count === 1 ? '1 Combat map' : `${count} Combat maps`;
};

/** How each setting reads in its line: its name and the words for one of its values. */
const WORDING: Readonly<Record<string, { readonly name: string; readonly words: Words }>> = {
  musicOn: { name: 'Music', words: onOff },
  musicVolume: { name: 'Music volume', words: percent },
  soundsOn: { name: 'Sounds', words: onOff },
  soundsVolume: { name: 'Sounds volume', words: percent },
  tutorialsOn: { name: 'Tutorials', words: onOff },
  tutorialBubbleLifetime: {
    name: 'Tutorial bubble lifetime',
    words: (value) => (value === 1 ? '1 Turn' : `${groupDigits(Number(value))} Turns`),
  },
  autopilotControlsShown: {
    name: 'Autopilot controls',
    words: (value) => (value === true ? 'shown' : 'hidden'),
  },
  autopilotControlsExpanded: {
    name: 'Autopilot controls',
    words: (value) => (value === true ? 'expanded' : 'collapsed'),
  },
  autopilotAi: { name: 'Autopilot AI', words: (value) => (value === '' ? 'first available' : String(value)) },
  autopilotSettlesQuickly: { name: 'Autopilot settles quickly', words: onOff },
  devModeOn: { name: 'Dev mode', words: onOff },
  revealHiddenContentOn: { name: 'Reveal hidden content', words: onOff },
  simulatorsShown: {
    name: 'Simulators',
    words: (value) => (value === true ? 'shown' : 'hidden'),
  },
  combatSimulatorViewOptions: {
    name: 'Combat simulator view options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  tacticsSimulatorViewOptions: {
    name: 'Tactics simulator view options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  missionScreenViewOptions: {
    name: 'Mission screen view options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  shootingSimulatorOptions: {
    name: 'Shooting simulator options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  oneOnOneSimulatorOptions: {
    name: 'One-on-one simulator options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  autopilotSimulatorSetup: {
    name: 'Autopilot simulator setup',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  valuesScreenOptions: {
    name: 'Values screen options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  combatRatingViewerOptions: {
    name: 'Combat rating viewer options',
    words: (value) => (value === '' ? 'as the screen opens' : 'as last left'),
  },
  triedVariant: {
    name: 'Variant that is tried',
    words: (value) => triedOf(value).chosen?.name ?? 'the game as it is',
  },
  customCombatMaps: { name: 'Custom Combat maps', words: (value) => customMapCount(value) },
  screenLimit: { name: 'Screen limit', words: onOff },
  sidePanelHidden: { name: 'Side panel', words: (value) => (value === true ? 'hidden' : 'shown') },
  globeDevastationControlsShown: {
    name: 'Globe devastation controls',
    words: (value) => (value === true ? 'shown' : 'hidden'),
  },
  lastTurnsCharts: { name: 'Charts on Last 100 Turns', words: (value) => chartList(value) },
  artworkTuning: { name: 'Artwork tuning', words: (value) => (value === '{}' ? 'none' : 'tuned') },
  combatReplayOptionsShown: {
    name: 'Quick combat replay Options',
    words: (value) => (value === true ? 'shown' : 'hidden'),
  },
  combatReplayAttackerMark: { name: 'Quick combat replay Attacker mark', words: onOff },
  agentsHideExhausted: { name: 'Agents View Hide exhausted', words: onOff },
  agentsHideRecovering: { name: 'Agents View Hide recovering', words: onOff },
  agentsViewLayout: { name: 'Agents View layout', words: (value) => String(value) },
  deployHideExhausted: { name: 'Deploy table Hide exhausted', words: onOff },
  deployHideRecovering: { name: 'Deploy table Hide recovering', words: onOff },
};

/** The line of one changed setting, e.g. "Autopilot Turns: 100 (default 10)" or "Music volume: 30% (default 50%)". */
export function changedSettingLine(setting: SettingReport): string {
  const wording = WORDING[setting.setting] ?? {
    name: setting.name,
    words: (value: unknown) => (typeof value === 'number' ? groupDigits(value) : String(value)),
  };
  return `${wording.name}: ${wording.words(setting.effectiveValue)} (default ${wording.words(setting.gameBuildDefault)})`;
}

/**
 * TUTOR, Tutorials settings: Tutorial progress and the Player Turn count are left out of the list, since the Player does
 * not set them; the "Reset tutorials" button is the Player's way to start over.
 */
const RECORDED = new Set(['playerTurnCount', 'tutorialProgress']);

/** The changed settings, in the order the report lists them, which is the order of the Global configuration table. */
export function changedSettings(settings: readonly SettingReport[]): readonly SettingReport[] {
  return settings.filter((setting) => setting.stored && !RECORDED.has(setting.setting));
}
