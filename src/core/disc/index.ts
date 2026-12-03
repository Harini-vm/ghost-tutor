import { getDb } from '../db';
import type { Chunk } from '../ingest';
import type { BM25Index } from '../retrieve';

/** Maximum total size of a Disc's files, in bytes (50 MiB). */
export const DISC_SIZE_LIMIT = 52_428_800;

export interface Disc {
  id: string;
  name: string;
  subject: string;
  files: { name: string; size: number }[];
  /** Bytes, sum of files[].size. */
  totalSize: number;
  /** Epoch ms. */
  createdAt: number;
}

/**
 * Creates and persists an empty Disc. Rejects a blank or whitespace-only
 * name or subject before the database is touched.
 */
export async function createDisc(name: string, subject: string): Promise<Disc> {
  const trimmedName = name.trim();
  const trimmedSubject = subject.trim();
  if (trimmedName.length === 0) throw new Error('Disc name cannot be empty.');
  if (trimmedSubject.length === 0) throw new Error('Disc subject cannot be empty.');

  const disc: Disc = {
    id: crypto.randomUUID(),
    name: trimmedName,
    subject: trimmedSubject,
    files: [],
    totalSize: 0,
    createdAt: Date.now(),
  };
  const db = await getDb();
  await db.add('discs', disc);
  return disc;
}

/**
 * Deletes a Disc with its chunks, BM25 index, chat history and quiz results in one transaction,
 * so a failure leaves everything in place. Deleting a missing disc is a no-op.
 */
export async function deleteDisc(discId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['discs', 'chunks', 'indexes', 'chatHistory', 'quizResults'],
    'readwrite',
  );
  try {
    const chunkIds = await tx.objectStore('chunks').index('discId').getAllKeys(discId);
    const turnIds = await tx.objectStore('chatHistory').index('discId').getAllKeys(discId);
    const resultIds = await tx.objectStore('quizResults').index('discId').getAllKeys(discId);
    await Promise.all([
      tx.objectStore('discs').delete(discId),
      tx.objectStore('indexes').delete(discId),
      ...chunkIds.map((id) => tx.objectStore('chunks').delete(id)),
      ...turnIds.map((id) => tx.objectStore('chatHistory').delete(id)),
      ...resultIds.map((id) => tx.objectStore('quizResults').delete(id)),
    ]);
    await tx.done;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // transaction already finished or aborted
    }
    await tx.done.catch(() => undefined);
    throw err;
  }
}

export async function listDiscs(): Promise<Disc[]> {
  const db = await getDb();
  return db.getAll('discs');
}

export async function getDisc(id: string): Promise<Disc | undefined> {
  const db = await getDb();
  return db.get('discs', id);
}

/** Records file names and sizes on a Disc and updates its total size. */
export async function addFilesMeta(
  discId: string,
  files: { name: string; size: number }[],
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('discs', 'readwrite');
  const disc = await tx.store.get(discId);
  if (!disc) {
    tx.abort();
    throw new Error('That disc no longer exists.');
  }
  const merged = [...disc.files, ...files.map((f) => ({ name: f.name, size: f.size }))];
  await tx.store.put({
    ...disc,
    files: merged,
    totalSize: merged.reduce((sum, f) => sum + f.size, 0),
  });
  await tx.done;
}

/**
 * Writes a Disc's chunks and its BM25 index in a single transaction. If any
 * write fails the whole transaction aborts and previously stored data is unchanged.
 */
export async function commitIngestion(
  discId: string,
  chunks: Chunk[],
  index: BM25Index,
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['discs', 'chunks', 'indexes'], 'readwrite');
  try {
    if (!(await tx.objectStore('discs').get(discId))) {
      throw new Error('That disc no longer exists.');
    }
    const chunkStore = tx.objectStore('chunks');
    await Promise.all(chunks.map((c) => chunkStore.put({ ...c, discId })));
    await tx.objectStore('indexes').put({ ...index, discId });
    await tx.done;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // transaction already finished or aborted
    }
    await tx.done.catch(() => undefined);
    throw err;
  }
}
