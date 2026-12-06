/**
 * CSIM2, View options: what the controls of the Combat simulator V2 that say how a fight is looked at were last set
 * to, which the Global configuration setting Combat simulator V2 view options holds, so that the screen opens as it
 * was last left. The setting holds them as the text of a JSON object, and empty text for the Game build default.
 */
import {
  GO_TO_CHOICES,
  OPENING_GO_TO_CHOICE,
  OPENING_PANEL_CHOICE,
  OPENING_SPEED,
  OPENING_WATCHED_CHOICE,
  PANEL_CHOICES,
  SCORE_TERMS,
  SPEEDS,
  WATCHED_CHOICES,
  type GoToChoice,
  type PanelChoice,
  type ScoreTerm,
  type WatchedChoice,
} from './combat-model.ts';

/** The Global configuration setting that holds the view options. */
export const VIEW_OPTIONS_SETTING = 'combatSimulatorV2ViewOptions';

export interface ViewOptions {
  /** Layout, Walls: whether walls are cut down. */
  readonly cutWalls: boolean;
  /** Layout: whether the legend is expanded. */
  readonly legendExpanded: boolean;
  /** Layout, Panel: whether the Combat panel is wide, narrow, or hidden. */
  readonly panel: PanelChoice;
  /** Fight, Run controls: the Speed. */
  readonly speed: number;
  /** Tile scores: the checkbox and the select. */
  readonly tileScoresOn: boolean;
  readonly scoreTerm: ScoreTerm;
  /** Sight: the Watched Tiles select, the Sight lines checkbox, and the Aim lines checkbox. */
  readonly watched: WatchedChoice;
  readonly sightLinesOn: boolean;
  readonly aimLinesOn: boolean;
  /** Symbols: the Task symbols checkbox, the Exposure symbols checkbox, and the Go to marks select. */
  readonly taskSymbolsOn: boolean;
  readonly exposureSymbolsOn: boolean;
  readonly healthBarsOn: boolean;
  readonly namesOn: boolean;
  readonly goToMarks: GoToChoice;
  /** Orders by pointer: whether a click on the Map view gives a Tactical order. */
  readonly ordersByPointerOn: boolean;
  /** Fight, Combatants: whether the rows of each side are folded away. */
  readonly agentsFolded: boolean;
  readonly enemiesFolded: boolean;
}

/** The Game build default: what each control is said to open at. */
export const OPENING_VIEW_OPTIONS: ViewOptions = {
  cutWalls: true,
  legendExpanded: true,
  panel: OPENING_PANEL_CHOICE,
  speed: OPENING_SPEED,
  tileScoresOn: false,
  scoreTerm: 'score',
  watched: OPENING_WATCHED_CHOICE,
  sightLinesOn: true,
  aimLinesOn: true,
  taskSymbolsOn: true,
  exposureSymbolsOn: true,
  healthBarsOn: true,
  namesOn: false,
  goToMarks: OPENING_GO_TO_CHOICE,
  ordersByPointerOn: false,
  agentsFolded: false,
  enemiesFolded: false,
};

const onOff = (value: unknown, opening: boolean): boolean => (typeof value === 'boolean' ? value : opening);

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
  const watched = held['watched'];
  return {
    cutWalls: onOff(held['cutWalls'], opening.cutWalls),
    legendExpanded: onOff(held['legendExpanded'], opening.legendExpanded),
    panel: PANEL_CHOICES.find((choice) => choice === held['panel']) ?? opening.panel,
    speed: typeof speed === 'number' && SPEEDS.includes(speed) ? speed : opening.speed,
    tileScoresOn: onOff(held['tileScoresOn'], opening.tileScoresOn),
    scoreTerm: SCORE_TERMS.find((item) => item.term === scoreTerm)?.term ?? opening.scoreTerm,
    watched: WATCHED_CHOICES.find((item) => item.choice === watched)?.choice ?? opening.watched,
    sightLinesOn: onOff(held['sightLinesOn'], opening.sightLinesOn),
    aimLinesOn: onOff(held['aimLinesOn'], opening.aimLinesOn),
    taskSymbolsOn: onOff(held['taskSymbolsOn'], opening.taskSymbolsOn),
    exposureSymbolsOn: onOff(held['exposureSymbolsOn'], opening.exposureSymbolsOn),
    healthBarsOn: onOff(held['healthBarsOn'], opening.healthBarsOn),
    namesOn: onOff(held['namesOn'], opening.namesOn),
    goToMarks: GO_TO_CHOICES.find((item) => item.choice === held['goToMarks'])?.choice ?? opening.goToMarks,
    ordersByPointerOn: onOff(held['ordersByPointerOn'], opening.ordersByPointerOn),
    agentsFolded: onOff(held['agentsFolded'], opening.agentsFolded),
    enemiesFolded: onOff(held['enemiesFolded'], opening.enemiesFolded),
  };
}

/** The value of the setting that holds some view options. */
export function viewOptionsText(options: ViewOptions): string {
  return JSON.stringify(options);
}
