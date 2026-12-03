import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { saveTurn } from '../src/core/chat';
import { closeDb, getDb } from '../src/core/db';
import { commitIngestion, createDisc, deleteDisc, listDiscs } from '../src/core/disc';
import type { Chunk } from '../src/core/ingest';
import { listQuizResults, saveQuizResult, type QuizResult } from '../src/core/quiz/store';
import { build } from '../src/core/retrieve';

function quizResult(id: string, discId: string): QuizResult {
  return { id, discId, score: 3, total: 5, mode: 'whisper', completedAt: 1 };
}

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

async function seedDisc(name: string): Promise<string> {
  const disc = await createDisc(name, 'Biology');
  const chunks: Chunk[] = [1, 2].map((n) => ({
    id: `${disc.id}-${n}`,
    discId: disc.id,
    fileName: 'notes.md',
    pageNumber: 1,
    startOffset: 0,
    text: `Cells make energy ${n}.`,
  }));
  await commitIngestion(disc.id, chunks, build(disc.id, chunks));
  await saveTurn({
    id: `${disc.id}-t`,
    discId: disc.id,
    question: 'What makes energy?',
    answer: 'Cells.',
    citations: [],
    createdAt: 1,
  });
  return disc.id;
}

async function countsFor(discId: string) {
  const db = await getDb();
  return {
    disc: await db.get('discs', discId),
    chunks: await db.getAllFromIndex('chunks', 'discId', discId),
    index: await db.get('indexes', discId),
    history: await db.getAllFromIndex('chatHistory', 'discId', discId),
  };
}

describe('deleteDisc', () => {
  it('removes the disc, its chunks, its index and its chat history', async () => {
    const id = await seedDisc('Cells');
    expect((await countsFor(id)).chunks).toHaveLength(2);

    await deleteDisc(id);

    const after = await countsFor(id);
    expect(after.disc).toBeUndefined();
    expect(after.chunks).toEqual([]);
    expect(after.index).toBeUndefined();
    expect(after.history).toEqual([]);
    expect(await listDiscs()).toEqual([]);
  });

  it('leaves other discs untouched', async () => {
    const doomed = await seedDisc('Doomed');
    const kept = await seedDisc('Kept');

    await deleteDisc(doomed);

    const after = await countsFor(kept);
    expect(after.disc?.name).toBe('Kept');
    expect(after.chunks).toHaveLength(2);
    expect(after.index?.discId).toBe(kept);
    expect(after.history).toHaveLength(1);
    expect((await listDiscs()).map((d) => d.id)).toEqual([kept]);
  });

  it('removes the disc quiz results and keeps other discs quiz results', async () => {
    const doomed = await seedDisc('Doomed');
    const kept = await seedDisc('Kept');
    await saveQuizResult(quizResult('r1', doomed));
    await saveQuizResult(quizResult('r2', doomed));
    await saveQuizResult(quizResult('r3', kept));

    await deleteDisc(doomed);

    expect(await listQuizResults(doomed)).toEqual([]);
    expect((await listQuizResults(kept)).map((r) => r.id)).toEqual(['r3']);
  });

  it('leaves everything in place when deletion fails part-way', async () => {
    const id = await seedDisc('Cells');
    await saveQuizResult(quizResult('r1', id));

    // Abort the transaction when the quizResults delete is issued, after the other deletes.
    const proto = IDBObjectStore.prototype;
    const original = proto.delete;
    proto.delete = function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
      const request = original.call(this, key);
      if (this.name === 'quizResults') this.transaction.abort();
      return request;
    };
    try {
      await expect(deleteDisc(id)).rejects.toThrow();
    } finally {
      proto.delete = original;
    }

    const after = await countsFor(id);
    expect(after.disc?.id).toBe(id);
    expect(after.chunks).toHaveLength(2);
    expect(after.index?.discId).toBe(id);
    expect(after.history).toHaveLength(1);
    expect((await listQuizResults(id)).map((r) => r.id)).toEqual(['r1']);
  });

  it('does nothing and does not throw for a disc that does not exist', async () => {
    const kept = await seedDisc('Kept');
    await expect(deleteDisc('missing')).resolves.toBeUndefined();
    expect((await countsFor(kept)).chunks).toHaveLength(2);
  });
});
