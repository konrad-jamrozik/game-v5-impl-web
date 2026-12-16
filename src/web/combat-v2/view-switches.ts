/**
 * CSIM2 and TSIM, Layout, View switches: the symbol, the name, and the key of each, what it switches, and what "Show
 * all" does. The buttons and the Help dialog both read them here, so that the Help dialog names each button as it looks.
 */
import { FIRE_TEAMS_KEY, TACTICIAN_MARKS_KEY } from '../tactics/help.ts';
import type { TacticsOptions } from '../tactics/options.ts';
import {
  AIM_LINES_KEY,
  EXPOSURE_SYMBOLS_KEY,
  GO_TO_MARKS_KEY,
  HEALTH_BARS_KEY,
  LINE_OF_SIGHT_KEY,
  NAMES_KEY,
  OUTLINES_KEY,
  POV_KEY,
  SIGHT_CHOICES,
  SIGHT_LINES_KEY,
  SPREAD_CONE_KEY,
  TASK_SYMBOLS_KEY,
  TILE_SCORES_KEY,
  nextSightChoice,
} from './combat-model.ts';
import { STRAIN_BARS_KEY } from './held-back.ts';
import { CONTACTS_KEY } from './known-view.ts';
import { TASK_SYMBOLS, type SymbolId } from './symbols.ts';
import type { ViewOptions } from './view-options.ts';

interface SwitchLook {
  readonly symbol: SymbolId;
  readonly name: string;
  readonly key: string;
}

/** The View switches of the Combat simulator V2, in their order. */
const VIEW_SWITCHES = {
  tileScoresOn: { symbol: 'grid', name: 'Tile scores', key: TILE_SCORES_KEY },
  contactsOn: { symbol: 'question', name: 'Contacts', key: CONTACTS_KEY },
  sightOf: { symbol: 'cone', name: 'Line of sight', key: LINE_OF_SIGHT_KEY },
  sightLinesOn: { symbol: 'line', name: 'Sight lines', key: SIGHT_LINES_KEY },
  aimLinesOn: { symbol: 'aim', name: 'Aim lines', key: AIM_LINES_KEY },
  spreadConeOn: { symbol: 'spread', name: 'Spread cone', key: SPREAD_CONE_KEY },
  povOn: { symbol: 'sights', name: 'PoV', key: POV_KEY },
  taskSymbolsOn: { symbol: TASK_SYMBOLS.bounding, name: 'Task symbols', key: TASK_SYMBOLS_KEY },
  exposureSymbolsOn: { symbol: 'triangle', name: 'Exposure symbols', key: EXPOSURE_SYMBOLS_KEY },
  healthBarsOn: { symbol: 'bar', name: 'Health bars', key: HEALTH_BARS_KEY },
  strainBarsOn: { symbol: 'bars', name: 'Strain bars', key: STRAIN_BARS_KEY },
  namesOn: { symbol: 'name', name: 'Names', key: NAMES_KEY },
  goToMarksOn: { symbol: 'goTo', name: 'Go to marks', key: GO_TO_MARKS_KEY },
  outlinesOn: { symbol: 'person', name: 'Combatant outlines', key: OUTLINES_KEY },
} as const satisfies Partial<Record<keyof ViewOptions, SwitchLook>>;

/** TSIM, Layout, View switches: the two more of the Tactics simulator, which stand after the others. */
const TACTICS_SWITCHES = {
  fireTeamsOn: { symbol: 'shield', name: 'Fire teams', key: FIRE_TEAMS_KEY },
  tacticianMarksOn: { symbol: 'arrowBend', name: 'Tactician marks', key: TACTICIAN_MARKS_KEY },
} as const satisfies Partial<Record<keyof TacticsOptions, SwitchLook>>;

export const SWITCH_LOOKS = { ...VIEW_SWITCHES, ...TACTICS_SWITCHES };
export type SwitchId = keyof typeof SWITCH_LOOKS;
type ViewSwitchId = keyof typeof VIEW_SWITCHES;
type TacticsSwitchId = keyof typeof TACTICS_SWITCHES;

const VIEW_IDS = Object.keys(VIEW_SWITCHES) as ViewSwitchId[];
const TACTICS_IDS = Object.keys(TACTICS_SWITCHES) as TacticsSwitchId[];

/** What the View switches are set to; `tactics` is null on the Combat simulator V2. */
export interface SwitchedOptions {
  readonly view: ViewOptions;
  readonly tactics: TacticsOptions | null;
}

/** What a press changes. */
export interface SwitchChange {
  readonly view: Partial<ViewOptions>;
  readonly tactics: Partial<TacticsOptions>;
}

export interface ShownSwitch extends SwitchLook {
  readonly id: SwitchId;
  readonly on: boolean;
  /** What it is set to, e.g. "on". */
  readonly value: string;
  readonly pressed: SwitchChange;
}

/** What turns one View switch on or off. One that is at another option than Off is on, and stays at that option. */
function viewTurned(view: ViewOptions, id: ViewSwitchId, on: boolean): Partial<ViewOptions> {
  if (id === 'sightOf') {
    return { sightOf: !on ? 'off' : view.sightOf === 'off' ? nextSightChoice('off') : view.sightOf };
  }
  // The Tile scores also set their select to Tile score when they are turned on, so that the whole of it shows first.
  return id === 'tileScoresOn' && on && !view.tileScoresOn
    ? { tileScoresOn: true, scoreTerm: 'score' }
    : { [id]: on };
}

const onOrOff = (on: boolean): string => (on ? 'on' : 'off');

/** The View switches but for "Show all", in their order. */
export function shownSwitches({ view, tactics }: SwitchedOptions): readonly ShownSwitch[] {
  return [
    ...VIEW_IDS.map((id): ShownSwitch => {
      const look = VIEW_SWITCHES[id];
      if (id === 'sightOf') {
        return {
          id,
          ...look,
          on: view.sightOf !== 'off',
          value: SIGHT_CHOICES.find((item) => item.choice === view.sightOf)?.label ?? '',
          pressed: { view: { sightOf: nextSightChoice(view.sightOf) }, tactics: {} },
        };
      }
      const on = view[id];
      return {
        id,
        ...look,
        on,
        value: onOrOff(on),
        pressed: { view: viewTurned(view, id, !on), tactics: {} },
      };
    }),
    ...(tactics === null
      ? []
      : TACTICS_IDS.map((id): ShownSwitch => ({
          id,
          ...TACTICS_SWITCHES[id],
          on: tactics[id],
          value: onOrOff(tactics[id]),
          pressed: { view: {}, tactics: { [id]: !tactics[id] } },
        }))),
  ];
}

/** "Show all": whether all the others are on, and what a press changes: it turns them all on, or else all off. */
export function showAllSwitch(options: SwitchedOptions): {
  readonly on: boolean;
  readonly pressed: SwitchChange;
} {
  const on = shownSwitches(options).every((item) => item.on);
  return {
    on,
    pressed: {
      view: Object.assign(
        {},
        ...VIEW_IDS.map((id) => viewTurned(options.view, id, !on)),
      ) as Partial<ViewOptions>,
      tactics: options.tactics === null ? {} : { fireTeamsOn: !on, tacticianMarksOn: !on },
    },
  };
}
