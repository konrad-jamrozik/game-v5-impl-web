/**
 * CSIM2: what the Combat simulator V2 decides without drawing: when the Main menu shows its button, which address
 * opens the game at it, and what its legend names. Nothing here reads a browser.
 */
import { SIDES, SIDE_NAMES, type GlobalConfigurationReport, type Side } from '../engine/index.ts';
import { SIGHT_STEPS, sightStep } from './combat-v2/combat-model.ts';
import { shadeOpacity, type LineLook } from './combat-v2/combat-view.ts';
import { MAP_LOOKS, type LegendPiece, type MapLook } from './combat-v2/map-model.ts';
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

/**
 * MUSIC, Music control on the Map view: whether a GUI opened at an address with the query `search` shows it; not in a
 * Session that plays no music because it was opened at the Silent address.
 */
export function musicControlShownAt(search: string): boolean {
  return !opensAtCombatSimulatorV2(search);
}

/** CSIM2, Layout, Walls: what the button reads, which is what pressing it does. */
export function wallsButtonLabel(cutWalls: boolean): string {
  return cutWalls ? 'Show all walls' : 'Cut walls';
}

/** CSIM2, Layout, Walls: the key that presses the button. */
export const WALLS_KEY = 'W';

/** CSIM2, Layout, Look: the look that pressing the button shows, the next of the three after `look`. */
export function nextLook(look: MapLook): MapLook {
  return MAP_LOOKS[(MAP_LOOKS.indexOf(look) + 1) % MAP_LOOKS.length] ?? 'textured';
}

const LOOK_NAMES: Readonly<Record<MapLook, string>> = {
  textured: 'Textures',
  flat: 'Flat colours',
  mono: 'Mono colours',
};

/** CSIM2, Layout, Look: what the button reads, which is the name of the look that pressing it shows. */
export function lookButtonLabel(look: MapLook): string {
  return LOOK_NAMES[nextLook(look)];
}

/** CSIM2, Layout, Look: the key that presses the button. */
export const LOOK_KEY = 'F';

/** CSIM2, Layout, Roofs: what the button reads, which is what pressing it does. */
export function roofsButtonLabel(roofsShown: boolean): string {
  return roofsShown ? 'Hide roofs' : 'Show roofs';
}

/** CSIM2, Layout, Roofs: the key that presses the button. */
export const ROOFS_KEY = 'R';

/**
 * CSIM2, Layout, Roofs: why the button is disabled, which its tooltip says: the Map view draws no roof either way in
 * the looks of flat colours and of mono colours, and while walls are cut down. Null while it is enabled.
 */
export function roofsDisabledReason(look: MapLook, cutWalls: boolean): string | null {
  if (look !== 'textured') {
    return `The look of ${look === 'flat' ? 'flat' : 'mono'} colours draws no roof`;
  }
  return cutWalls ? 'No roof is drawn while walls are cut down' : null;
}

/** CSIM2, Layout, Crowns: what the button reads, which is what pressing it does. */
export function crownsButtonLabel(crownsShown: boolean): string {
  return crownsShown ? 'Hide crowns' : 'Show crowns';
}

/** CSIM2, Layout, Crowns: the key that presses the button. */
export const CROWNS_KEY = 'Y';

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

/** MAPED, Brushes, Quarter turn: the key that presses the button, in the Map editor and in the Piece catalogue. */
export const QUARTER_TURN_KEY = 'Z';

/** MAPED, Finding a Brush, Find: the key that puts the focus in the field. */
export const FIND_KEY = '/';

/**
 * MAPED, Regions: the keys that press the operations on a Region, as their tooltips name them. Turn shares the key of
 * Quarter turn, which it presses only while no Region is marked.
 */
export const REGION_KEYS = {
  copy: 'Ctrl+C',
  cut: 'Ctrl+X',
  delete: 'Delete',
  turn: QUARTER_TURN_KEY,
  paste: 'Ctrl+V',
} as const;

/** PCAT, Opening the Piece catalogue: what its button reads, which is what pressing it does. */
export function catalogueButtonLabel(open: boolean): string {
  return open ? 'Close catalogue' : 'Catalogue';
}

/** PCAT, Opening the Piece catalogue: the key that presses the button. */
export const CATALOGUE_KEY = 'C';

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
  /** Whether the colour is about as dark as the legend itself, so that its patch has an outline to be seen by. */
  readonly dark?: boolean;
}

