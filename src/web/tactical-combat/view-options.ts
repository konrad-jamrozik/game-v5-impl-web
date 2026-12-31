/**
 * CSIM, View options: what the controls of the Combat simulator that say how a fight is looked at were last set
 * to, which the Global configuration setting Combat simulator view options holds, so that the screen opens as it
 * was last left. The setting holds them as the text of a JSON object, and empty text for the Game build default.
 */
import { COMBAT_MODES, type CombatMode } from '../../engine/index.ts';
import { teamsOf, type TeamsSetup } from '../../simulators/team-rows.ts';
import {
  OPENING_PANEL_CHOICE,
  OPENING_SEED,
  OPENING_SPEED,
  OPENING_SIGHT_CHOICE,
  PANEL_CHOICES,
  SPEEDS,
  SIGHT_CHOICES,
  type PanelChoice,
  type SightChoice,
} from './combat-model.ts';
import { KNOWLEDGE_CHOICES, OPENING_KNOWLEDGE_CHOICE, type KnowledgeChoice } from './known-view.ts';
import { MAP_LOOKS, type MapLook } from './map-model.ts';
import {
  BREAK_NOTHING,
  OPENING_SHOW,
  SHOW_CHOICES,
  type BreakChoice,
  type ShowChoice,
} from './piece-catalogue.ts';
import type { SwitchId } from './view-switches.ts';

/** CSIM, Both kinds of Combat. */
export type CombatKind = 'tactical' | 'quick';
export const COMBAT_KINDS: readonly CombatKind[] = ['tactical', 'quick'];
export const COMBAT_KIND_NAMES: Readonly<Record<CombatKind, string>> = {
  tactical: 'Tactical combat',
  quick: 'Quick combat',
};

/** The Global configuration setting that holds the view options. */
export const VIEW_OPTIONS_SETTING = 'combatSimulatorViewOptions';

/** MSCR: the one that holds those of the Mission screen, apart from those of the simulator. */
export const MISSION_VIEW_OPTIONS_SETTING = 'missionScreenViewOptions';

/** Layout, View switches: what each of them is at. */
export type SwitchValues = Pick<ViewOptions, SwitchId>;

