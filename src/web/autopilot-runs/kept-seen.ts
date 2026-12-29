/**
 * ASIM, Keeping: where the files of `seen-file.ts` lie, which hold the Combats of each run and of each What-if from
 * beginning to end. They take nearly all the room, so each lies in one place only: in the folder, or in the browser's
 * IndexedDB as long as the browser lets the game write into no folder. `kept-runs.ts` calls all of this, one step after
 * the other.
 */
import {
  isSeenFile,
  seenFileName,
  seenFileOf,
  seenInFile,
  seenToDrop,
  type SeenParts,
} from '../../simulators/runs/seen-file.ts';
import { BrowserDatabase } from '../browser-database.ts';
import type { Folder } from '../recordings/folder.ts';

interface Size {
  readonly name: string;
  readonly bytes: number;
}

const database = new BrowserDatabase(indexedDB, 'game-v5-seen-combats', ['files', 'sizes']);

/** How large each of these files is, wherever it lies, by its name. */
const sizes = new Map<string, number>();

/** How much room the Combats of a run or of a What-if take, in bytes. */
export const seenBytes = (id: string): number => sizes.get(seenFileName(id)) ?? 0;

const putHere = (name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> =>
  database.write(['files', 'sizes'], (of) => {
    of('files').put(bytes, name);
    of('sizes').put({ name, bytes: bytes.length } satisfies Size, name);
  });

const dropHere = (names: readonly string[]): Promise<void> =>
  database.write(['files', 'sizes'], (of) => {
    for (const name of names) {
      of('files').delete(name);
      of('sizes').delete(name);
    }
  });

async function readHere(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const bytes = await database.read('files', name);
  return bytes instanceof Uint8Array ? (bytes as Uint8Array<ArrayBuffer>) : null;
}

/** Keeps what was seen of the Combats of a run or of a What-if. Where the folder fails, the browser keeps it. */
export async function putSeen(folder: Folder | null, id: string, parts: SeenParts): Promise<void> {
  const name = seenFileName(id);
  const bytes = seenFileOf(parts);
  sizes.set(name, bytes.length);
  if (folder === null) {
    await putHere(name, bytes);
    return;
  }
  try {
    await folder.write(name, bytes);
  } catch (error) {
    await putHere(name, bytes);
    throw error;
  }
}

/** Learns which of these files there are, and brings those that lie in the browser into the folder. */
export async function meetSeen(folder: Folder | null): Promise<void> {
  sizes.clear();
  for (const { name, bytes } of (await database.all('sizes')) as readonly Size[]) {
    sizes.set(name, bytes);
    const held = folder === null ? null : await readHere(name);
    if (folder !== null && held !== null) {
      await folder.write(name, held);
      await dropHere([name]);
    }
  }
  for (const name of (await folder?.files()) ?? []) {
    if (folder !== null && isSeenFile(name) && !sizes.has(name)) {
      sizes.set(name, await folder.bytes(name));
    }
  }
}

/** What was seen of one Combat; null where it is not kept, or no longer. */
export async function readSeen(
  folder: Folder | null,
  id: string,
  combat: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const name = seenFileName(id);
  const file = (await folder?.read(name)) ?? (await readHere(name));
  return file === null ? null : seenInFile(file, combat);
}

export async function dropSeen(folder: Folder | null, names: readonly string[]): Promise<void> {
  if (names.length > 0) {
    await dropHere(names);
  }
  for (const name of names) {
    sizes.delete(name);
    await folder?.remove(name);
  }
}

/** Has those of the oldest runs make room for the newer ones, once all of them take too much. */
export const makeRoom = (folder: Folder | null): Promise<void> =>
  dropSeen(folder, seenToDrop([...sizes].map(([name, bytes]) => ({ name, bytes }))));
