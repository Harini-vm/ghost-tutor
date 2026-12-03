import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDb, DB_NAME, DB_VERSION, getDb } from '../src/core/db';

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

const disc = { id: 'd1', name: 'Cells', subject: 'Bio', files: [], totalSize: 0, createdAt: 1 };
const chunk = { id: 'c1', discId: 'd1', fileName: 'n.md', pageNumber: 1, startOffset: 0, text: 'x' };
const index = { discId: 'd1', docs: 1 };
const turn = { id: 't1', discId: 'd1', question: 'q', answer: 'a', citations: [], createdAt: 1 };

describe('database upgrade to version 3', () => {
  it('adds quizResults with a discId index and keeps version 2 rows unchanged', async () => {
    const old = await openDB(DB_NAME, 2, {
      upgrade(db) {
        db.createObjectStore('discs', { keyPath: 'id' });
        db.createObjectStore('chunks', { keyPath: 'id' }).createIndex('discId', 'discId');
        db.createObjectStore('indexes', { keyPath: 'discId' });
        db.createObjectStore('chatHistory', { keyPath: 'id' }).createIndex('discId', 'discId');
      },
    });
    await old.put('discs', disc);
    await old.put('chunks', chunk);
    await old.put('indexes', index);
    await old.put('chatHistory', turn);
    old.close();

    const db = await getDb();
    expect(db.version).toBe(DB_VERSION);
    expect(Array.from(db.objectStoreNames).sort()).toEqual(
      ['chatHistory', 'chunks', 'discs', 'indexes', 'quizResults'],
    );
    const tx = db.transaction('quizResults');
    expect(Array.from(tx.store.indexNames)).toContain('discId');
    expect(tx.store.keyPath).toBe('id');
    await tx.done;

    expect(await db.get('discs', 'd1')).toEqual(disc);
    expect(await db.get('chunks', 'c1')).toEqual(chunk);
    expect(await db.get('indexes', 'd1')).toEqual(index);
    expect(await db.get('chatHistory', 't1')).toEqual(turn);
    expect(await db.getAll('quizResults')).toEqual([]);
  });

  it('creates all five stores on a fresh install', async () => {
    const db = await getDb();
    expect(Array.from(db.objectStoreNames).sort()).toEqual(
      ['chatHistory', 'chunks', 'discs', 'indexes', 'quizResults'],
    );
    const tx = db.transaction(['chunks', 'chatHistory', 'quizResults']);
    for (const name of ['chunks', 'chatHistory', 'quizResults'] as const) {
      expect(Array.from(tx.objectStore(name).indexNames)).toContain('discId');
    }
    await tx.done;
  });
});
