import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChatTurn } from '../chat';
import type { Disc } from '../disc';
import type { Chunk } from '../ingest';
import type { BM25Index } from '../retrieve';

export const DB_NAME = 'ghost-tutor';
export const DB_VERSION = 2;

export interface GhostTutorDB extends DBSchema {
  discs: { key: string; value: Disc };
  chunks: { key: string; value: Chunk; indexes: { discId: string } };
  indexes: { key: string; value: BM25Index };
  chatHistory: { key: string; value: ChatTurn; indexes: { discId: string } };
}

let dbPromise: Promise<IDBPDatabase<GhostTutorDB>> | undefined;

/** Opens (once) the shared `ghost-tutor` database, creating stores on first use. */
export function getDb(): Promise<IDBPDatabase<GhostTutorDB>> {
  dbPromise ??= openDB<GhostTutorDB>(DB_NAME, DB_VERSION, {
    // Another tab wants to upgrade the database: let it, then load the new version.
    blocking() {
      void closeDb().finally(() => {
        if (typeof location !== 'undefined') location.reload();
      });
    },
    // The browser dropped the connection (for example storage was cleared): reopen on next use.
    terminated() {
      dbPromise = undefined;
    },
    upgrade(db, oldVersion) {
      // Fresh install (0 -> 2): create the version 1 stores first.
      if (oldVersion < 1) {
        db.createObjectStore('discs', { keyPath: 'id' });
        const chunks = db.createObjectStore('chunks', { keyPath: 'id' });
        chunks.createIndex('discId', 'discId');
        db.createObjectStore('indexes', { keyPath: 'discId' });
      }
      // 0 -> 2 and 1 -> 2: add chatHistory only if missing; existing stores are untouched.
      if (oldVersion < 2 && !db.objectStoreNames.contains('chatHistory')) {
        const history = db.createObjectStore('chatHistory', { keyPath: 'id' });
        history.createIndex('discId', 'discId');
      }
    },
  }).catch((err: unknown) => {
    dbPromise = undefined; // allow a retry after a failed open
    throw err;
  });
  return dbPromise;
}

/** Closes the cached connection (used by tests to delete the database). */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const pending = dbPromise;
  dbPromise = undefined;
  (await pending).close();
}