/**
 * CSIM2, Layout: the legend names each kind of Piece that stands on the Combat map shown and each Starting area, each
 * beside its colour, which for a kind is that of most of its Voxels. `pieces` are those kinds, as `legendPieces`
 * gives them. PCAT, Panel, Show: a ground of the Piece catalogue has no Starting area, so `startingAreas` is false for
 * it, and the legend names none.
 */
export function legendEntries(
  palette: MapPalette,
  pieces: readonly LegendPiece[],
  startingAreas = true,
): LegendEntry[] {
  return [
    ...pieces.map((kind) => ({
      key: kind.id,
      name: kind.name,
      colour: kind.colour,
      opacity: 1,
      line: null,
    })),
    ...(startingAreas ? SIDES : []).map((side) => ({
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
 * PCAT, Panel, Voxel outlines: while the outlines are drawn, the legend names their two colours: that of a Voxel that
 * stops a shot and that of one that does not.
 */
export function outlineLegendEntries(palette: MapPalette): LegendEntry[] {
  return [
    {
      key: 'outline-stops',
      name: 'Voxel that stops a shot',
      colour: palette.outlines.stops,
      opacity: 1,
      line: null,
    },
    {
      key: 'outline-passes',
      name: 'Voxel that stops no shot',
      colour: palette.outlines.passes,
      opacity: 1,
      line: null,
    },
  ];
}

/**
 * CSIM2, Layout: once a Blast has burst in the Tactical combat shown, the legend also names what a Blast leaves on
 * the Map view beside its colour: the flames over a Burning Tile, the scorch on the floor, and the soot on the ragged
 * edge of a Piece of which some Voxel columns are broken. Rubble needs no line: it has the colour of its Piece.
 */
export function blastLegendEntries(palette: MapPalette): LegendEntry[] {
  return [
    { key: 'burning-tile', name: 'Burning Tile', colour: palette.combat.burning, opacity: 1, line: null },
    {
      key: 'scorch',
      name: 'Scorched floor',
      colour: palette.combat.blast.scorch,
      opacity: 1,
      line: null,
      dark: true,
    },
    {
      key: 'soot',
      name: 'Soot on a broken Piece',
      colour: palette.combat.blast.soot,
      opacity: 1,
      line: null,
      dark: true,
    },
  ];
}

/**
 * CSIM2, Layout: while the Sight part shades the Line of sight of a side, the legend also shows the four steps of
 * that shade: one for each Combatant of the side that has a Tile in sight up to 4, and the fourth for more.
 */
export function sightLegendEntries(palette: MapPalette, side: Side): LegendEntry[] {
  return Array.from({ length: SIGHT_STEPS }, (_, index) => {
    const count = index + 1;
    return {
      key: `in-sight-${count}`,
      name:
        count === SIGHT_STEPS
          ? `In sight of ${count} or more of the ${SIDE_NAMES[side]}`
          : `In sight of ${count} of the ${SIDE_NAMES[side]}`,
      colour: palette.combat.sight,
      opacity: shadeOpacity(sightStep(count)),
      line: null,
    };
  });
}

/** CSIM2, Layout: while the Combatant outlines checkbox is on, the legend names the outline of each side. */
export function figureOutlineLegendEntries(palette: MapPalette): LegendEntry[] {
  return SIDES.map((side) => ({
    key: `figure-outline-${side}`,
    name: `Combatant of the ${SIDE_NAMES[side]}`,
    colour: palette.figureOutlines[side],
    opacity: 1,
    line: null,
  }));
}

const SIGHT_LINE_NAMES: Readonly<Record<LineLook, string>> = {
  each: 'Sight line: each has the other in sight',
  selectedOnly: 'Sight line: only the selected Combatant has it in sight',
  otherOnly: 'Sight line: only the other Combatant has it in sight',
};

/** CSIM2, Layout: while the Sight part draws Sight lines, the legend also shows their three looks. */
export function sightLineLegendEntries(palette: MapPalette): LegendEntry[] {
  return (['each', 'selectedOnly', 'otherOnly'] as const).map((look) => ({
    key: `sight-line-${look}`,
    name: SIGHT_LINE_NAMES[look],
    colour: palette.combat.lines[look],
    opacity: 1,
    line: look,
  }));
}
