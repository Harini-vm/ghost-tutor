import { describe, expect, it } from 'vitest';
import { build, queryTerms, retrieve, search, shouldAnswer, termsMatch } from '../src/core/retrieve';
import type { Chunk } from '../src/core/ingest';

const chunks: Chunk[] = [
  {
    id: 'bio',
    discId: 'd1',
    fileName: 'bio.md',
    pageNumber: 1,
    startOffset: 0,
    text: 'Photosynthesis converts light into chemical energy in green plants.',
  },
  {
    id: 'taxonomy',
    discId: 'd1',
    fileName: 'taxonomy.md',
    pageNumber: 1,
    startOffset: 0,
    text: 'Every category in the catalogue has a name.',
  },
];
const byId = new Map(chunks.map((c) => [c.id, c]));
const index = build('d1', chunks);

describe('termsMatch', () => {
  it('matches identical terms of any length', () => {
    expect(termsMatch('cat', 'cat')).toBe(true);
  });

  it.each([
    ['photo', 'photosynthesis'],
    ['photosynthetic', 'photosynthesis'],
    ['photosynthesis', 'photosynthetic'],
    ['cell', 'cells'],
    ['cells', 'cell'],
    ['photograph', 'photographs'],
  ])('matches %s with %s', (q, d) => {
    expect(termsMatch(q, d)).toBe(true);
  });

  it.each([
    ['cat', 'category'],
    ['category', 'cat'],
    ['cell', 'cat'],
    ['dog', 'dogma'],
    ['photo', 'phone'],
    ['mitochondria', 'mitosis'],
    ['mitosis', 'mitochondria'],
    ['plant', 'planet'],
    ['cell', 'cellular'],
    ['cell', 'celestial'],
  ])('does not match %s with %s', (q, d) => {
    expect(termsMatch(q, d)).toBe(false);
  });
});

describe('search with partial words', () => {
  it.each(['photo', 'photosynthetic', 'photosynthesis'])('"%s" finds the photosynthesis chunk', (q) => {
    expect(search(index, q).map((r) => r.chunkId)).toEqual(['bio']);
  });

  it('"cat" does not find "category"', () => {
    expect(search(index, 'cat')).toEqual([]);
  });

  it('scores a document term once even when several query terms match it', () => {
    const once = search(index, 'photosynthesis')[0]?.score;
    const twice = search(index, 'photosynthesis photosynthetic photo')[0]?.score;
    expect(twice).toBe(once);
  });
});

describe('shouldAnswer with partial words', () => {
  function decide(question: string): boolean {
    const retrieved = retrieve(index, question, byId);
    return shouldAnswer(queryTerms(question), retrieved, retrieved[0]?.score ?? 0);
  }

  it('answers a covered question phrased with a partial word', () => {
    expect(decide('How does photosynthetic energy work?')).toBe(true);
    expect(decide('What is photo?')).toBe(true);
  });

  it('stays silent for the cricket question', () => {
    expect(decide('Who won the cricket world cup?')).toBe(false);
  });

  it('stays silent when only a short word would match a longer one', () => {
    expect(decide('cat')).toBe(false);
  });
});
