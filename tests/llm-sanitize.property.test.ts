import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sanitizeAnswer } from '../src/core/llm';

// Strings made only of the characters that matter, so marks line up and re-form often.
const markish = fc
  .array(fc.constantFrom('*', '_', '|', ' ', '\n', 'a', 'b'), { maxLength: 40 })
  .map((chars) => chars.join(''));

describe('sanitizeAnswer properties', () => {
  it('never leaves "**", "__" or "|" behind, however the marks are arranged', () => {
    fc.assert(
      fc.property(markish, (text) => {
        const clean = sanitizeAnswer(text);
        expect(clean).not.toContain('**');
        expect(clean).not.toContain('__');
        expect(clean).not.toContain('|');
      }),
      { numRuns: 500 },
    );
  });

  it('is idempotent, so cleaning an already clean answer after each token changes nothing', () => {
    fc.assert(
      fc.property(markish, (text) => {
        const once = sanitizeAnswer(text);
        expect(sanitizeAnswer(once)).toBe(once);
      }),
      { numRuns: 500 },
    );
  });

  it('keeps every letter, so no real words are lost', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (text) => {
        const letters = (s: string) => [...s].filter((c) => /[\p{L}\p{N}]/u.test(c)).join('');
        expect(letters(sanitizeAnswer(text))).toBe(letters(text));
      }),
      { numRuns: 300 },
    );
  });
});
