import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Disc } from '../disc';
import type { Chunk } from '../ingest';
import type { BM25Index } from '../retrieve';

export const DB_NAME = 'ghost-tutor';
export const DB_VERSION = 1;

export interface GhostTutorDB extends DBSchema {
  discs: { key: string; value: Disc };
  chunks: { key: string; value: Chunk; indexes: { discId: string } };
  indexes: { key: string; value: BM25Index };
}

let dbPromise: Promise<IDBPDatabase<GhostTutorDB>> | undefined;

/** Opens (once) the shared `ghost-tutor` database, creating stores on first use. */
export function getDb(): Promise<IDBPDatabase<GhostTutorDB>> {
  dbPromise ??= openDB<GhostTutorDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('discs', { keyPath: 'id' });
      const chunks = db.createObjectStore('chunks', { keyPath: 'id' });
      chunks.createIndex('discId', 'discId');
      db.createObjectStore('indexes', { keyPath: 'discId' });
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
