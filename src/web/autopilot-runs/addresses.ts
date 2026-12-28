/**
 * ASIM, Names and addresses: how an Autopilot run, a What-if, and one Combat of either is named, by which the Game
 * designer tells somebody else, e.g. an LLM, which one they mean, and the address at which the game opens it. The names
 * stand after the "#" of an address, which a browser never sends to the server. Nothing here reads a browser.
 */
import { shortRunId } from './run.ts';

/** The key of an address's query that opens the game at the Autopilot simulator. */
export const AUTOPILOT_SIMULATOR_QUERY = 'autopilot-simulator';

/** Whether `search`, the query of an address with its question mark, opens the game at the Autopilot simulator. */
export const opensAtAutopilotSimulator = (search: string): boolean =>
  new URLSearchParams(search).has(AUTOPILOT_SIMULATOR_QUERY);

/** What a name or an address names. */
export interface Named {
  readonly kind: 'run' | 'whatIf';
  /** The identifier of the run or of the What-if, or its last letters. */
  readonly id: string;
  /** One of its Combats: its number in the run, or what it is called in the What-if, e.g. "T7"; null for the whole. */
  readonly combat: string | null;
}

/** Whether an identifier is the one that is named: by the whole of it, or by its last letters. */
export const isNamed = (id: string, { id: name }: Pick<Named, 'id'>): boolean =>
  id === name || shortRunId(id) === name.toLowerCase();

/** What was named, for a message that it was not found: the short name of a whole identifier, and else as it was given. */
export const nameGiven = ({ id }: Pick<Named, 'id'>): string =>
  /^\d{8}-\d{6}-/.test(id) ? shortRunId(id) : id;

/** The short name, e.g. "k3f9-7" for a run, "k3f9-7/12" for its twelfth Combat, and "p2w8/T7" for one of a What-if. */
export const shortNameOf = ({ id, combat }: Pick<Named, 'id' | 'combat'>): string =>
  combat === null ? shortRunId(id) : `${shortRunId(id)}/${combat}`;

const KEYS: Readonly<Record<Named['kind'], string>> = { run: 'run', whatIf: 'what-if' };

/** The end of the address at which the game opens what is named. */
export function addressOf({ kind, id, combat }: Named): string {
  const named = new URLSearchParams({ [KEYS[kind]]: id, ...(combat === null ? {} : { combat }) });
  return `?${AUTOPILOT_SIMULATOR_QUERY}#${named.toString()}`;
}

/** What the part of an address after its "#" names; null where it names nothing of the Autopilot simulator. */
export function namedByAddress(hash: string): Named | null {
  const held = new URLSearchParams(hash.replace(/^#/, ''));
  for (const kind of ['run', 'whatIf'] as const) {
    const id = held.get(KEYS[kind]);
    if (id !== null) {
      return { kind, id, combat: held.get('combat') };
    }
  }
  return null;
}

/** What a short name or a whole identifier names: a run has the number of its place after a "-", and a What-if has none. */
export function namedByText(text: string): Named {
  const [id = '', combat] = text.trim().split('/');
  const isRun = /^(\d{8}-\d{6}-)?[0-9a-z]{4}-\d+$/i.test(id);
  return { kind: isRun ? 'run' : 'whatIf', id, combat: combat ?? null };
}
