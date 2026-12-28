/**
 * CSIM2, PoV view, Line of fire: which Voxels of the others the selected Combatant can hit, worked out in the Worker
 * apart from the drawing: one ask at a time, for the newest state, and what shows is the last that it answered.
 */
import { useEffect, useRef, useState } from 'react';
import type { CombatantVoxelsOfFire, TacticalCombatState } from '../../engine/index.ts';
import type { TacticalRunner, VoxelsOfFireRead } from '../combat-v2/tactical-runner.ts';

/** What is asked for: the state, and the Combatant whose Line of fire it is, by the number of the Tactical combat. */
interface Wanted {
  readonly fight: number;
  readonly combatant: string;
  readonly state: TacticalCombatState;
}

export function useVoxelsOfFire(
  runner: { readonly current: TacticalRunner | null },
  /** Null while they are not shown. */
  wanted: Wanted | null,
  onRead: (read: VoxelsOfFireRead) => void,
): readonly CombatantVoxelsOfFire[] | null {
  const [read, setRead] = useState<{
    readonly of: Wanted;
    readonly voxels: readonly CombatantVoxelsOfFire[];
  } | null>(null);
  const newest = useRef<Wanted | null>(null);
  /** The Worker that has not answered yet; another one, in its place, is asked at once. */
  const asked = useRef<TacticalRunner | null>(null);
  const told = useRef(onRead);
  told.current = onRead;
  const [fight, combatant, state] = [wanted?.fight ?? 0, wanted?.combatant ?? null, wanted?.state ?? null];
  useEffect(() => {
    newest.current = combatant === null || state === null ? null : { fight, combatant, state };
    const askNext = (): void => {
      const of = newest.current;
      const made = runner.current;
      if (of === null || made === null || asked.current === made) {
        return;
      }
      asked.current = made;
      newest.current = null;
      void made.voxelsOfFire(of.state, of.combatant).then((result) => {
        if (asked.current !== made) {
          return;
        }
        asked.current = null;
        if (result.ok) {
          told.current(result.value);
          setRead({ of, voxels: result.value.voxels });
        }
        askNext();
      });
    };
    askNext();
  }, [runner, fight, combatant, state]);
  return wanted !== null && read !== null && read.of.fight === fight && read.of.combatant === combatant
    ? read.voxels
    : null;
}
