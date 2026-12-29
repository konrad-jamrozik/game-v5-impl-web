/**
 * TREC, Folder: the folder on the computer of the Game designer into which the game writes whatever is played for them. A
 * page may write only into one that the user chose, by the File System Access API, which Chrome and Edge have. It is asked
 * for once; whether the browser lets the game write into it without asking again is for the browser to say. The folder
 * that `served-folder.ts` gives needs none of that.
 */

/** A folder, however the game comes by it. */
export interface Folder {
  readonly name: string;
  /** Whether the local server gave it, so that nobody chose it. */
  readonly served: boolean;
  /** Whether the game may write into it now; with `asking`, which only a press may, the browser may ask the user. */
  mayWrite(asking: boolean): Promise<boolean>;
  /** The folder in it with a name, which is made where there is none. */
  within(name: string): Promise<Folder>;
  /** The names of everything in it. */
  files(): Promise<readonly string[]>;
  /** How large one of these files is. */
  bytes(name: string): Promise<number>;
  /** What a file holds; null where there is no such file. */
  read(name: string): Promise<Uint8Array<ArrayBuffer> | null>;
  write(name: string, content: string | Uint8Array<ArrayBuffer>): Promise<void>;
  /** Removes a file that the game wrote; one that is gone already is no failure. */
  remove(name: string): Promise<void>;
}

/** What the game uses of the handle of a folder; the types of TypeScript lack how permission is asked for. */
interface FolderHandle {
  readonly name: string;
  queryPermission(asked: { readonly mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(asked: { readonly mode: 'readwrite' }): Promise<PermissionState>;
  getFileHandle(name: string, options?: { readonly create: true }): Promise<FileSystemFileHandle>;
  getDirectoryHandle(name: string, options: { readonly create: true }): Promise<FolderHandle>;
  keys(): AsyncIterable<string>;
  removeEntry(name: string): Promise<void>;
}

type Picker = (asked: { readonly id: string; readonly mode: 'readwrite' }) => Promise<FolderHandle>;

const WRITING = { mode: 'readwrite' } as const;

const isNotThere = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'NotFoundError';

/** A folder that the user chose. */
class ChosenFolder implements Folder {
  readonly served = false;
  /** What the browser keeps of it, by which it is known again. */
  readonly handle: FolderHandle;

  constructor(handle: FolderHandle) {
    this.handle = handle;
  }

  get name(): string {
    return this.handle.name;
  }

  async mayWrite(asking: boolean): Promise<boolean> {
    const now = await this.handle.queryPermission(WRITING);
    return now === 'granted' || (asking && (await this.handle.requestPermission(WRITING)) === 'granted');
  }

  async within(name: string): Promise<Folder> {
    return new ChosenFolder(await this.handle.getDirectoryHandle(name, { create: true }));
  }

  async files(): Promise<readonly string[]> {
    const names: string[] = [];
    for await (const name of this.handle.keys()) {
      names.push(name);
    }
    return names;
  }

  async bytes(name: string): Promise<number> {
    return (await (await this.handle.getFileHandle(name)).getFile()).size;
  }

  async read(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
    try {
      const file = await (await this.handle.getFileHandle(name)).getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (isNotThere(error)) {
        return null;
      }
      throw error;
    }
  }

  async write(name: string, content: string | Uint8Array<ArrayBuffer>): Promise<void> {
    const file = await this.handle.getFileHandle(name, { create: true });
    const writing = await file.createWritable();
    await writing.write(content);
    await writing.close();
  }

  async remove(name: string): Promise<void> {
    try {
      await this.handle.removeEntry(name);
    } catch (error) {
      if (!isNotThere(error)) {
        throw error;
      }
    }
  }
}

const picker = (): Picker | null =>
  (globalThis as { readonly showDirectoryPicker?: Picker }).showDirectoryPicker ?? null;

/** Whether the browser lets a page write into a folder. */
export const foldersOffered = (): boolean => picker() !== null;

/** Has the user choose a folder; null where they chose none. Only a press of a button may ask for it. */
export async function chosenFolder(): Promise<ChosenFolder | null> {
  const choose = picker();
  if (choose === null) {
    return null;
  }
  try {
    return new ChosenFolder(await choose.call(globalThis, { id: 'tactical-recordings', ...WRITING }));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }
    throw error;
  }
}

/** The folder by the handle that the browser kept of it, or null where it kept none. */
export const folderOf = (value: unknown): Folder | null =>
  typeof value === 'object' && value !== null && 'queryPermission' in value
    ? new ChosenFolder(value as FolderHandle)
    : null;
