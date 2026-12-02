import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import fc from 'fast-check';
import { beforeEach, describe, it, expect } from 'vitest';
import { closeDb } from '../src/core/db';
import { loadHistory, saveTurn, type ChatTurn } from '../src/core/chat';

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

const citationArb = fc.record({
  fileName: fc.string({ minLength: 1 }),
  pageNumber: fc.integer({ min: 1, max: 10000 }),
});

const turnsArb = fc
  .array(
    fc.record({
      question: fc.string(),
      answer: fc.string(),
      citations: fc.array(citationArb, { maxLength: 4 }),
      gap: fc.integer({ min: 1, max: 1000 }),
    }),
    { maxLength: 8 },
  )
  .map((items): ChatTurn[] => {
    let t = 1_000_000;
    return items.map(({ gap, ...rest }, i) => {
      t += gap;
      return { id: `turn-${i}`, discId: 'disc-1', createdAt: t, ...rest };
    });
  });

describe('Chat_Store properties', () => {
  // Feature: seance-chat, Property 6: Chat history round trip
  // **Validates: Requirements 7.1, 7.2, 7.5**
  it('loadHistory returns saved turns unchanged and in order', async () => {
    await fc.assert(
      fc.asyncProperty(turnsArb, async (turns) => {
        await closeDb();
        globalThis.indexedDB = new IDBFactory(); // fresh database per run
        for (const turn of turns) await saveTurn(turn);
        await closeDb(); // force a fresh connection
        expect(await loadHistory('disc-1')).toEqual(turns);
      }),
      { numRuns: 100 },
    );
  });
});