export interface ViewOptions {
  /** Both kinds of Combat: the one that the screen is on. */
  readonly combatKind: CombatKind;
  /** Layout, Combat map: the id of the Combat map shown; empty text for the first. */
  readonly mapId: string;
  /** Setup: the two teams, from the first change to a row on; null for the teams the setup opens with. */
  readonly teams: TeamsSetup | null;
  /** Setup: what the Seed field holds. */
  readonly seed: string;
  /**
   * QSIM, Seed: the Tactical setup seed that the Seed field of the Quick combats holds in place of the seed, since no rows
   * can hold its teams; empty text for none.
   */
  readonly quickSetupSeed: string;
  /** Setup: whether the Tactical combat is started in Plain view. */
  readonly plainViewOn: boolean;
  /** Setup: the Combat mode in which the Tactical combat is started. */
  readonly combatMode: CombatMode;
  /** Log lines: whether the Tactical log part takes the whole height of the Combat panel. */
  readonly logExpanded: boolean;
  /** Layout, Walls: whether walls are cut down. */
  readonly cutWalls: boolean;
  /** Layout, Look: the look of the Map view. */
  readonly look: MapLook;
  /** Layout, Roofs: whether roofs are shown. */
  readonly roofsShown: boolean;
  /** Layout, Crowns: whether Crowns are shown. */
  readonly crownsShown: boolean;
  /** Layout, Voxels: whether the Voxels of the Pieces and of the Combatants are outlined. */
  readonly voxelsShown: boolean;
  /** Layout, Grid: whether the grid of Tiles is shown. */
  readonly gridShown: boolean;
  /** Layout: whether the legend is expanded. */
  readonly legendExpanded: boolean;
  /** Layout, Panel: whether the Combat panel is wide, narrow, or hidden. */
  readonly panel: PanelChoice;
  /** Fight, Run controls: the Speed. */
  readonly speed: number;
  /** Sight: the Line of sight select, the Sight lines checkbox, the Aim lines checkbox, and the Firing cone checkbox. */
  readonly sightOf: SightChoice;
  readonly sightLinesOn: boolean;
  readonly aimLinesOn: boolean;
  readonly spreadConeOn: boolean;
  /**
   * PoV view: the PoV checkbox, whether the PoV view is enlarged, and whether it shows the Aim circles and the Voxels in
   * the Line of fire.
   */
  readonly povOn: boolean;
  readonly povEnlarged: boolean;
  readonly aimCirclesOn: boolean;
  readonly voxelsOfFireOn: boolean;
  /** Sight: the Show select, i.e. what the Map view shows, and the Contacts checkbox. */
  readonly knowledge: KnowledgeChoice;
  readonly contactsOn: boolean;
  /**
   * Symbols: the Task symbols, the Exposure symbols, the Health bars, the Strain bars, the Names, the Go to marks, the
   * Jobs, the Fire teams, the Tactician marks, and the Combatant outlines checkboxes.
   */
  readonly taskSymbolsOn: boolean;
  readonly exposureSymbolsOn: boolean;
  readonly healthBarsOn: boolean;
  readonly strainBarsOn: boolean;
  readonly namesOn: boolean;
  readonly goToMarksOn: boolean;
  readonly jobsOn: boolean;
  readonly fireTeamsOn: boolean;
  readonly tacticianMarksOn: boolean;
  readonly outlinesOn: boolean;
  /**
   * Layout, View switches: what each was at before "Show all" or "Hide all" changed them all, to which the same button
   * brings them back; null while there is nothing to bring back.
   */
  readonly switchesKept: SwitchValues | null;
  /** Orders by pointer: whether a click on the Map view gives a Tactical order. */
  readonly ordersByPointerOn: boolean;
  /** Fight, Combatants: whether the rows of each side are folded away. */
  readonly agentsFolded: boolean;
  readonly enemiesFolded: boolean;
  /** Fight: whether the Sides part, the Selected Combatant part, and the Strain part are folded away. */
  readonly sidesFolded: boolean;
  readonly selectedFolded: boolean;
  readonly strainFolded: boolean;
  /**
   * PCAT, Opening the Piece catalogue: what the Show select, the Voxel outlines checkbox, and the Break select of the
   * Piece catalogue were last set to, and the identifier of the kind last selected; empty text for the first kind.
   * Whether the Piece catalogue is open is not kept: the screen opens with it closed.
   */
  readonly catalogueShow: ShowChoice;
  readonly catalogueOutlines: boolean;
  readonly catalogueBreak: BreakChoice;
  readonly catalogueKind: string;
}

/** The Game build default: what each control is said to open at. */
export const OPENING_VIEW_OPTIONS: ViewOptions = {
  combatKind: 'tactical',
  mapId: '',
  teams: null,
  seed: OPENING_SEED,
  quickSetupSeed: '',
  plainViewOn: false,
  combatMode: 'simultaneous',
  logExpanded: false,
  cutWalls: true,
  look: 'textured',
  roofsShown: true,
  crownsShown: true,
  voxelsShown: false,
  gridShown: true,
  legendExpanded: true,
  panel: OPENING_PANEL_CHOICE,
  speed: OPENING_SPEED,
  sightOf: OPENING_SIGHT_CHOICE,
  sightLinesOn: true,
  aimLinesOn: true,
  spreadConeOn: false,
  povOn: false,
  povEnlarged: false,
  aimCirclesOn: false,
  voxelsOfFireOn: false,
  knowledge: OPENING_KNOWLEDGE_CHOICE,
  contactsOn: true,
  taskSymbolsOn: true,
  exposureSymbolsOn: true,
  healthBarsOn: true,
  strainBarsOn: true,
  namesOn: false,
  goToMarksOn: true,
  jobsOn: true,
  fireTeamsOn: true,
  tacticianMarksOn: true,
  outlinesOn: true,
  switchesKept: null,
  ordersByPointerOn: false,
  agentsFolded: false,
  enemiesFolded: false,
  sidesFolded: false,
  selectedFolded: false,
  strainFolded: false,
  catalogueShow: OPENING_SHOW,
  catalogueOutlines: false,
  catalogueBreak: BREAK_NOTHING,
  catalogueKind: '',
};

