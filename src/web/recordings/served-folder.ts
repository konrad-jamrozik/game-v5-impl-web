/**
 * TREC, Folder: the folder that the local server gives to a game that is started on the computer which holds it, so that
 * the Game designer never has to choose it there; see `scripts/serve-folder.ts`. The server prints the address that it
 * gives the folder at, which starts with "localhost". A published page asks for none, and neither does one at 127.0.0.1,
 * where the browser tests open the game.
 */
import type { Folder } from './folder.ts';

const ADDRESS = '/_folder';
const LOCAL = 'localhost';

const asked = async (address: string, how?: RequestInit): Promise<Response> => {
  const answer = await fetch(address, how);
  if (!answer.ok) {
    throw new Error(`the local server answered ${answer.status}: ${await answer.text()}`);
  }
  return answer;
};

class ServedFolder implements Folder {
  readonly served = true;
  readonly name: string;
  /** The address of what it holds, which ends with a "/". */
  private readonly address: string;
  /** The sizes of its files as it was read last, by their names. */
  private sizes: Readonly<Record<string, number>> = {};

  constructor(name: string, address: string) {
    this.name = name;
    this.address = address;
  }

  mayWrite(): Promise<boolean> {
    return Promise.resolve(true);
  }

  within(name: string): Promise<Folder> {
    return Promise.resolve(new ServedFolder(name, `${this.address}${name}/`));
  }

  async files(): Promise<readonly string[]> {
    this.sizes = (await (await asked(this.address)).json()) as Record<string, number>;
    return Object.keys(this.sizes);
  }

  bytes(name: string): Promise<number> {
    return Promise.resolve(this.sizes[name] ?? 0);
  }

  async read(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const answer = await asked(`${this.address}${name}`);
    return answer.status === 204 ? null : new Uint8Array(await answer.arrayBuffer());
  }

  async write(name: string, content: string | Uint8Array<ArrayBuffer>): Promise<void> {
    await asked(`${this.address}${name}`, { method: 'PUT', body: content });
  }

  async remove(name: string): Promise<void> {
    await asked(`${this.address}${name}`, { method: 'DELETE' });
  }
}

/** The folder that the local server gives; null where there is none, e.g. on the published page. */
export async function servedFolder(): Promise<Folder | null> {
  if ((globalThis.location as Location | undefined)?.hostname !== LOCAL) {
    return null;
  }
  try {
    const told = (await (await asked(ADDRESS)).json()) as { readonly name: string } | null;
    return told === null ? null : new ServedFolder(told.name, `${ADDRESS}/`);
  } catch {
    // Another local server answers with something else.
    return null;
  }
}
