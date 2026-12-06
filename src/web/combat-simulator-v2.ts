/**
 * CSIM2: what the Combat simulator V2 decides without drawing: when the Main menu shows its button, which address
 * opens the game at it, and what its legend names. Nothing here reads a browser.
 */
import {
  PIECE_KINDS,
  SIDES,
  SIDE_NAMES,
  type GlobalConfigurationReport,
  type Side,
} from '../engine/index.ts';
import { WATCHED_STEPS } from './combat-v2/combat-model.ts';
import type { LineLook } from './combat-v2/combat-view.ts';
import type { MapPalette } from './combat-v2/palette.ts';

const settingOn = (configuration: GlobalConfigurationReport, setting: string): boolean =>
  configuration.settings.find((item) => item.setting === setting)?.effectiveValue === true;

/**
 * CSIM2, Opening the Combat simulator V2: the Main menu shows its button while the Global configuration setting
 * Combat simulator V2 shown is on and the setting Dev mode on is on.
 */
export function combatSimulatorV2ButtonShown(configuration: GlobalConfigurationReport): boolean {
  return settingOn(configuration, 'combatSimulatorV2Shown') && settingOn(configuration, 'devModeOn');
}

/** CSIM2, Opening the Combat simulator V2: the key of an address's query that opens the game at the screen. */
export const COMBAT_SIMULATOR_V2_QUERY = 'combat-simulator-v2';

/** Whether `search`, the query of an address with its question mark, opens the game at the Combat simulator V2. */
export function opensAtCombatSimulatorV2(search: string): boolean {
  return new URLSearchParams(search).has(COMBAT_SIMULATOR_V2_QUERY);
}

/**
 * MUSIC, Playback, Silent address: whether a GUI opened at an address with the query `search` plays music while Music
 * on is `musicOn`. One opened at the Combat simulator V2 plays none, whatever Music on is.
 */
export function musicPlaysAt(search: string, musicOn: boolean): boolean {
  return musicOn && !opensAtCombatSimulatorV2(search);
}

/** CSIM2, Layout, Walls: what the button reads, which is what pressing it does. */
export function wallsButtonLabel(cutWalls: boolean): string {
  return cutWalls ? 'Show all walls' : 'Cut walls';
}

/** CSIM2, Layout, Walls: the key that presses the button. */
export const WALLS_KEY = 'W';

/** CSIM2, Layout: the heading of the legend, with the arrow that says whether it is expanded. */
export function legendHeading(expanded: boolean): string {
  return `${expanded ? '▾' : '▸'} Legend`;
}

/** CSIM2, Layout: the key that presses the heading of the legend. */
export const LEGEND_KEY = 'L';

/** MAPED, Opening the Map editor: what its button reads, which is what pressing it does. */
export function editMapButtonLabel(editing: boolean): string {
  return editing ? 'Close editor' : 'Edit map';
}

/** MAPED, Opening the Map editor: the key that presses the button. */
export const EDIT_MAP_KEY = 'M';

/** CSIM2, Map view: what stands in its place where the browser offers no WebGL 2. */
export const NO_WEBGL2_MESSAGE = 'The Map view needs WebGL 2, which this browser does not offer.';

/**
 * One line of the legend: what it names and, beside it, its colour: a patch of it, as opaque as a tint of it is on the
 * floor, or a line in the look of a Sight line.
 */
export interface LegendEntry {
  readonly key: string;
  readonly name: string;
  readonly colour: string;
  readonly opacity: number;
  readonly line: LineLook | null;
  /** Whether the colour is shown as diagonal stripes, as a Starting area is drawn. */
  readonly striped?: boolean;
  /** How many lines the colour is shown as, as the hatch of a Watched Tile is drawn. */
  readonly hatched?: number;
}

/** CSIM2, Layout: the legend names each kind of Piece and each Starting area beside its colour. */
export function legendEntries(palette: MapPalette): LegendEntry[] {
  return [
    ...PIECE_KINDS.map((kind) => ({
      key: kind.id,
      name: kind.name,
      colour: palette.pieces[kind.id],
      opacity: 1,
      line: null,
    })),
    ...SIDES.map((side) => ({
      key: side,
      name: `Starting area of the ${SIDE_NAMES[side]}`,
      colour: palette.startingAreas[side],
      opacity: 1,
      line: null,
      striped: true,
    })),
  ];
}

/**
 * CSIM2, Layout: while the Sight part hatches the Watched Tiles of a side, the legend also shows the four steps of
 * that hatch: one line for each Combatant of the side that watches a Tile up to 4, and 4 lines for more.
 */
export function watchedLegendEntries(palette: MapPalette, side: Side): LegendEntry[] {
  return Array.from({ length: WATCHED_STEPS }, (_, index) => {
    const watchers = index + 1;
    return {
      key: `watched-${watchers}`,
      name:
        watchers === WATCHED_STEPS
          ? `Watched by ${watchers} or more of the ${SIDE_NAMES[side]}`
          : `Watched by ${watchers} of the ${SIDE_NAMES[side]}`,
      colour: palette.highlight,
      opacity: 1,
      line: null,
      hatched: watchers,
    };
  });
}

const SIGHT_LINE_NAMES: Readonly<Record<LineLook, string>> = {
  each: 'Sight line: each watches the other',
  watches: 'Sight line: the selected Combatant alone watches',
  watched: 'Sight line: the other Combatant alone watches',
};

/** CSIM2, Layout: while the Sight part draws Sight lines, the legend also shows their three looks. */
export function sightLineLegendEntries(palette: MapPalette): LegendEntry[] {
  return (['each', 'watches', 'watched'] as const).map((look) => ({
    key: `sight-line-${look}`,
    name: SIGHT_LINE_NAMES[look],
    colour: palette.combat.lines[look],
    opacity: 1,
    line: look,
  }));
}
