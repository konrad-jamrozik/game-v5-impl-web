/**
 * TSIM, Layout, view options: what the controls of the Tactics simulator were last set to, which the Global
 * configuration setting Tactics simulator view options holds as the text of a JSON object, and empty text for the Game
 * build default. They hold what the view options of the Combat simulator V2 hold, the Drill in place of the Combat map
 * and of the teams, and also what only the Tactics simulator has. Nothing here reads a browser.
 */
import {
  OPENING_VIEW_OPTIONS,
  viewOptionsOf,
  viewOptionsText,
  type ViewOptions,
} from '../combat-v2/view-options.ts';
import type { TacticalParametersKind } from '../../engine/index.ts';
import { DRILLS, OPENING_DRILL, drillOf } from './drills.ts';
import { DECISIONS_CHOICES, type DecisionsOf } from './lines.ts';
import { NO_VALUE_EDITS, VALUES_CHOICES, type ValueEdits } from './values.ts';

/** The Global configuration setting that holds the view options. */
export const TACTICS_VIEW_OPTIONS_SETTING = 'tacticsSimulatorViewOptions';

/** TSIM, Tactics panel: the tabs of the setup, and those of the fight and the end. */
export type SetupTab = 'drill' | 'values' | 'archetypes';
export type TacticsTab = 'fight' | 'tactician' | 'decisions' | 'values' | 'archetypes';

export const SETUP_TABS: readonly { readonly tab: SetupTab; readonly label: string }[] = [
  { tab: 'drill', label: 'Drill' },
  { tab: 'values', label: 'Values' },
  { tab: 'archetypes', label: 'Combatant archetypes' },
];

export const TACTICS_TABS: readonly { readonly tab: TacticsTab; readonly label: string }[] = [
  { tab: 'fight', label: 'Fight' },
  { tab: 'tactician', label: 'Tactician' },
  { tab: 'decisions', label: 'Decisions' },
  { tab: 'values', label: 'Values' },
  { tab: 'archetypes', label: 'Combatant archetypes' },
];

/** TSIM: what only the Tactics simulator keeps of its view options. */
export interface TacticsOptions {
  readonly drill: string;
  readonly setupTab: SetupTab;
  readonly tab: TacticsTab;
  readonly fireTeamsOn: boolean;
  readonly tacticianMarksOn: boolean;
  readonly decisionsOf: DecisionsOf;
  /** TSIM, Values: the select of the GDR whose properties show, and the values that differ from the Game build's. */
  readonly valuesOf: TacticalParametersKind;
  readonly values: ValueEdits;
}

export const OPENING_TACTICS_OPTIONS: TacticsOptions = {
  drill: OPENING_DRILL,
  setupTab: 'drill',
  tab: 'fight',
  fireTeamsOn: true,
  tacticianMarksOn: true,
  decisionsOf: 'selected',
  valuesOf: 'ai',
  values: NO_VALUE_EDITS,
};

/**
 * TSIM, Layout: the Game build defaults of the view options of the Combat simulator V2 that the Tactics simulator opens
 * with otherwise: the mono colours look, the Names checkbox on, and the Go to marks select at Tiles and Paths. The
 * Plain view checkbox opens at what the Drill says.
 */
const TACTICS_OPENING_VIEW: Partial<ViewOptions> = { look: 'mono', namesOn: true, goToMarks: 'paths' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function heldOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string' || value === '') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function tacticsOf(value: unknown): TacticsOptions {
  const held = isRecord(value) ? value : {};
  const opening = OPENING_TACTICS_OPTIONS;
  const onOff = (key: string, otherwise: boolean): boolean =>
    typeof held[key] === 'boolean' ? held[key] : otherwise;
  // Values stored while the tab held those of the Tactical AI alone were stored as `aiValues`.
  const values = isRecord(held['values']) ? held['values'] : { ai: held['aiValues'] };
  const editsOf = (kind: TacticalParametersKind): Readonly<Record<string, number>> => {
    const edits = values[kind];
    return Object.fromEntries(
      Object.entries(isRecord(edits) ? edits : {}).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    );
  };
  return {
    drill: DRILLS.find((drill) => drill.id === held['drill'])?.id ?? opening.drill,
    setupTab: SETUP_TABS.find((item) => item.tab === held['setupTab'])?.tab ?? opening.setupTab,
    tab: TACTICS_TABS.find((item) => item.tab === held['tab'])?.tab ?? opening.tab,
    fireTeamsOn: onOff('fireTeamsOn', opening.fireTeamsOn),
    tacticianMarksOn: onOff('tacticianMarksOn', opening.tacticianMarksOn),
    decisionsOf:
      DECISIONS_CHOICES.find((item) => item.choice === held['decisionsOf'])?.choice ?? opening.decisionsOf,
    valuesOf: VALUES_CHOICES.find((item) => item.kind === held['valuesOf'])?.kind ?? opening.valuesOf,
    values: { ai: editsOf('ai'), detection: editsOf('detection'), strain: editsOf('strain') },
  };
}

/**
 * The view options that the value of the setting holds: those of the Combat simulator V2, with the defaults of the
 * Tactics simulator for what it does not hold, and those of the Tactics simulator alone.
 */
export function tacticsViewOptionsOf(value: unknown): {
  readonly view: ViewOptions;
  readonly tactics: TacticsOptions;
} {
  const held = heldOf(value);
  const tactics = tacticsOf(held['tactics']);
  const opened = {
    ...OPENING_VIEW_OPTIONS,
    ...TACTICS_OPENING_VIEW,
    plainViewOn: drillOf(tactics.drill).plainView === true,
  };
  const withDefaults = Object.fromEntries(
    Object.entries(opened).map(([key, otherwise]) => [key, held[key] ?? otherwise]),
  );
  return {
    view: viewOptionsOf(viewOptionsText(withDefaults as unknown as ViewOptions)),
    tactics,
  };
}

/** The value of the setting that holds some view options. */
export function tacticsViewOptionsText(view: ViewOptions, tactics: TacticsOptions): string {
  return JSON.stringify({ ...view, tactics });
}
