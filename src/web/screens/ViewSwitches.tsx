/**
 * CSIM and TSIM, Layout, View switches: small buttons, each one symbol, that press what the Combat panel holds, so that
 * what the Map view shows is switched while the Combat panel is hidden. A click with the Alt key held presses nothing
 * and opens the help of the button.
 */
import { useEffect, useRef } from 'react';
import type { ViewOptions } from '../tactical-combat/view-options.ts';
import {
  showAllSwitch,
  shownSwitches,
  type AllPress,
  type SwitchId,
} from '../tactical-combat/view-switches.ts';
import { useAltHeld } from '../key-held.ts';
import { SymbolIcon } from './SymbolIcon.tsx';

/** What a press of "Show all" does next, as its tooltip says it. */
const ALL_TITLES: Readonly<Record<AllPress, string>> = {
  show: 'Show all: turn all the buttons beside this one on',
  hide: 'Hide all: turn all the buttons beside this one off',
  restore: 'Restore: turn on again the buttons beside this one that were on before',
};

/** What the tooltip of each button ends with. */
const HELP_HINT = ' · Alt+click: help';

export function ViewSwitches(props: {
  options: ViewOptions;
  onPress: (change: Partial<ViewOptions>) => void;
  /** Opens the Help dialog: that of one View switch, or, for "Show all", the whole of it. */
  onHelp: (shown: SwitchId | 'all') => void;
}) {
  const { options, onPress, onHelp } = props;
  const row = useRef<HTMLDivElement | null>(null);
  const altHeld = useAltHeld();
  useAltKept(row);
  const showAll = showAllSwitch(options);
  const buttons = [
    {
      id: 'all' as const,
      symbol: showAll.does === 'hide' ? ('eyeClosed' as const) : ('eye' as const),
      on: showAll.does === 'hide',
      title: ALL_TITLES[showAll.does],
      pressed: showAll.pressed,
    },
    ...shownSwitches(options).map((item) => ({
      ...item,
      title: `${item.name}: ${item.value} (${item.key})`,
    })),
  ];
  return (
    <div
      ref={row}
      className={`sim2-switches${altHeld ? ' sim2-switches-help' : ''}`}
      data-testid="sim2-switches"
    >
      {buttons.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`btn btn-plain sim2-switch${item.on ? ' combat-marked' : ''}`}
          data-testid={`sim2-switch-${item.id.replace(/On$/, '').replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`}
          data-sound="select"
          aria-pressed={item.on}
          aria-label={item.title}
          title={`${item.title}${HELP_HINT}`}
          onClick={(event) => {
            event.currentTarget.blur();
            if (event.altKey) {
              onHelp(item.id);
            } else {
              onPress(item.pressed);
            }
          }}
        >
          <SymbolIcon symbol={item.symbol} />
        </button>
      ))}
    </div>
  );
}

/**
 * On Windows, a browser moves the focus to its menu when the Alt key comes up, and the next key goes there. So an Alt
 * key that was held over the buttons is kept from the browser; one that was not is left to it.
 */
function useAltKept(row: { readonly current: HTMLElement | null }): void {
  useEffect(() => {
    let used = false;
    const onPointer = (event: MouseEvent) => {
      if (event.altKey && event.target instanceof Node && row.current?.contains(event.target) === true) {
        used = true;
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Alt') {
        return;
      }
      used ||= row.current?.matches(':hover') === true;
      if (used) {
        event.preventDefault();
      }
      if (event.type === 'keyup') {
        used = false;
      }
    };
    window.addEventListener('pointermove', onPointer, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, [row]);
}
