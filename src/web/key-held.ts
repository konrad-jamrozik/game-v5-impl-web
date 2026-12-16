/**
 * Whether the Player holds Ctrl or Alt now, for controls that do something else while it is held, e.g. CSCR, Undo and
 * redo, whose step changes with Ctrl, and CSIM2, View switches, which open their help with Alt. Leaving the window counts
 * as releasing the key, since the key-up then never reaches the page.
 */
import { useEffect, useRef, useState } from 'react';

type HeldKey = 'ctrlKey' | 'altKey';

export const useCtrlHeld = (): boolean => useHeld('ctrlKey');
export const useAltHeld = (): boolean => useHeld('altKey');

function useHeld(key: HeldKey): boolean {
  const [held, setHeld] = useState(false);
  // Only a change of the key renders again: a render on every key or pointer move would race the keys' own handlers,
  // e.g. the U key pressed right after the H key.
  const current = useRef(false);
  useEffect(() => {
    const update = (value: boolean) => {
      if (value !== current.current) {
        current.current = value;
        setHeld(value);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      update(event[key]);
    };
    const onPointer = (event: PointerEvent) => {
      update(event[key]);
    };
    const release = () => {
      update(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('pointermove', onPointer);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('blur', release);
    };
  }, [key]);
  return held;
}
