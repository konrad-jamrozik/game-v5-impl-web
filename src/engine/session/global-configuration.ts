/**
 * Global configuration: the one persisted set of application-wide settings; see CONFIG, Global configuration. Only
 * values the player has set are stored, so an unset setting follows the Game build default.
 */
import { combatMapsOfText } from '../mechanics/tactical-combat/map.ts';

export type SettingValue = number | string | boolean;

interface SettingDescriptor {
  readonly setting: string;
  readonly name: string;
  readonly gameBuildDefault: SettingValue;
  /** The permitted values, described for an interface. */
  readonly permitted: string;
  isPermitted(value: unknown): value is SettingValue;
}

/**
 * The complete set of Global configuration settings of this Game build, in the order of the Global configuration table
 * in CONFIG; see MUSIC, Music settings, SOUNDS, Sound settings, CSCR, Autopilot settings, and VIS, Screen limit.
 */
export const SETTINGS: readonly SettingDescriptor[] = [
  {
    setting: 'autosaveLimit',
    name: 'Autosave limit',
    gameBuildDefault: 5,
    permitted: 'A whole number of at least 0',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
  },
  {
    setting: 'autopilotAutosaveLimit',
    name: 'Autopilot Autosave limit',
    gameBuildDefault: 5,
    permitted: 'A whole number of at least 0',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
  },
  {
    setting: 'musicOn',
    name: 'Music on',
    gameBuildDefault: true,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  {
    setting: 'musicVolume',
    name: 'Music volume',
    gameBuildDefault: 50,
    permitted: 'A whole number from 0 to 100',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 100,
  },
  {
    setting: 'soundsOn',
    name: 'Sounds on',
    gameBuildDefault: true,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  {
    setting: 'soundsVolume',
    name: 'Sounds volume',
    gameBuildDefault: 100,
    permitted: 'A whole number from 0 to 100',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 100,
  },
  // TUTOR, Tutorials settings: whether the GUI teaches the Player, how many of the Player's Advance turns a Tutorial
  // bubble stays once opened, how many Advance turns the Player has requested through the GUI, and which bubbles the
  // Player has opened, each with the Player Turn count when it was first opened, as a JSON object by TutorialBubble ID.
  {
    setting: 'tutorialsOn',
    name: 'Tutorials on',
    gameBuildDefault: true,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  {
    setting: 'tutorialBubbleLifetime',
    name: 'Tutorial bubble lifetime',
    gameBuildDefault: 3,
    permitted: 'A whole number from 1 to 100',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 100,
  },
  {
    setting: 'playerTurnCount',
    name: 'Player Turn count',
    gameBuildDefault: 0,
    permitted: 'A whole number of at least 0',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
  },
  {
    setting: 'tutorialProgress',
    name: 'Tutorial progress',
    gameBuildDefault: '{}',
    permitted: 'A JSON object of whole numbers of at least 0, by TutorialBubble ID',
    isPermitted: (value): value is SettingValue => isJsonProgress(value),
  },
  // CSCR, Autopilot settings: whether the Autopilot controls are shown, and the number of Turns of the Turns field.
  {
    setting: 'autopilotControlsShown',
    name: 'Autopilot controls shown',
    gameBuildDefault: true,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  {
    setting: 'autopilotTurns',
    name: 'Autopilot Turns',
    gameBuildDefault: 10,
    permitted: 'A whole number of at least 1',
    isPermitted: (value): value is SettingValue =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 1,
  },
  // CSCR, Autopilot settings: whether the Autopilot controls are expanded, and the chosen Autopilot AI, '' for none.
  {
    setting: 'autopilotControlsExpanded',
    name: 'Autopilot controls expanded',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  {
    setting: 'autopilotAi',
    name: 'Autopilot AI',
    gameBuildDefault: '',
    permitted: 'The ID of an Autopilot AI, or empty text for none',
    isPermitted: (value): value is SettingValue => typeof value === 'string',
  },
  // CSCR, Autopilot settings: whether the Missions of the Turns that Autopilot ends are settled quickly.
  {
    setting: 'autopilotSettlesQuickly',
    name: 'Autopilot settles quickly',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // GUI, Developer tools: whether the GUI keeps Dev mode enabled, and whether Reveal hidden content is on.
  {
    setting: 'devModeOn',
    name: 'Dev mode on',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  {
    setting: 'revealHiddenContentOn',
    name: 'Reveal hidden content on',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // MENU, Simulators: whether the Main menu offers the simulators, while the setting Dev mode on is on.
  {
    setting: 'simulatorsShown',
    name: 'Simulators shown',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // CSIM, View options: what the controls of the Combat simulator were last set to, as a JSON object, or empty
  // text for the Game build default. What each option may be is checked where the options are read.
  {
    setting: 'combatSimulatorViewOptions',
    name: 'Combat simulator view options',
    gameBuildDefault: '',
    permitted: 'A JSON object of the view options, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // TSIM, View options: what the controls of the Tactics simulator were last set to, apart from those of the Combat
  // simulator, as a JSON object, or empty text for the Game build default.
  {
    setting: 'tacticsSimulatorViewOptions',
    name: 'Tactics simulator view options',
    gameBuildDefault: '',
    permitted: 'A JSON object of the view options, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // MSCR: what the controls of the Mission screen were last set to, apart from those of the
  // simulators, as a JSON object, or empty text for the Game build default.
  {
    setting: 'missionScreenViewOptions',
    name: 'Mission screen view options',
    gameBuildDefault: '',
    permitted: 'A JSON object of the view options, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // SSIM, Values: the edits of the Shooting values and what each control of the Shooting simulator was last set to, as
  // a JSON object, or empty text for the Game build default. What each may be is checked where they are read.
  {
    setting: 'shootingSimulatorOptions',
    name: 'Shooting simulator options',
    gameBuildDefault: '',
    permitted:
      'A JSON object of the edits of the Shooting values and of the controls, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // OSIM, Values: both setups of the One-on-one simulator, the Duel distance, the Combat mode, and how many Duels are
  // fought, as a JSON object, or empty text for the Game build default. What each may be is checked where they are read.
  {
    setting: 'oneOnOneSimulatorOptions',
    name: 'One-on-one simulator options',
    gameBuildDefault: '',
    permitted: 'A JSON object of the setups and of the controls, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // ASIM, Launch and What-if: what the controls of the Autopilot simulator were last set to, as a JSON object, or empty
  // text for the Game build default. What each may be is checked where they are read.
  {
    setting: 'autopilotSimulatorSetup',
    name: 'Autopilot simulator setup',
    gameBuildDefault: '',
    permitted: 'A JSON object of the controls, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // VALUES: what the controls of the Values screen were last set to, as a JSON object, or empty text for the Game build
  // default. What each may be is checked where they are read.
  {
    setting: 'valuesScreenOptions',
    name: 'Values screen options',
    gameBuildDefault: '',
    permitted: 'A JSON object of the controls, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // CRVIEW, Values: what was last chosen on the Combat rating viewer, as a JSON object, or empty text for the Game build
  // default. What each may be is checked where it is read.
  {
    setting: 'combatRatingViewerOptions',
    name: 'Combat rating viewer options',
    gameBuildDefault: '',
    permitted: 'A JSON object of what is chosen, or empty text for the Game build default',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // MENU, The Variant that is tried: the one with which every simulator plays, and those that were changed and not kept,
  // as a JSON object, or empty text for the game as it is. What a Variant may be is checked where it is read.
  {
    setting: 'triedVariant',
    name: 'Variant that is tried',
    gameBuildDefault: '',
    permitted:
      'A JSON object of the Variants that are not kept and of the one chosen, or empty text for none',
    isPermitted: (value): value is SettingValue => value === '' || isJsonObject(value),
  },
  // MAPED, Custom Combat maps: the Combat maps the Game designer made in the Map editor, as a JSON list.
  {
    setting: 'customCombatMaps',
    name: 'Custom Combat maps',
    gameBuildDefault: '[]',
    permitted:
      'A JSON list of Combat maps, each with the properties of a CombatMap, and each with a name no other has',
    isPermitted: (value): value is SettingValue => combatMapsOfText(value) !== null,
  },
  // VIS, Screen limit: whether every screen is drawn at the size of the Reference window, centred in the window.
  {
    setting: 'screenLimit',
    name: 'Screen limit',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // CSCR, Hiding the Side panel: whether the Side panel is hidden.
  {
    setting: 'sidePanelHidden',
    name: 'Side panel hidden',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // CSCR, Globe devastation controls: whether the Globe stage shows them, while Dev mode is enabled.
  {
    setting: 'globeDevastationControlsShown',
    name: 'Globe devastation controls shown',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // VIS, Charts: the charts whose "Last 100 Turns" checkbox is checked, as a JSON array of chart names.
  {
    setting: 'lastTurnsCharts',
    name: 'Last 100 Turns charts',
    gameBuildDefault: '[]',
    permitted: 'A JSON array of chart names',
    isPermitted: (value): value is SettingValue => isJsonArrayOfText(value),
  },
  // VIS, Artwork tuning: the tuned values of each BackgroundArtwork, as a JSON object by BackgroundArtwork ID.
  {
    setting: 'artworkTuning',
    name: 'Artwork tuning',
    gameBuildDefault: '{}',
    permitted:
      'A JSON object of tuned values, each an opacity percentage and an image path, by BackgroundArtwork ID',
    isPermitted: (value): value is SettingValue => isJsonTuning(value),
  },
  // CRPLAY, Options: whether the Options of the Quick combat replay are shown.
  {
    setting: 'combatReplayOptionsShown',
    name: 'Quick combat replay Options shown',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // CRPLAY, Options, Attacker mark: whether each attack begins with the ring around its attacker.
  {
    setting: 'combatReplayAttackerMark',
    name: 'Quick combat replay Attacker mark',
    gameBuildDefault: true,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // AVIEW, Row filters: whether the Agents View and its Equip table hide every Agent too exhausted to start work.
  {
    setting: 'agentsHideExhausted',
    name: 'Agents View Hide exhausted',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // AVIEW, Row filters: whether the Agents View and its Equip table hide every Agent whose Assignment is Recovery.
  {
    setting: 'agentsHideRecovering',
    name: 'Agents View Hide recovering',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // AVIEW, Agent grid: whether the Agents View shows the Agent table or the Agent grid.
  {
    setting: 'agentsViewLayout',
    name: 'Agents View layout',
    gameBuildDefault: 'Table',
    permitted: 'Table or Grid',
    isPermitted: (value): value is SettingValue => value === 'Table' || value === 'Grid',
  },
  // MVIEW, Deploy table: whether it hides every Agent too exhausted to start work.
  {
    setting: 'deployHideExhausted',
    name: 'Deploy table Hide exhausted',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
  // MVIEW, Deploy table: whether it hides every Agent whose Assignment is Recovery.
  {
    setting: 'deployHideRecovering',
    name: 'Deploy table Hide recovering',
    gameBuildDefault: false,
    permitted: 'true or false',
    isPermitted: (value): value is SettingValue => typeof value === 'boolean',
  },
];

/**
 * CONFIG, Global configuration: the names under which settings of this Game build were stored by an earlier one, each
 * with its name today, so that what somebody has set outlasts the renaming of its setting.
 */
const FORMER_NAMES: Readonly<Record<string, string>> = {
  autopilotQuickCombats: 'autopilotSettlesQuickly',
  combatSimulatorV2Shown: 'simulatorsShown',
  combatSimulatorV2ViewOptions: 'combatSimulatorViewOptions',
};

function parsedJson(value: unknown): unknown {
  if (typeof value !== 'string') {
    return undefined;
  }
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isJsonArrayOfText(value: unknown): boolean {
  const parsed = parsedJson(value);
  return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string');
}

function isJsonProgress(value: unknown): boolean {
  const parsed = parsedJson(value);
  return (
    typeof parsed === 'object' &&
    parsed !== null &&
    !Array.isArray(parsed) &&
    Object.values(parsed as Record<string, unknown>).every(
      (count) => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
    )
  );
}

function isJsonObject(value: unknown): boolean {
  const parsed = parsedJson(value);
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
}

function isJsonTuning(value: unknown): boolean {
  const parsed = parsedJson(value);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return false;
  }
  return Object.values(parsed as Record<string, unknown>).every((tuning) => {
    if (typeof tuning !== 'object' || tuning === null) {
      return false;
    }
    const { opacityPct, image } = tuning as Record<string, unknown>;
    return (
      typeof opacityPct === 'number' &&
      Number.isSafeInteger(opacityPct) &&
      opacityPct >= 0 &&
      opacityPct <= 100 &&
      typeof image === 'string'
    );
  });
}

export interface SettingReport {
  readonly setting: string;
  readonly name: string;
  readonly effectiveValue: SettingValue;
  readonly gameBuildDefault: SettingValue;
  /** Whether a stored value overrides the Game build default. */
  readonly stored: boolean;
  readonly permitted: string;
}

export interface GlobalConfigurationReport {
  readonly settings: readonly SettingReport[];
  /** Stored values that are invalid in this Game build; the Game build default applies to each. */
  readonly problems: readonly string[];
}

export class GlobalConfiguration {
  private stored = new Map<string, unknown>();
  private readonly loadProblems: string[] = [];

  /** Reads the stored text. Starting the game never fails because of an invalid stored value. */
  load(text: string | null): void {
    this.stored = new Map();
    this.loadProblems.length = 0;
    if (text === null) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const entries = Object.entries(parsed as Record<string, unknown>);
        // A value under the name of today comes last, so that it wins over one under a former name.
        for (const [key, value] of entries) {
          const name = Object.hasOwn(FORMER_NAMES, key) ? FORMER_NAMES[key] : undefined;
          if (name !== undefined) {
            this.stored.set(name, value);
          }
        }
        for (const [key, value] of entries) {
          if (!Object.hasOwn(FORMER_NAMES, key)) {
            this.stored.set(key, value);
          }
        }
        return;
      }
    } catch {
      // reported below
    }
    this.loadProblems.push('The stored Global configuration could not be read; Game build defaults apply.');
  }

  encode(): string {
    return JSON.stringify(Object.fromEntries(this.stored));
  }

  descriptor(setting: string): SettingDescriptor | null {
    return SETTINGS.find((item) => item.setting === setting) ?? null;
  }

  effective(setting: string): SettingValue {
    const descriptor = this.descriptor(setting);
    if (!descriptor) {
      throw new Error(`Unknown setting ${setting}`);
    }
    const value = this.stored.get(setting);
    return descriptor.isPermitted(value) ? value : descriptor.gameBuildDefault;
  }

  report(): GlobalConfigurationReport {
    const problems = [...this.loadProblems];
    const settings = SETTINGS.map((descriptor) => {
      const has = this.stored.has(descriptor.setting);
      const value = this.stored.get(descriptor.setting);
      const valid = has && descriptor.isPermitted(value);
      if (has && !valid) {
        problems.push(
          `The stored value of ${descriptor.name} is not permitted in this Game build; the Game build default applies.`,
        );
      }
      return {
        setting: descriptor.setting,
        name: descriptor.name,
        effectiveValue: valid ? value : descriptor.gameBuildDefault,
        gameBuildDefault: descriptor.gameBuildDefault,
        stored: valid,
        permitted: descriptor.permitted,
      };
    });
    return { settings, problems };
  }

  set(setting: string, value: SettingValue): void {
    this.stored.set(setting, value);
  }

  reset(setting: string): void {
    this.stored.delete(setting);
  }
}
