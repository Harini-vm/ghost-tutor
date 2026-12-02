import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { chunkPage, MAX_CHUNK_SIZE } from '../src/core/ingest';

const word = fc.oneof(
  fc.string({ minLength: 1, maxLength: 20 }),
  fc.string({ minLength: 801, maxLength: 2000, unit: fc.constantFrom('a', 'b', 'Z', '9') }),
);
const ws = fc.string({ minLength: 1, maxLength: 5, unit: fc.constantFrom(' ', '\n', '\t', '\r') });

const pageTextArb = fc.oneof(
  ws, // whitespace-only
  fc.constant(''),
  fc
    .array(fc.tuple(ws, word), { maxLength: 150 })
    .map((parts) => parts.map(([s, w]) => s + w).join('')),
);

describe('chunkPage properties', () => {
  // Feature: insert-disc, Property 1: Chunk reconstruction
  it('Property 1: slices reproduce chunk text and cover all non-whitespace chars', () => {
    // **Validates: Requirements 4.6**
    fc.assert(
      fc.property(pageTextArb, fc.integer({ min: 1, max: 500 }), (pageText, pageNumber) => {
        const chunks = chunkPage(pageText, pageNumber, 'f.pdf');
        const covered = new Array<boolean>(pageText.length).fill(false);
        for (const c of chunks) {
          expect(pageText.slice(c.startOffset, c.startOffset + c.text.length)).toBe(c.text);
          for (let i = c.startOffset; i < c.startOffset + c.text.length; i++) covered[i] = true;
        }
        for (let i = 0; i < pageText.length; i++) {
          if (!/\s/.test(pageText[i]!)) expect(covered[i]).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: insert-disc, Property 2: Page validity
  it('Property 2: every chunk references a page number that exists in the document', () => {
    // **Validates: Requirements 4.7**
    const docArb = fc
      .uniqueArray(fc.integer({ min: 1, max: 500 }), { minLength: 1, maxLength: 6 })
      .chain((nums) =>
        fc.tuple(...nums.map((n) => pageTextArb.map((text) => ({ pageNumber: n, text })))),
      );
    fc.assert(
      fc.property(docArb, (pages) => {
        const pageNumbers = new Set(pages.map((p) => p.pageNumber));
        for (const p of pages) {
          for (const c of chunkPage(p.text, p.pageNumber, 'f.pdf')) {
            expect(pageNumbers.has(c.pageNumber)).toBe(true);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: insert-disc, Property 3: Chunk size bound
  it('Property 3: every chunk is non-empty and at most MAX_CHUNK_SIZE characters', () => {
    // **Validates: Requirements 4.8, 4.4**
    fc.assert(
      fc.property(pageTextArb, (pageText) => {
        for (const c of chunkPage(pageText, 1, 'f.pdf')) {
          expect(/\S/.test(c.text)).toBe(true);
          expect(c.text.length).toBeLessThanOrEqual(MAX_CHUNK_SIZE);
        }
      }),
      { numRuns: 200 },
    );
  });
});
