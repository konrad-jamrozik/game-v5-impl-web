/**
 * CSIM, Layout, and MSCR: the legend, at the left side of the Map view. It names what the Map view draws in a colour or
 * with a symbol, and only what it draws now. Its heading collapses and expands it.
 */
import {
  LEGEND_KEY,
  blastLegendEntries,
  figureOutlineLegendEntries,
  legendHeading,
  outlineLegendEntries,
  sightLegendEntries,
  sightLineLegendEntries,
  startingAreaLegendEntries,
  type LegendEntry,
} from '../../combat-simulator.ts';
import {
  BAR_LOOKS,
  HELD_BACK_LOOKS,
  SYMBOL_LOOKS,
  TIME_LEFT_LOOK,
} from '../../tactical-combat/combat-model.ts';
import { MAP_PALETTE } from '../../tactical-combat/palette.ts';
import { TASK_SYMBOLS, dangerScaleHex, exposureOpacity } from '../../tactical-combat/symbols.ts';
import { TASK_NAMES, type Side } from '../../../engine/index.ts';
import { SymbolIcon } from '../SymbolIcon.tsx';
import type { OptionsHeld } from './FightControls.tsx';
import type { FightView } from './use-fight-view.ts';

const BLAST_LEGEND = blastLegendEntries(MAP_PALETTE);
/** CSIM, Layout: what the legend names of a Combat map. */
const STARTING_AREA_LEGEND = startingAreaLegendEntries(MAP_PALETTE);
/** PCAT, Panel, Voxel outlines: what the legend names while the outlines are drawn. */
const OUTLINE_LEGEND = outlineLegendEntries(MAP_PALETTE);
/** CSIM, Layout: what the legend names while the Combatant outlines checkbox is on. */
const FIGURE_OUTLINE_LEGEND = figureOutlineLegendEntries(MAP_PALETTE);
/** CSIM, Layout: the legend shows the Exposure symbol at these severities, in percent. */
const EXPOSURE_LEGEND = [0, 50, 100] as const;
/** CSIM, Symbols: the Tasks, in the order the legend names their symbols. */
const TASKS = ['advancing', 'overwatching', 'flanking', 'holding', 'fallingBack'] as const;

