/** A choice of the Player that a screen keeps for the Session, whichever view is shown meanwhile. */
import { useState } from 'react';

const kept = new Map<string, unknown>();

/** `useState` whose value outlives the screen; `name` is unique to the choice, e.g. "agentGrid.shade". */
export function useSessionValue<T>(name: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(name) ? (kept.get(name) as T) : initial));
  return [
    value,
    (next) => {
      kept.set(name, next);
      setValue(next);
    },
  ];
}
