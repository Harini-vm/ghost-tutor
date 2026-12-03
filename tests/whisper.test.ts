import { describe, expect, it } from 'vitest';
import { WHISPER_MAX_SENTENCES, whisperAnswer } from '../src/core/retrieve';
import type { RetrievedChunk } from '../src/core/retrieve';

function chunk(chunkId: string, text: string): RetrievedChunk {
  return { chunkId, score: 1, fileName: 'notes.md', pageNumber: 1, text };
}

describe('whisperAnswer', () => {
  it('picks the sentences with the most query terms', () => {
    const retrieved = [
      chunk(
        'a',
        'Cells are small. Mitochondria produce energy for the cell. Mitochondria also store calcium.',
      ),
    ];
    const answer = whisperAnswer(['mitochondria', 'energy'], retrieved);
    expect(answer).toContain('Mitochondria produce energy for the cell.');
    expect(answer).toContain('Mitochondria also store calcium.');
    expect(answer).not.toContain('Cells are small.');
  });

  it('returns at most three sentences, in reading order', () => {
    const retrieved = [
      chunk('a', 'Alpha one. Alpha two. Alpha three. Alpha four. Alpha five.'),
    ];
    const answer = whisperAnswer(['alpha'], retrieved);
    expect(answer).toBe('Alpha one. Alpha two. Alpha three.');
    expect(answer.split('. ').length).toBeLessThanOrEqual(WHISPER_MAX_SENTENCES);
  });

  it('prefers a higher-scoring sentence from a lower-ranked chunk over weaker ones', () => {
    const retrieved = [
      chunk('a', 'Photosynthesis happens in leaves. Plants are green.'),
      chunk('b', 'Photosynthesis needs light and water.'),
    ];
    const answer = whisperAnswer(['photosynthesis', 'light', 'water'], retrieved);
    expect(answer).toContain('Photosynthesis needs light and water.');
    expect(answer).not.toContain('Plants are green.');
  });

  it('returns fewer than three sentences when fewer match, without inventing text', () => {
    const answer = whisperAnswer(['mitochondria'], [chunk('a', 'Mitochondria matter. Nothing else.')]);
    expect(answer).toBe('Mitochondria matter.');
  });

  it('matches whole words only and ignores case', () => {
    expect(whisperAnswer(['cell'], [chunk('a', 'Cellular biology is broad.')])).toBe('');
    expect(whisperAnswer(['cell'], [chunk('a', 'The CELL is basic.')])).toContain('The CELL is basic.');
  });

  it('does not repeat a sentence that appears in two chunks', () => {
    const retrieved = [chunk('a', 'Ghosts are dead.'), chunk('b', 'Ghosts are dead.')];
    const answer = whisperAnswer(['ghosts'], retrieved);
    expect(answer.match(/Ghosts are dead\./g)).toHaveLength(1);
  });

  it('returns an empty string for no terms, no chunks, or no matching sentence', () => {
    expect(whisperAnswer([], [chunk('a', 'Anything.')])).toBe('');
    expect(whisperAnswer(['x'], [])).toBe('');
    expect(whisperAnswer(['zebra'], [chunk('a', 'Nothing relevant here.')])).toBe('');
  });
});