export function MapLegend({
  view,
  options,
  setOptions,
  startingAreas,
  outlines,
}: OptionsHeld & {
  view: FightView;
  /** Whether the Map view draws the Starting areas, or that of one side alone. */
  startingAreas: boolean | Side;
  /** Whether it outlines the Voxels. */
  outlines: boolean;
}) {
  const { legendExpanded, sightLinesOn, outlinesOn, taskSymbolsOn, strainBarsOn } = options;
  const { contactsOn, exposureSymbolsOn } = options;
  const { combat, sightWhose, sightOne } = view;
  const reading = view.read !== null;
  // CSIM, Combatants on the Map view: whether the bars of the Time left show, as in a Turn-based Tactical combat.
  const timeLeftBars = view.read !== null && view.read.turn !== null && options.healthBarsOn;
  // While the Sight part shades the Line of sight of a side, the legend also shows the four steps of that shade, and
  // while it draws Sight lines, their three looks. Once a Blast has burst in the Tactical combat shown, it also names what
  // a Blast leaves on the Map view.
  const legend: readonly LegendEntry[] = [
    ...(startingAreas === false
      ? []
      : STARTING_AREA_LEGEND.filter(({ key }) => startingAreas === true || key === startingAreas)),
    ...(outlines ? OUTLINE_LEGEND : []),
    ...(combat !== null && combat.blasts.some((effect) => effect.burst) ? BLAST_LEGEND : []),
    ...(sightWhose !== null && sightOne === null ? sightLegendEntries(MAP_PALETTE, sightWhose.side) : []),
    ...(reading && sightLinesOn ? sightLineLegendEntries(MAP_PALETTE) : []),
    ...(reading && outlinesOn ? FIGURE_OUTLINE_LEGEND : []),
  ];
  // It is not there while it has nothing to name, e.g. over one kind of Piece of the Piece catalogue.
  return legend.length === 0 && !reading ? null : (
    <div className="map-legend" data-testid="map-legend">
      <button
        type="button"
        className="map-legend-heading"
        data-testid="map-legend-heading"
        data-sound="select"
        aria-expanded={legendExpanded}
        title={`${legendExpanded ? 'Collapse' : 'Expand'} the legend (${LEGEND_KEY})`}
        onClick={(event) => {
          setOptions({ legendExpanded: !legendExpanded });
          event.currentTarget.blur();
        }}
      >
        {legendHeading(legendExpanded)}
      </button>
      {legendExpanded ? (
        <ul data-testid="map-legend-entries" aria-label="Legend">
          {legend.map((entry) => (
            <li key={entry.key}>
              <span
                className={`map-legend-colour${entry.striped === true ? ' map-legend-striped' : ''}${entry.dark === true ? ' map-legend-dark' : ''}${entry.line === null ? '' : ` map-legend-line map-legend-line-${entry.line}`}`}
                style={{ color: entry.colour, opacity: entry.opacity }}
              />
              {entry.name}
            </li>
          ))}
        </ul>
      ) : null}
      {legendExpanded && reading ? (
        <div className="map-legend-symbols">
          <div>
            {/* CSIM, Layout: the legend names the symbol of each Task. */}
            {taskSymbolsOn ? (
              <ul data-testid="map-legend-tasks" aria-label="Task symbols">
                {TASKS.map((task) => (
                  <li key={task}>
                    <SymbolIcon symbol={TASK_SYMBOLS[task]} />
                    {TASK_NAMES[task]}
                  </li>
                ))}
              </ul>
            ) : null}
            {/* Symbols: what the colour of a Task symbol tells. */}
            {taskSymbolsOn ? (
              <ul data-testid="map-legend-symbol-looks" aria-label="Looks of a Task symbol">
                {SYMBOL_LOOKS.map((look) => (
                  <li key={look.key}>
                    <SymbolIcon symbol={look.symbol} style={{ color: look.colour, opacity: look.opacity }} />
                    {look.name}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div>
            {/* Symbols: what holds a Combatant back, whose symbol stands in place of that of its Task. */}
            {taskSymbolsOn ? (
              <ul data-testid="map-legend-held-back" aria-label="Symbols of what holds a Combatant back">
                {HELD_BACK_LOOKS.map((held) => (
                  <li key={held.key}>
                    <SymbolIcon symbol={held.symbol} style={{ color: held.colour }} />
                    {held.name}
                  </li>
                ))}
              </ul>
            ) : null}
            {/* Strain bars, and What each side knows: the colour of each bar, and the mark of a Contact. */}
            {strainBarsOn || contactsOn || timeLeftBars ? (
              <ul data-testid="map-legend-bars" aria-label="Bars and Contacts">
                {/* Phases: the bar of the Time left stands under the Health bar. */}
                {timeLeftBars ? (
                  <li>
                    <span
                      className="map-legend-colour map-legend-bar"
                      style={{ color: TIME_LEFT_LOOK.colour }}
                    />
                    {TIME_LEFT_LOOK.name}
                  </li>
                ) : null}
                {(strainBarsOn ? BAR_LOOKS : []).map((bar) => (
                  <li key={bar.key}>
                    <span className="map-legend-colour map-legend-bar" style={{ color: bar.colour }} />
                    {bar.name}
                  </li>
                ))}
                {contactsOn ? (
                  <li>
                    <SymbolIcon symbol="question" />
                    Contact
                  </li>
                ) : null}
              </ul>
            ) : null}
            {/* CSIM, Layout: the legend shows the Exposure symbol at three severities. */}
            {exposureSymbolsOn ? (
              <ul data-testid="map-legend-exposure" aria-label="Exposure symbols">
                {EXPOSURE_LEGEND.map((severity) => (
                  <li key={severity}>
                    <SymbolIcon
                      symbol="triangle"
                      style={{
                        color: dangerScaleHex(severity),
                        opacity: exposureOpacity(severity),
                      }}
                    />
                    Exposure: severity {severity}%
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
