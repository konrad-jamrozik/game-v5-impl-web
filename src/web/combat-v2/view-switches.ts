/**
 * CSIM2 and TSIM, Layout, View switches: the symbol, the name, and the key of each, what it switches, and what "Show
 * all" does. The buttons and the Help dialog both read them here, so that the Help dialog names each button as it looks.
 */
import {
  AIM_LINES_KEY,
  EXPOSURE_SYMBOLS_KEY,
  FIRE_TEAMS_KEY,
  GO_TO_MARKS_KEY,
  HEALTH_BARS_KEY,
  JOBS_KEY,
  LINE_OF_SIGHT_KEY,
  NAMES_KEY,
  OUTLINES_KEY,
  POV_KEY,
  SIGHT_CHOICES,
  SIGHT_LINES_KEY,
  SPREAD_CONE_KEY,
  TACTICIAN_MARKS_KEY,
  TASK_SYMBOLS_KEY,
  nextSightChoice,
} from './combat-model.ts';
import { STRAIN_BARS_KEY } from './held-back.ts';
import { CONTACTS_KEY } from './known-view.ts';
import { TASK_SYMBOLS, type SymbolId } from './symbols.ts';
import type { SwitchValues, ViewOptions } from './view-options.ts';

interface SwitchLook {
  readonly symbol: SymbolId;
  readonly name: string;
  readonly key: string;
}

/** The View switches, in their order. */
export const SWITCH_LOOKS = {
  contactsOn: { symbol: 'question', name: 'Contacts', key: CONTACTS_KEY },
  sightOf: { symbol: 'cone', name: 'Line of sight', key: LINE_OF_SIGHT_KEY },
  sightLinesOn: { symbol: 'line', name: 'Sight lines', key: SIGHT_LINES_KEY },
  aimLinesOn: { symbol: 'aim', name: 'Aim lines', key: AIM_LINES_KEY },
  spreadConeOn: { symbol: 'spread', name: 'Spread cone', key: SPREAD_CONE_KEY },
  povOn: { symbol: 'sights', name: 'PoV', key: POV_KEY },
  taskSymbolsOn: { symbol: TASK_SYMBOLS.advancing, name: 'Task symbols', key: TASK_SYMBOLS_KEY },
  exposureSymbolsOn: { symbol: 'triangle', name: 'Exposure symbols', key: EXPOSURE_SYMBOLS_KEY },
  healthBarsOn: { symbol: 'bar', name: 'Health bars', key: HEALTH_BARS_KEY },
  strainBarsOn: { symbol: 'bars', name: 'Strain bars', key: STRAIN_BARS_KEY },
  namesOn: { symbol: 'name', name: 'Names', key: NAMES_KEY },
  goToMarksOn: { symbol: 'goTo', name: 'Go to marks', key: GO_TO_MARKS_KEY },
  jobsOn: { symbol: 'flag', name: 'Jobs', key: JOBS_KEY },
  fireTeamsOn: { symbol: 'link', name: 'Fire teams', key: FIRE_TEAMS_KEY },
  tacticianMarksOn: { symbol: 'arrowBend', name: 'Tactician marks', key: TACTICIAN_MARKS_KEY },
  outlinesOn: { symbol: 'person', name: 'Combatant outlines', key: OUTLINES_KEY },
} as const satisfies Partial<Record<keyof ViewOptions, SwitchLook>>;

export type SwitchId = keyof typeof SWITCH_LOOKS;

const SWITCH_IDS = Object.keys(SWITCH_LOOKS) as SwitchId[];

export interface ShownSwitch extends SwitchLook {
  readonly id: SwitchId;
  readonly on: boolean;
  /** What it is set to, e.g. "on". */
  readonly value: string;
  /** What a press changes. */
  readonly pressed: Partial<ViewOptions>;
}

/** What turns one View switch on or off. One that is at another option than Off is on, and stays at that option. */
function viewTurned(view: ViewOptions, id: SwitchId, on: boolean): Partial<ViewOptions> {
  if (id === 'sightOf') {
    return { sightOf: !on ? 'off' : view.sightOf === 'off' ? nextSightChoice('off') : view.sightOf };
  }
  return { [id]: on };
}

const onOrOff = (on: boolean): string => (on ? 'on' : 'off');

/** The View switches but for "Show all", in their order. */
export function shownSwitches(view: ViewOptions): readonly ShownSwitch[] {
  return SWITCH_IDS.map((id): ShownSwitch => {
    const look = SWITCH_LOOKS[id];
    if (id === 'sightOf') {
      return {
        id,
        ...look,
        on: view.sightOf !== 'off',
        value: SIGHT_CHOICES.find((item) => item.choice === view.sightOf)?.label ?? '',
        pressed: { sightOf: nextSightChoice(view.sightOf) },
      };
    }
    const on = view[id];
    return { id, ...look, on, value: onOrOff(on), pressed: viewTurned(view, id, !on) };
  });
}

/** What the button before the View switches does next to them all. */
export type AllPress = 'show' | 'hide' | 'restore';

/**
 * "Show all": what a press does, and what it changes. The presses go round: all on, all off, and back to what was on
 * before the first of them. What was on is kept when a press is about to change it, and it is forgotten once it is back,
 * so that whatever is switched by hand after that is kept anew.
 */
export function showAllSwitch(view: ViewOptions): {
  readonly does: AllPress;
  readonly pressed: Partial<ViewOptions>;
} {
  const all = (on: boolean): Partial<ViewOptions> =>
    Object.assign({}, ...SWITCH_IDS.map((id) => viewTurned(view, id, on))) as Partial<ViewOptions>;
  const now = Object.fromEntries(SWITCH_IDS.map((id) => [id, view[id]])) as unknown as SwitchValues;
  const { switchesKept } = view;
  const shown = shownSwitches(view).filter((item) => item.on).length;
  if (shown === SWITCH_IDS.length) {
    return { does: 'hide', pressed: { ...all(false), switchesKept: switchesKept ?? now } };
  }
  if (shown > 0) {
    return { does: 'show', pressed: { ...all(true), switchesKept: now } };
  }
  return switchesKept === null
    ? { does: 'show', pressed: all(true) }
    : { does: 'restore', pressed: { ...switchesKept, switchesKept: null } };
}
