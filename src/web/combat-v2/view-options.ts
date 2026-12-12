/**
 * CSIM2, View options: what the controls of the Combat simulator V2 that say how a fight is looked at were last set
 * to, which the Global configuration setting Combat simulator V2 view options holds, so that the screen opens as it
 * was last left. The setting holds them as the text of a JSON object, and empty text for the Game build default.
 */
import { VALUE_FIELDS, type AgentRow, type EnemyRow, type RowValues } from '../combat-simulator.ts';
import { keptAttributes } from './attribute-rows.ts';
import {
  GO_TO_CHOICES,
  OPENING_EXPLOSIVES,
  OPENING_GO_TO_CHOICE,
  OPENING_PANEL_CHOICE,
  OPENING_SEED,
  OPENING_SPEED,
  OPENING_SIGHT_CHOICE,
  PANEL_CHOICES,
  SCORE_TERMS,
  SPEEDS,
  SIGHT_CHOICES,
  keptExplosives,
  type ExplosivesSetup,
  type GoToChoice,
  type PanelChoice,
  type ScoreTerm,
  type TeamsSetup,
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

/** The Global configuration setting that holds the view options. */
export const VIEW_OPTIONS_SETTING = 'combatSimulatorV2ViewOptions';

export interface ViewOptions {
  /** Layout, Combat map: the id of the Combat map shown; empty text for the first. */
  readonly mapId: string;
  /** Setup: the two teams, from the first change to a row on; null for the teams the setup opens with. */
  readonly teams: TeamsSetup | null;
  /** Setup, Explosives: what the number fields of the Explosives of each side were set to. */
  readonly explosives: ExplosivesSetup;
  /** Setup: what the Seed field holds. */
  readonly seed: string;
  /** Setup: whether the Tactical combat is started in Plain view. */
  readonly plainViewOn: boolean;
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
  /** Layout, Grid: whether the grid of Tiles is shown. */
  readonly gridShown: boolean;
  /** Layout: whether the legend is expanded. */
  readonly legendExpanded: boolean;
  /** Layout, Panel: whether the Combat panel is wide, narrow, or hidden. */
  readonly panel: PanelChoice;
  /** Fight, Run controls: the Speed. */
  readonly speed: number;
  /** Tile scores: the checkbox and the select. */
  readonly tileScoresOn: boolean;
  readonly scoreTerm: ScoreTerm;
  /** Tile scores: the "Whole Combat map" checkbox. */
  readonly scoresWhole: boolean;
  /** Sight: the Line of sight select, the Sight lines checkbox, the Aim lines checkbox, and the Spread cone checkbox. */
  readonly sightOf: SightChoice;
  readonly sightLinesOn: boolean;
  readonly aimLinesOn: boolean;
  readonly spreadConeOn: boolean;
  /** Sight: the Show select, i.e. what the Map view shows, and the Contacts checkbox. */
  readonly knowledge: KnowledgeChoice;
  readonly contactsOn: boolean;
  /**
   * Symbols: the Task symbols, the Exposure symbols, the Health bars, the Strain bars, and the Names checkboxes, and
   * the Go to marks select.
   */
  readonly taskSymbolsOn: boolean;
  readonly exposureSymbolsOn: boolean;
  readonly healthBarsOn: boolean;
  readonly strainBarsOn: boolean;
  readonly namesOn: boolean;
  readonly goToMarks: GoToChoice;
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
  mapId: '',
  teams: null,
  explosives: OPENING_EXPLOSIVES,
  seed: OPENING_SEED,
  plainViewOn: false,
  logExpanded: false,
  cutWalls: true,
  look: 'textured',
  roofsShown: true,
  crownsShown: true,
  gridShown: true,
  legendExpanded: true,
  panel: OPENING_PANEL_CHOICE,
  speed: OPENING_SPEED,
  tileScoresOn: false,
  scoreTerm: 'score',
  scoresWhole: false,
  sightOf: OPENING_SIGHT_CHOICE,
  sightLinesOn: true,
  aimLinesOn: true,
  spreadConeOn: false,
  knowledge: OPENING_KNOWLEDGE_CHOICE,
  contactsOn: true,
  taskSymbolsOn: true,
  exposureSymbolsOn: true,
  healthBarsOn: true,
  strainBarsOn: true,
  namesOn: false,
  goToMarks: OPENING_GO_TO_CHOICE,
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

const onOff = (value: unknown, opening: boolean): boolean => (typeof value === 'boolean' ? value : opening);
const textOr = (value: unknown, opening: string): string => (typeof value === 'string' ? value : opening);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a value holds the values of a row of a team, each as the text of its field. */
const holdsValues = (value: unknown): value is RowValues =>
  isRecord(value) && VALUE_FIELDS.every(({ key }) => typeof value[key] === 'string');

/** The row of an Agent that a value holds, or null where it does not hold one whole. */
function agentRowOf(row: unknown): AgentRow | null {
  if (!isRecord(row)) {
    return null;
  }
  const { weapon, armorItem, values, profile, attributes } = row;
  return typeof weapon === 'string' && typeof armorItem === 'string' && holdsValues(values)
    ? {
        weapon,
        armorItem,
        values,
        ...(typeof profile === 'string' ? { profile } : {}),
        ...keptAttributes(attributes),
      }
    : null;
}

/** The row of an Enemy that a value holds, or null where it does not hold one whole. */
function enemyRowOf(row: unknown): EnemyRow | null {
  if (!isRecord(row)) {
    return null;
  }
  const { archetype, values, attributes } = row;
  return typeof archetype === 'string' && holdsValues(values)
    ? { archetype, values, ...keptAttributes(attributes) }
    : null;
}

/** Every row of a list, or null where it is no list or one of them is not whole. */
function rowsOf<Row>(rows: unknown, rowOf: (row: unknown) => Row | null): readonly Row[] | null {
  const read = Array.isArray(rows) ? rows.map(rowOf) : null;
  return read === null || read.includes(null) ? null : (read as Row[]);
}

/** The two teams that a value holds, or null where it does not hold two teams whole. */
function teamsOf(value: unknown): TeamsSetup | null {
  if (!isRecord(value)) {
    return null;
  }
  const { team, site } = value;
  const agents = rowsOf(value['agents'], agentRowOf);
  const enemies = rowsOf(value['enemies'], enemyRowOf);
  return typeof team === 'string' && typeof site === 'string' && agents !== null && enemies !== null
    ? { team, site, agents, enemies }
    : null;
}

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
 * The view options that the value of the setting holds. A value that is no JSON object gives the Game build default,
 * and so does each option the object does not hold, or holds a value for that its control does not offer.
 */
export function viewOptionsOf(value: unknown): ViewOptions {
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
  const opening = OPENING_VIEW_OPTIONS;
  const speed = held['speed'];
  const scoreTerm = held['scoreTerm'];
  // A choice stored before the select was named for the Line of sight was stored as `watched`.
  const sightOf = held['sightOf'] ?? held['watched'];
  return {
    mapId: textOr(held['mapId'], opening.mapId),
    teams: teamsOf(held['teams']),
    explosives: keptExplosives(held['explosives']),
    seed: textOr(held['seed'], opening.seed),
    plainViewOn: onOff(held['plainViewOn'], opening.plainViewOn),
    logExpanded: onOff(held['logExpanded'], opening.logExpanded),
    cutWalls: onOff(held['cutWalls'], opening.cutWalls),
    look: lookOf(held),
    roofsShown: onOff(held['roofsShown'], opening.roofsShown),
    crownsShown: onOff(held['crownsShown'], opening.crownsShown),
    gridShown: onOff(held['gridShown'], opening.gridShown),
    legendExpanded: onOff(held['legendExpanded'], opening.legendExpanded),
    panel: PANEL_CHOICES.find((choice) => choice === held['panel']) ?? opening.panel,
    speed: typeof speed === 'number' && SPEEDS.includes(speed) ? speed : opening.speed,
    tileScoresOn: onOff(held['tileScoresOn'], opening.tileScoresOn),
    scoreTerm: SCORE_TERMS.find((item) => item.term === scoreTerm)?.term ?? opening.scoreTerm,
    scoresWhole: onOff(held['scoresWhole'], opening.scoresWhole),
    sightOf: SIGHT_CHOICES.find((item) => item.choice === sightOf)?.choice ?? opening.sightOf,
    sightLinesOn: onOff(held['sightLinesOn'], opening.sightLinesOn),
    aimLinesOn: onOff(held['aimLinesOn'], opening.aimLinesOn),
    spreadConeOn: onOff(held['spreadConeOn'], opening.spreadConeOn),
    knowledge:
      KNOWLEDGE_CHOICES.find((item) => item.choice === held['knowledge'])?.choice ?? opening.knowledge,
    contactsOn: onOff(held['contactsOn'], opening.contactsOn),
    taskSymbolsOn: onOff(held['taskSymbolsOn'], opening.taskSymbolsOn),
    exposureSymbolsOn: onOff(held['exposureSymbolsOn'], opening.exposureSymbolsOn),
    healthBarsOn: onOff(held['healthBarsOn'], opening.healthBarsOn),
    strainBarsOn: onOff(held['strainBarsOn'], opening.strainBarsOn),
    namesOn: onOff(held['namesOn'], opening.namesOn),
    goToMarks: GO_TO_CHOICES.find((item) => item.choice === held['goToMarks'])?.choice ?? opening.goToMarks,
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
