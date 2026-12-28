/**
 * A database of the browser's IndexedDB whose stores hold values by a text key. The Tactical recordings and the Autopilot
 * runs each have one of their own, beside the Game storage.
 */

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

export class BrowserDatabase<StoreName extends string> {
  private readonly factory: IDBFactory;
  private readonly name: string;
  private readonly stores: readonly StoreName[];
  private database: Promise<IDBDatabase> | null = null;

  constructor(factory: IDBFactory, name: string, stores: readonly StoreName[]) {
    this.factory = factory;
    this.name = name;
    this.stores = stores;
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise((resolve, reject) => {
      const asked = this.factory.open(this.name, 1);
      asked.onupgradeneeded = () => {
        for (const store of this.stores) {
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

  async read(store: StoreName, key: string): Promise<unknown> {
    const database = await this.open();
    return answerOf<unknown>(database.transaction(store, 'readonly').objectStore(store).get(key));
  }

  /** Every value of a store. */
  async all(store: StoreName): Promise<readonly unknown[]> {
    const database = await this.open();
    return answerOf<unknown[]>(database.transaction(store, 'readonly').objectStore(store).getAll());
  }

  /** Changes some stores at once, or, where something fails, none of them. */
  async write(
    stores: readonly StoreName[],
    change: (of: (name: StoreName) => IDBObjectStore) => void,
  ): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(stores, 'readwrite');
    change((name) => transaction.objectStore(name));
    await endOf(transaction);
  }
}
