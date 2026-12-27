import { native } from '../native';
import { browserDb } from './db';

/** Small JSON documents by key: IndexedDB in the browser, Documents/Data/<key>.json in the iPad app. */
export interface DocStore {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown): Promise<void>;
}

class IndexedDbDocStore implements DocStore {
  async get<T>(key: string): Promise<T | null> {
    return ((await (await browserDb()).get('docs', key)) as T | undefined) ?? null;
  }

  async put(key: string, value: unknown): Promise<void> {
    await (await browserDb()).put('docs', JSON.parse(JSON.stringify(value)), key);
  }
}

class NativeDocStore implements DocStore {
  async get<T>(key: string): Promise<T | null> {
    return ((await native!.postMessage({ kind: 'data.get', key })) as T | null) ?? null;
  }

  async put(key: string, value: unknown): Promise<void> {
    // Copy into plain objects: Svelte state proxies can't cross the bridge.
    await native!.postMessage({ kind: 'data.put', key, value: JSON.parse(JSON.stringify(value)) });
  }
}

export function createDocStore(): DocStore {
  return native ? new NativeDocStore() : new IndexedDbDocStore();
}
