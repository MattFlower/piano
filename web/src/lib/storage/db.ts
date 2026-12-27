import { openDB, type IDBPDatabase } from 'idb';

let db: Promise<IDBPDatabase> | null = null;

/** The browser's database: takes (v1) and JSON documents such as lesson progress (v2). */
export function browserDb(name = 'piano-coach'): Promise<IDBPDatabase> {
  db ??= openDB(name, 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) db.createObjectStore('takes', { keyPath: 'id' }).createIndex('startedAt', 'startedAt');
      if (oldVersion < 2) db.createObjectStore('docs');
    },
    // Another tab (or a newer version of the app) needs to upgrade: step aside.
    blocking() {
      void db?.then((d) => d.close());
      db = null;
    },
  });
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => {});
  return db;
}
