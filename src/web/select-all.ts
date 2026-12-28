/** VIS, Tables, Select all: the checkbox in the header of a column of checkboxes. */
import { useEffect, useRef } from 'react';
import { usePlaceState } from './place.tsx';
import { selectionAmong } from './row-selection.ts';

/**
 * Keeps the selection as `selectionAmong` has it whenever other rows can be selected. Selecting or clearing a row by
 * hand turns Select all off.
 */
export function useSelectAll(options: {
  /** The name under which the place keeps whether it is on; see `usePlaceState`. */
  readonly place: string;
  /** The rows shown that can be selected. */
  readonly selectable: readonly string[];
  readonly selected: readonly string[];
  readonly onChange: (ids: readonly string[]) => void;
}): {
  readonly all: boolean;
  /** Turns it on, which selects every row that can be, or off, which clears the selection. */
  readonly onAll: (on: boolean) => void;
  /** Takes a selection made by hand. */
  readonly onPick: (ids: readonly string[]) => void;
} {
  const [all, setAll] = usePlaceState(options.place, false);
  const latest = useRef(options);
  latest.current = options;
  const key = options.selectable.join(',');
  useEffect(() => {
    const { selectable, selected, onChange } = latest.current;
    const next = selectionAmong(selectable, selected, all);
    if (next.length !== selected.length || next.some((id, at) => selected[at] !== id)) {
      onChange(next);
    }
    // The rows that can be selected are named by their key.
  }, [key, all]);
  return {
    all,
    onAll: (on) => {
      setAll(on);
      options.onChange(on ? options.selectable : []);
    },
    onPick: (ids) => {
      setAll(false);
      options.onChange(ids);
    },
  };
}