/**
 * MSCR: that of the Mission screen, which the Player opens to give orders. What tells the thoughts of the
 * Tactical AI is off, so that the Combatants are seen.
 */
export const OPENING_MISSION_VIEW_OPTIONS: ViewOptions = {
  ...OPENING_VIEW_OPTIONS,
  legendExpanded: false,
  jobsOn: false,
  fireTeamsOn: false,
  tacticianMarksOn: false,
  ordersByPointerOn: true,
};

const onOff = (value: unknown, opening: boolean): boolean => (typeof value === 'boolean' ? value : opening);
const textOr = (value: unknown, opening: string): string => (typeof value === 'string' ? value : opening);

/**
 * Layout, Look: the look the setting holds. A setting stored while the Map view had two looks holds whether it was
 * the textured one instead, and opens in the look it held.
 */
function lookOf(held: Record<string, unknown>): MapLook {
  const look = MAP_LOOKS.find((item) => item === held['look']);
  if (look !== undefined) {
    return look;
  }
  const textured = held['textured'];
  return typeof textured === 'boolean' ? (textured ? 'textured' : 'flat') : OPENING_VIEW_OPTIONS.look;
}

/**
 * Symbols, Go to marks: what the checkbox opens at where the setting does not hold it. A setting stored while a select
 * of three options stood in its place holds that option instead, of which only `off` showed nothing.
 */
export function goToMarksOpening(held: Record<string, unknown>): boolean {
  return held['goToMarks'] === 'off' ? false : OPENING_VIEW_OPTIONS.goToMarksOn;
}

/** Layout, View switches: what the setting, or the switches kept in it, holds of each; `opening` gives what it does not. */
function switchesOf(held: Record<string, unknown>, opening: ViewOptions): SwitchValues {
  // A choice stored before the select was named for the Line of sight was stored as `watched`.
  const sightOf = held['sightOf'] ?? held['watched'];
  return {
    sightOf: SIGHT_CHOICES.find((item) => item.choice === sightOf)?.choice ?? opening.sightOf,
    sightLinesOn: onOff(held['sightLinesOn'], opening.sightLinesOn),
    aimLinesOn: onOff(held['aimLinesOn'], opening.aimLinesOn),
    spreadConeOn: onOff(held['spreadConeOn'], opening.spreadConeOn),
    povOn: onOff(held['povOn'], opening.povOn),
    contactsOn: onOff(held['contactsOn'], opening.contactsOn),
    taskSymbolsOn: onOff(held['taskSymbolsOn'], opening.taskSymbolsOn),
    exposureSymbolsOn: onOff(held['exposureSymbolsOn'], opening.exposureSymbolsOn),
    healthBarsOn: onOff(held['healthBarsOn'], opening.healthBarsOn),
    strainBarsOn: onOff(held['strainBarsOn'], opening.strainBarsOn),
    namesOn: onOff(held['namesOn'], opening.namesOn),
    goToMarksOn: onOff(held['goToMarksOn'], goToMarksOpening(held)),
    jobsOn: onOff(held['jobsOn'], opening.jobsOn),
    fireTeamsOn: onOff(held['fireTeamsOn'], opening.fireTeamsOn),
    tacticianMarksOn: onOff(held['tacticianMarksOn'], opening.tacticianMarksOn),
    outlinesOn: onOff(held['outlinesOn'], opening.outlinesOn),
  };
}

