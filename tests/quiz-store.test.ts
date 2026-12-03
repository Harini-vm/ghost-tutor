import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '../src/core/db';
import {
  listQuizResults,
  saveQuizResult,
  summarizeResults,
  type QuizResult,
} from '../src/core/quiz/store';

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

function result(over: Partial<QuizResult> & { id: string }): QuizResult {
  return { discId: 'd1', score: 3, total: 5, mode: 'whisper', completedAt: 1000, ...over };
}

describe('quiz store', () => {
  it('saves a result and lists it back', async () => {
    const r = result({ id: 'a' });
    await saveQuizResult(r);
    expect(await listQuizResults('d1')).toEqual([r]);
  });

  it('returns an empty list for a disc with no results', async () => {
    expect(await listQuizResults('none')).toEqual([]);
  });

  it('lists newest first', async () => {
    await saveQuizResult(result({ id: 'old', completedAt: 100 }));
    await saveQuizResult(result({ id: 'new', completedAt: 300 }));
    await saveQuizResult(result({ id: 'mid', completedAt: 200 }));
    expect((await listQuizResults('d1')).map((r) => r.id)).toEqual(['new', 'mid', 'old']);
  });

  it('keeps results of different discs apart', async () => {
    await saveQuizResult(result({ id: 'a', discId: 'd1' }));
    await saveQuizResult(result({ id: 'b', discId: 'd2' }));
    expect((await listQuizResults('d1')).map((r) => r.id)).toEqual(['a']);
    expect((await listQuizResults('d2')).map((r) => r.id)).toEqual(['b']);
  });

  it('ignores records that fail validation', async () => {
    const good = result({ id: 'good' });
    await saveQuizResult(good);
    const db = await getDb();
    const bad: unknown[] = [
      { id: 'b1', discId: 'd1', score: 'x', total: 5, mode: 'whisper', completedAt: 1 },
      { id: 'b2', discId: 'd1', score: 6, total: 0, mode: 'whisper', completedAt: 1 },
      { id: 'b3', discId: 'd1', score: 1, total: 5, mode: 'other', completedAt: 1 },
      { id: 'b4', discId: 'd1', score: -1, total: 5, mode: 'ghost', completedAt: 1 },
      { id: 'b5', discId: 'd1', score: 1.5, total: 5, mode: 'ghost', completedAt: 1 },
      { id: 'b6', discId: 'd1', score: 1, total: 5, mode: 'ghost' },
    ];
    const store = db.transaction('quizResults', 'readwrite');
    for (const row of bad) await (store.store as unknown as IDBObjectStore).put(row);
    await store.done;
    expect(await listQuizResults('d1')).toEqual([good]);
  });
});

describe('summarizeResults', () => {
  it('reports no best and zero attempts for an empty list', () => {
    expect(summarizeResults([])).toEqual({ best: undefined, attempts: 0 });
  });

  it('picks the highest ratio and counts attempts', () => {
    const list = [
      result({ id: 'a', score: 2, total: 5, completedAt: 1 }),
      result({ id: 'b', score: 4, total: 5, completedAt: 2 }),
      result({ id: 'c', score: 3, total: 5, completedAt: 3 }),
    ];
    const s = summarizeResults(list);
    expect(s.best?.id).toBe('b');
    expect(s.attempts).toBe(3);
  });

  it('compares ratios across different totals', () => {
    const list = [
      result({ id: 'a', score: 3, total: 4, completedAt: 1 }),
      result({ id: 'b', score: 4, total: 5, completedAt: 2 }),
    ];
    expect(summarizeResults(list).best?.id).toBe('b');
  });

  it('gives ties to the most recent result', () => {
    const list = [
      result({ id: 'newer', score: 4, total: 5, completedAt: 9 }),
      result({ id: 'older', score: 4, total: 5, completedAt: 1 }),
    ];
    expect(summarizeResults(list).best?.id).toBe('newer');
  });
});
