import { describe, it, expect } from 'vitest';
import { build, deserialize, search, serialize } from '../src/core/retrieve';
import type { Chunk } from '../src/core/ingest';

const mk = (id: string, text: string): Chunk => ({
  id,
  discId: 'disc-1',
  fileName: 'f.md',
  pageNumber: 1,
  startOffset: 0,
  text,
});

describe('BM25 prototype-safe term maps', () => {
  // **Validates: Requirements 5.3**
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'indexes and finds the word "%s"',
    (word) => {
      const index = build('disc-1', [
        mk('a', `the ${word} of a class`),
        mk('b', 'unrelated text about cats'),
      ]);
      const results = search(index, word);
      expect(results.map((r) => r.chunkId)).toEqual(['a']);
      expect(results[0]!.score).toBeGreaterThan(0);
    },
  );

  it('still finds "constructor" after serialize/deserialize', () => {
    const index = deserialize(serialize(build('disc-1', [mk('a', 'constructor call')])));
    const results = search(index, 'constructor');
    expect(results).toHaveLength(1);
    expect(results[0]!.score).toBeGreaterThan(0);
  });

  it.each(['constructor', 'toString'])(
    'returns no results and does not throw for absent term "%s"',
    (word) => {
      const index = build('disc-1', [mk('a', 'plain words only'), mk('b', 'more text')]);
      expect(() => search(index, word)).not.toThrow();
      expect(search(index, word)).toEqual([]);
    },
  );
});
