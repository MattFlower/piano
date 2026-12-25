import { openDB, type IDBPDatabase } from 'idb';
import type { Take } from '../midi/types';
import { native } from '../native';

/** Where takes live: IndexedDB in the browser, JSON files inside the iPad app. */
export interface TakeStore {
  list(): Promise<Take[]>;
  put(take: Take): Promise<void>;
  delete(id: string): Promise<void>;
}

export class IndexedDbTakeStore implements TakeStore {
  private db: Promise<IDBPDatabase>;

  constructor(name = 'piano-coach') {
    this.db = openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('takes', { keyPath: 'id' }).createIndex('startedAt', 'startedAt');
      },
    });
    // Ask the browser not to evict our data under storage pressure.
    navigator.storage?.persist?.().catch(() => {});
  }

  async list(): Promise<Take[]> {
    const all = (await (await this.db).getAllFromIndex('takes', 'startedAt')) as Take[];
    return all.reverse(); // newest first
  }

  async put(take: Take): Promise<void> {
    await (await this.db).put('takes', take);
  }

  async delete(id: string): Promise<void> {
    await (await this.db).delete('takes', id);
  }
}

/** Takes saved as JSON files in the iPad app's Documents folder (visible in the Files app). */
export class NativeTakeStore implements TakeStore {
  async list(): Promise<Take[]> {
    const all = (await native!.postMessage({ kind: 'store.list' })) as Take[];
    return all.sort((a, b) => b.startedAt - a.startedAt);
  }

  async put(take: Take): Promise<void> {
    // Copy into plain objects: Svelte state proxies can't cross the bridge.
    await native!.postMessage({ kind: 'store.put', take: JSON.parse(JSON.stringify(take)) });
  }

  async delete(id: string): Promise<void> {
    await native!.postMessage({ kind: 'store.delete', id });
  }
}

export function createTakeStore(): TakeStore {
  return native ? new NativeTakeStore() : new IndexedDbTakeStore();
}
