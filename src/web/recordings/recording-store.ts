/**
 * TREC, What is recorded: the Tactical recordings in the browser's IndexedDB, in a database of their own beside the
 * Game storage: each with what the list tells of it, and apart from it what was seen of it, which is larger and read
 * only where somebody watches it.
 */
import type { TacticalRecording } from './recording.ts';

/** TREC, What is recorded: so many of the newest Tactical recordings are kept, and every one that has a Flag. */
export const RECORDINGS_KEPT = 50;

const STORES = ['recordings', 'seen', 'settings'] as const;
type StoreName = (typeof STORES)[number];

const answerOf = <T>(asked: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    asked.onsuccess = () => {
      resolve(asked.result);
    };
    asked.onerror = () => {
      reject(asked.error ?? new Error('The browser did not answer.'));
    };
  });

const endOf = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    const fail = () => {
      reject(transaction.error ?? new Error('The browser did not store it.'));
    };
    transaction.onerror = fail;
    transaction.onabort = fail;
  });

/** The newest first. */
export const newestFirst = (list: readonly TacticalRecording[]): readonly TacticalRecording[] =>
  [...list].sort((a, b) => b.begun.localeCompare(a.begun) || b.id.localeCompare(a.id));

/** Those of the Tactical recordings that are kept. */
export const keptOf = (list: readonly TacticalRecording[]): readonly TacticalRecording[] =>
  newestFirst(list).filter(({ flags }, place) => place < RECORDINGS_KEPT || flags.length > 0);

export class RecordingStore {
  private readonly factory: IDBFactory;
  private readonly name: string;
  private database: Promise<IDBDatabase> | null = null;

  constructor(factory: IDBFactory, name = 'game-v5-tactical-recordings') {
    this.factory = factory;
    this.name = name;
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise((resolve, reject) => {
      const asked = this.factory.open(this.name, 1);
      asked.onupgradeneeded = () => {
        for (const store of STORES) {
          asked.result.createObjectStore(store);
        }
      };
      asked.onsuccess = () => {
        resolve(asked.result);
      };
      asked.onerror = () => {
        this.database = null;
        reject(asked.error ?? new Error('The browser did not open its storage.'));
      };
    });
    return this.database;
  }

  private async read(store: StoreName, key: string): Promise<unknown> {
    const database = await this.open();
    return answerOf<unknown>(database.transaction(store, 'readonly').objectStore(store).get(key));
  }

  private async write(
    stores: readonly StoreName[],
    change: (of: (name: StoreName) => IDBObjectStore) => void,
  ) {
    const database = await this.open();
    const transaction = database.transaction(stores, 'readwrite');
    change((name) => transaction.objectStore(name));
    await endOf(transaction);
  }

  /** Every Tactical recording that is kept, the newest first. */
  async all(): Promise<readonly TacticalRecording[]> {
    const database = await this.open();
    const list = await answerOf(
      database.transaction('recordings', 'readonly').objectStore('recordings').getAll(),
    );
    return newestFirst(list as TacticalRecording[]);
  }

  /** Keeps a Tactical recording in place of the one with its identifier. */
  keep(recording: TacticalRecording): Promise<void> {
    return this.write(['recordings'], (of) => of('recordings').put(recording, recording.id));
  }

  /** Lets go of Tactical recordings, with what was seen of them. */
  drop(ids: readonly string[]): Promise<void> {
    return this.write(['recordings', 'seen'], (of) => {
      for (const id of ids) {
        of('recordings').delete(id);
        of('seen').delete(id);
      }
    });
  }

  /** What was seen of the Tactical recording with an identifier, as `packed` made it; null where none is kept. */
  async seen(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const kept = await this.read('seen', id);
    return kept instanceof Uint8Array ? (kept as Uint8Array<ArrayBuffer>) : null;
  }

  /** Keeps what was seen of a Tactical recording together with what else holds of it once that is known. */
  keepSeen(recording: TacticalRecording, seen: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.write(['recordings', 'seen'], (of) => {
      of('recordings').put(recording, recording.id);
      of('seen').put(seen, recording.id);
    });
  }

  /** What is kept beside the Tactical recordings, e.g. the folder they are written into. */
  setting(name: string): Promise<unknown> {
    return this.read('settings', name);
  }

  keepSetting(name: string, value: unknown): Promise<void> {
    return this.write(['settings'], (of) => of('settings').put(value, name));
  }
}
