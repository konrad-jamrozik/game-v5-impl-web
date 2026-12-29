/**
 * CSIM and MSCR: what the Worker works out of the newest state apart from the drawing, so that e.g. the Line of sight of
 * a side of a hundred Combatants holds up no frame: one ask at a time, for what is wanted last, and what shows is the
 * last that it answered.
 */
import { useEffect, useRef, useState } from 'react';
import type { Result } from '../../../engine/index.ts';
import { inWorker } from '../../tactical-combat/frame-profile.ts';
import type { ExposuresRead, TacticalRunner } from '../../tactical-combat/tactical-runner.ts';

export function useWorkedOut<Wanted, Read extends Pick<ExposuresRead, 'milliseconds' | 'probes'>>(
  runner: { readonly current: TacticalRunner | null },
  /** What is wanted now, one object until something of it changes; null while nothing is. */
  wanted: Wanted | null,
  ask: (by: TacticalRunner, wanted: Wanted) => Promise<Result<Read>>,
): { readonly of: Wanted; readonly read: Read } | null {
  const [last, setLast] = useState<{ readonly of: Wanted; readonly read: Read } | null>(null);
  const newest = useRef<Wanted | null>(null);
  /** The Worker that has not answered yet; another one, in its place, is asked at once. */
  const asked = useRef<TacticalRunner | null>(null);
  useEffect(() => {
    newest.current = wanted;
    const askNext = (): void => {
      const of = newest.current;
      const by = runner.current;
      if (of === null || by === null || asked.current === by) {
        return;
      }
      asked.current = by;
      newest.current = null;
      void ask(by, of).then((result) => {
        if (asked.current !== by) {
          return;
        }
        asked.current = null;
        if (result.ok) {
          inWorker(result.value.milliseconds, result.value.probes);
          setLast({ of, read: result.value });
        }
        askNext();
      });
    };
    askNext();
  }, [runner, wanted, ask]);
  return last;
}
