/**
 * TREC, Folder: the folder on the computer of the Game designer into which the game writes the Tactical recordings, by the
 * File System Access API, which Chrome and Edge have. It is asked for once; whether the browser lets the game write into it
 * without asking again is for the browser to say.
 */

/** What the game uses of the handle of a folder; the types of TypeScript lack how permission is asked for. */
export interface Folder {
  readonly name: string;
  queryPermission(asked: { readonly mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(asked: { readonly mode: 'readwrite' }): Promise<PermissionState>;
  getFileHandle(name: string, options?: { readonly create: true }): Promise<FileSystemFileHandle>;
  getDirectoryHandle(name: string, options: { readonly create: true }): Promise<Folder>;
  keys(): AsyncIterable<string>;
  removeEntry(name: string): Promise<void>;
}

type Picker = (asked: { readonly id: string; readonly mode: 'readwrite' }) => Promise<Folder>;

const WRITING = { mode: 'readwrite' } as const;

const picker = (): Picker | null =>
  (globalThis as { readonly showDirectoryPicker?: Picker }).showDirectoryPicker ?? null;

/** Whether the browser lets a page write into a folder. */
export const foldersOffered = (): boolean => picker() !== null;

/** Has the user choose a folder; null where they chose none. Only a press of a button may ask for it. */
export async function chosenFolder(): Promise<Folder | null> {
  const choose = picker();
  if (choose === null) {
    return null;
  }
  try {
    return await choose.call(globalThis, { id: 'tactical-recordings', ...WRITING });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }
    throw error;
  }
}

/** The folder that a kept value is, or null. */
export const folderOf = (value: unknown): Folder | null =>
  typeof value === 'object' && value !== null && 'queryPermission' in value ? (value as Folder) : null;

/** Whether the game may write into a folder now; with `asking`, which only a press may, the browser may ask the user. */
export async function mayWrite(folder: Folder, asking: boolean): Promise<boolean> {
  const now = await folder.queryPermission(WRITING);
  return now === 'granted' || (asking && (await folder.requestPermission(WRITING)) === 'granted');
}

export async function writeInto(
  folder: Folder,
  name: string,
  content: string | Uint8Array<ArrayBuffer>,
): Promise<void> {
  const file = await folder.getFileHandle(name, { create: true });
  const writing = await file.createWritable();
  await writing.write(content);
  await writing.close();
}

/** The names of everything in a folder. */
export async function filesIn(folder: Folder): Promise<readonly string[]> {
  const names: string[] = [];
  for await (const name of folder.keys()) {
    names.push(name);
  }
  return names;
}

export async function readFrom(folder: Folder, name: string): Promise<Uint8Array<ArrayBuffer>> {
  const file = await (await folder.getFileHandle(name)).getFile();
  return new Uint8Array(await file.arrayBuffer());
}

/** Removes a file that the game wrote; one that is gone already is no failure. */
export async function removeFrom(folder: Folder, name: string): Promise<void> {
  try {
    await folder.removeEntry(name);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
      throw error;
    }
  }
}