/**
 * The view options that the value of the setting holds. A value that is no JSON object gives the Game build default,
 * and so does each option the object does not hold, or holds a value for that its control does not offer. `opening` is
 * the Game build default of the screen.
 */
export function viewOptionsOf(value: unknown, opening: ViewOptions = OPENING_VIEW_OPTIONS): ViewOptions {
  let held: Record<string, unknown> = {};
  if (typeof value === 'string' && value !== '') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        held = parsed as Record<string, unknown>;
      }
    } catch {
      held = {};
    }
  }
  const speed = held['speed'];
  const kept = held['switchesKept'];
  return {
    combatKind: COMBAT_KINDS.find((kind) => kind === held['combatKind']) ?? opening.combatKind,
    mapId: textOr(held['mapId'], opening.mapId),
    teams: teamsOf(held['teams']),
    seed: textOr(held['seed'], opening.seed),
    quickSetupSeed: textOr(held['quickSetupSeed'], opening.quickSetupSeed),
    plainViewOn: onOff(held['plainViewOn'], opening.plainViewOn),
    combatMode: COMBAT_MODES.find((mode) => mode === held['combatMode']) ?? opening.combatMode,
    logExpanded: onOff(held['logExpanded'], opening.logExpanded),
    cutWalls: onOff(held['cutWalls'], opening.cutWalls),
    look: lookOf(held),
    roofsShown: onOff(held['roofsShown'], opening.roofsShown),
    crownsShown: onOff(held['crownsShown'], opening.crownsShown),
    voxelsShown: onOff(held['voxelsShown'], opening.voxelsShown),
    gridShown: onOff(held['gridShown'], opening.gridShown),
    legendExpanded: onOff(held['legendExpanded'], opening.legendExpanded),
    panel: PANEL_CHOICES.find((choice) => choice === held['panel']) ?? opening.panel,
    speed: typeof speed === 'number' && SPEEDS.includes(speed) ? speed : opening.speed,
    ...switchesOf(held, opening),
    povEnlarged: onOff(held['povEnlarged'], opening.povEnlarged),
    aimCirclesOn: onOff(held['aimCirclesOn'], opening.aimCirclesOn),
    voxelsOfFireOn: onOff(held['voxelsOfFireOn'], opening.voxelsOfFireOn),
    knowledge:
      KNOWLEDGE_CHOICES.find((item) => item.choice === held['knowledge'])?.choice ?? opening.knowledge,
    switchesKept:
      typeof kept === 'object' && kept !== null && !Array.isArray(kept)
        ? switchesOf(kept as Record<string, unknown>, opening)
        : opening.switchesKept,
    ordersByPointerOn: onOff(held['ordersByPointerOn'], opening.ordersByPointerOn),
    agentsFolded: onOff(held['agentsFolded'], opening.agentsFolded),
    enemiesFolded: onOff(held['enemiesFolded'], opening.enemiesFolded),
    sidesFolded: onOff(held['sidesFolded'], opening.sidesFolded),
    selectedFolded: onOff(held['selectedFolded'], opening.selectedFolded),
    strainFolded: onOff(held['strainFolded'], opening.strainFolded),
    catalogueShow:
      SHOW_CHOICES.find((item) => item.choice === held['catalogueShow'])?.choice ?? opening.catalogueShow,
    catalogueOutlines: onOff(held['catalogueOutlines'], opening.catalogueOutlines),
    // A Break that the Game build does not offer any more breaks nothing; see `breakWithOf`.
    catalogueBreak: textOr(held['catalogueBreak'], opening.catalogueBreak),
    catalogueKind: textOr(held['catalogueKind'], opening.catalogueKind),
  };
}

/** The value of the setting that holds some view options. */
export function viewOptionsText(options: ViewOptions): string {
  return JSON.stringify(options);
}
