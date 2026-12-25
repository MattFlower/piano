import { openDB, type IDBPDatabase } from 'idb';
import type { Take } from '../midi/types';

/** Where takes live. IndexedDB in the browser; the iPad shell will provide a file-backed version. */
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
