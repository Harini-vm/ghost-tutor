import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { build, retrieve, shouldAnswer, queryTerms, dedupeCitations, STOPWORDS, SCORE_THRESHOLD, TOP_K, termsMatch, type RetrievedChunk } from '../src/core/retrieve';
import type { Chunk } from '../src/core/ingest';

// Small vocabulary so questions frequently match chunks (many hits > TOP_K).
const wordArb = fc.constantFrom('ghost', 'tutor', 'disc', 'memory', 'cache', 'page', 'index', 'query', 'the', 'of');
const textArb = fc.oneof(
  fc.array(wordArb, { minLength: 1, maxLength: 15 }).map((w) => w.join(' ')),
  fc.string({ minLength: 1, maxLength: 60 }),
);
const questionArb = fc.oneof(
  fc.array(wordArb, { minLength: 0, maxLength: 5 }).map((w) => w.join(' ')),
  fc.string({ maxLength: 40 }),
);

const chunkSetArb = fc
  .array(
    fc.record({
      fileName: fc.constantFrom('a.pdf', 'b.md', 'c.txt'),
      pageNumber: fc.integer({ min: 1, max: 50 }),
      text: textArb,
    }),
    { minLength: 0, maxLength: 20 },
  )
  .map((items): Chunk[] =>
    items.map((it, i) => ({
      id: `chunk-${i}`,
      discId: 'disc-1',
      fileName: it.fileName,
      pageNumber: it.pageNumber,
      startOffset: 0,
      text: it.text,
    })),
  );

describe('retrieve properties', () => {
  // Feature: seance-chat, Property 1: Retrieval invariants
  it('Property 1: returns at most TOP_K chunks, non-increasing scores, all from the disc', () => {
    // **Validates: Requirements 1.1, 1.2, 1.3, 1.4**
    fc.assert(
      fc.property(chunkSetArb, questionArb, (chunks, question) => {
        const index = build('disc-1', chunks);
        const chunksById = new Map(chunks.map((c) => [c.id, c]));
        const results = retrieve(index, question, chunksById);

        expect(results.length).toBeLessThanOrEqual(TOP_K);
        for (let i = 1; i < results.length; i++) {
          expect(results[i]!.score).toBeLessThanOrEqual(results[i - 1]!.score);
        }
        for (const r of results) {
          const original = chunksById.get(r.chunkId);
          expect(original).toBeDefined();
          expect(r.fileName).toBe(original!.fileName);
          expect(r.pageNumber).toBe(original!.pageNumber);
          expect(r.text).toBe(original!.text);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('grounding gate properties', () => {
  const termArb = fc.constantFrom('ghost', 'tutor', 'disc', 'memory', 'cache', 'page', 'index', 'query');
  // Noise includes inflections of terms (they count as covered via termsMatch) and unrelated words.
  const noiseArb = fc.constantFrom('ghosts', 'discs', 'xyz', 'foo', 'bar', 'pages', 'indexing', 'zzz');

  // Feature: seance-chat, Property 2: Grounding gate matches the documented formula
  it('Property 2: shouldAnswer is false iff no terms, under-half coverage, or topScore <= threshold', () => {
    // **Validates: Requirements 2.3a, 2.4**
    fc.assert(
      fc.property(
        fc.array(termArb, { minLength: 0, maxLength: 6 }),
        fc.array(
          fc.array(fc.oneof(termArb, noiseArb), { minLength: 0, maxLength: 8 }),
          { minLength: 0, maxLength: 5 },
        ),
        fc.oneof(fc.constant(0), fc.constant(-1), fc.double({ min: -2, max: 5, noNaN: true })),
        (terms, chunkWords, topScore) => {
          const retrieved: RetrievedChunk[] = chunkWords.map((w, i) => ({
            chunkId: `c${i}`,
            score: 1,
            fileName: 'a.md',
            pageNumber: 1,
            text: w.join(' '),
          }));

          const distinct = [...new Set(terms)];
          const present = [...new Set(chunkWords.flat())];
          const covered = distinct.filter((t) => present.some((w) => termsMatch(t, w))).length;
          const expected = !(
            distinct.length === 0 ||
            covered < distinct.length / 2 ||
            topScore <= SCORE_THRESHOLD
          );

          expect(shouldAnswer(terms, retrieved, topScore)).toBe(expected);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('query term properties', () => {
  const stopwordList = [...STOPWORDS];
  const caseArb = (w: string) =>
    fc.array(fc.boolean(), { minLength: w.length, maxLength: w.length }).map((flags) =>
      [...w].map((ch, i) => (flags[i] ? ch.toUpperCase() : ch)).join(''),
    );
  const stopwordArb = fc.constantFrom(...stopwordList).chain(caseArb);
  const separatorArb = fc
    .array(fc.constantFrom(' ', '\t', '\n', '.', ',', '?', '!', ';', ':', '-', '"', '(', ')'), {
      minLength: 1,
      maxLength: 4,
    })
    .map((s) => s.join(''));

  // Feature: seance-chat, Property 3: Stopword-only questions yield no query terms
  it('Property 3: queryTerms is empty for questions made only of stopwords', () => {
    // **Validates: Requirements 2.6**
    fc.assert(
      fc.property(
        fc.array(fc.tuple(stopwordArb, separatorArb), { minLength: 1, maxLength: 10 }),
        separatorArb,
        (pairs, lead) => {
          const question = lead + pairs.map(([w, s]) => w + s).join('');
          expect(queryTerms(question)).toEqual([]);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('citation properties', () => {
  // Small domains force repeated (fileName, pageNumber) pairs. Includes a name containing
  // a comma/quote to guard against naive key concatenation.
  const retrievedArb = fc.array(
    fc.record({
      fileName: fc.constantFrom('a.pdf', 'b.md', 'c,1.txt', 'c', '"q".pdf'),
      pageNumber: fc.integer({ min: 1, max: 4 }),
    }),
    { minLength: 0, maxLength: 20 },
  );

  // Feature: seance-chat, Property 4: Citation validity, completeness and deduplication
  it('Property 4: citations are unique, each matches a retrieved chunk, and every distinct pair appears once', () => {
    // **Validates: Requirements 3.1, 3.1a, 3.3**
    fc.assert(
      fc.property(retrievedArb, (retrieved) => {
        const citations = dedupeCitations(retrieved);
        const key = (c: { fileName: string; pageNumber: number }) => JSON.stringify([c.fileName, c.pageNumber]);
        const retrievedKeys = new Set(retrieved.map(key));
        const citationKeys = citations.map(key);

        // No duplicates.
        expect(new Set(citationKeys).size).toBe(citationKeys.length);
        // Validity: every citation matches a retrieved chunk.
        for (const k of citationKeys) expect(retrievedKeys.has(k)).toBe(true);
        // Completeness: every distinct pair appears exactly once.
        expect(citationKeys.length).toBe(retrievedKeys.size);
        for (const k of retrievedKeys) expect(citationKeys.filter((x) => x === k)).toHaveLength(1);
      }),
      { numRuns: 200 },
    );
  });
});
