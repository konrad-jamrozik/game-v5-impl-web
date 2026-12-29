/**
 * ASIM, Watching a Combat: what was seen of a Combat of an Autopilot run or of a What-if, by the name that the Combat has.
 * It is held here while the run goes on, or until the What-if is persisted, and read from where `kept-runs.ts` keeps it
 * after that.
 */
import { namedByText } from '../../simulators/runs/addresses.ts';
import type { SeenParts } from '../../simulators/runs/seen-file.ts';
import { keptSeen } from './kept-runs.ts';

const NOTHING: SeenParts = new Map();

/** By the identifier of the run or of the What-if, and by what each Combat is called there. */
const held = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>();

export function holdSeen(id: string, combat: string, seen: Uint8Array<ArrayBuffer>): void {
  const own = held.get(id) ?? new Map<string, Uint8Array<ArrayBuffer>>();
  held.set(id, own.set(combat, seen));
}

export const heldSeen = (id: string): SeenParts => held.get(id) ?? NOTHING;

export const letGoOfSeen = (id: string): void => {
  held.delete(id);
};

/** By its whole name, e.g. "20261228-212400-k3f9-7/12"; null where it is not held any more, or never was. */
export async function seenOfCombat(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const { id, combat } = namedByText(name);
  return combat === null ? null : (held.get(id)?.get(combat) ?? (await keptSeen(id, combat)));
}
