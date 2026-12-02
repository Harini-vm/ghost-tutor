import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { build, deserialize, search, serialize, tokenize } from '../src/core/retrieve';
import type { Chunk } from '../src/core/ingest';

// Mix of arbitrary strings and word-like text so tokens are frequently non-empty.
const textArb = fc.oneof(
  fc.string({ minLength: 1, maxLength: 80 }),
  fc
    .array(fc.string({ minLength: 1, maxLength: 10 }), { minLength: 1, maxLength: 12 })
    .map((words) => words.join(' ')),
);

const textsArb = fc.array(textArb, { minLength: 1, maxLength: 10 });

describe('BM25 properties', () => {
  // Feature: insert-disc, Property 4: BM25 search finds a containing chunk
  it('Property 4: searching for a term from a chunk returns that chunk with score > 0', () => {
    // **Validates: Requirements 5.3**
    fc.assert(
      fc.property(
        textsArb,
        fc.nat(),
        fc.nat(),
        (texts, chunkPick, termPick) => {
          const chunks: Chunk[] = texts.map((text, i) => ({
            id: `chunk-${i}`,
            discId: 'disc-1',
            fileName: 'f.md',
            pageNumber: 1,
            startOffset: 0,
            text,
          }));
          const candidates = chunks.filter((c) => tokenize(c.text).length > 0);
          fc.pre(candidates.length > 0);

          const target = candidates[chunkPick % candidates.length]!;
          const tokens = tokenize(target.text);
          const term = tokens[termPick % tokens.length]!;

          const index = build('disc-1', chunks);
          const results = search(index, term);
          const hit = results.find((r) => r.chunkId === target.id);
          expect(hit).toBeDefined();
          expect(hit!.score).toBeGreaterThan(0);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: insert-disc, Property 5: BM25 index serialization round trip
  it('Property 5: deserialize(serialize(index)) returns identical search results', () => {
    // **Validates: Requirements 5.5**
    fc.assert(
      fc.property(
        textsArb,
        fc.string({ maxLength: 40 }),
        fc.nat(),
        fc.nat(),
        (texts, arbitraryQuery, chunkPick, termPick) => {
          const chunks: Chunk[] = texts.map((text, i) => ({
            id: `chunk-${i}`,
            discId: 'disc-1',
            fileName: 'f.md',
            pageNumber: 1,
            startOffset: 0,
            text,
          }));
          const original = build('disc-1', chunks);
          const restored = deserialize(serialize(original));

          // Maps stay prototype-safe after the round trip.
          expect(Object.getPrototypeOf(restored.docFrequency)).toBeNull();
          for (const d of restored.docs) {
            expect(Object.getPrototypeOf(d.termFrequencies)).toBeNull();
          }

          const queries = [arbitraryQuery, '__proto__', 'constructor'];
          const withTokens = chunks.filter((c) => tokenize(c.text).length > 0);
          if (withTokens.length > 0) {
            const tokens = tokenize(withTokens[chunkPick % withTokens.length]!.text);
            queries.push(tokens[termPick % tokens.length]!);
            queries.push(tokens.join(' '));
          }

          for (const q of queries) {
            expect(search(restored, q)).toEqual(search(original, q));
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
