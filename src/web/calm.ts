/** A value that changes all the time, held still for a while for what is costly to draw or to work out. */
import { useEffect, useRef, useState } from 'react';

/**
 * `value`, or what it was a moment ago while it changes all the time, so that what hangs on it is done once in `every`
 * milliseconds. Another `key` shows at once.
 */
export function useCalm<T>(value: T, key: string, every = 1000): T {
  const [held, setHeld] = useState({ value, key, at: 0 });
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (held.key === key && held.value === value) {
      return undefined;
    }
    const wait = held.key === key ? Math.max(0, held.at + every - performance.now()) : 0;
    const timer = setTimeout(() => {
      setHeld({ value: latest.current, key, at: performance.now() });
    }, wait);
    return () => {
      clearTimeout(timer);
    };
  }, [value, key, held, every]);
  return held.key === key ? held.value : value;
}
