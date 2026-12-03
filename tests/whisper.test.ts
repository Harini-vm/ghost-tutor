import { describe, expect, it } from 'vitest';
import { WHISPER_MAX_SENTENCES, cleanMarkdownText, whisperAnswer } from '../src/core/retrieve';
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
      chunk('a', 'Alpha is first. Alpha is second. Alpha is third. Alpha is fourth. Alpha is fifth.'),
    ];
    const answer = whisperAnswer(['alpha'], retrieved);
    expect(answer).toBe('Alpha is first. Alpha is second. Alpha is third.');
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
    const answer = whisperAnswer(
      ['mitochondria'],
      [chunk('a', 'Mitochondria matter greatly. Nothing else here.')],
    );
    expect(answer).toBe('Mitochondria matter greatly.');
  });

  it('ignores case and matches partial words through termsMatch', () => {
    expect(whisperAnswer(['cell'], [chunk('a', 'The CELL is basic.')])).toContain('The CELL is basic.');
    expect(whisperAnswer(['photo'], [chunk('a', 'Photosynthesis feeds the plant.')])).toBe(
      'Photosynthesis feeds the plant.',
    );
    expect(whisperAnswer(['cat'], [chunk('a', 'Every category has a name.')])).toBe('');
  });

  it('ranks exact matches (weight 2) above prefix or plural matches (weight 1)', () => {
    const retrieved = [
      chunk('a', 'Cells divide often today. Cells grow very large. Cells die after years. The cell is the unit.'),
    ];
    // Three plural-only sentences score 1 each; the exact sentence scores 2 and must be kept.
    const answer = whisperAnswer(['cell'], retrieved);
    expect(answer).toContain('The cell is the unit.');
    expect(answer).toBe('Cells divide often today. Cells grow very large. The cell is the unit.');
  });

  it('does not let a look-alike word outrank the real term', () => {
    const retrieved = [chunk('a', 'Mitosis splits one cell in two. Mitochondria release energy for the cell.')];
    expect(whisperAnswer(['mitochondria'], retrieved)).toBe('Mitochondria release energy for the cell.');
  });

  it('does not repeat a sentence that appears in two chunks', () => {
    const retrieved = [chunk('a', 'Ghosts are dead.'), chunk('b', 'Ghosts are dead.')];
    const answer = whisperAnswer(['ghosts'], retrieved);
    expect(answer.match(/Ghosts are dead\./g)).toHaveLength(1);
  });

  it('returns an empty string for no terms, no chunks, or no matching sentence', () => {
    expect(whisperAnswer([], [chunk('a', 'Anything at all.')])).toBe('');
    expect(whisperAnswer(['x'], [])).toBe('');
    expect(whisperAnswer(['zebra'], [chunk('a', 'Nothing relevant here.')])).toBe('');
  });
});

describe('whisperAnswer Markdown cleanup', () => {
  it('turns a table row into a sentence: cells joined with " — ", ending in "."', () => {
    const table = [
      '| Organelle | Function |',
      '|---|---|',
      '| **Mitochondria** | Produce energy for the cell |',
    ].join('\n');
    const answer = whisperAnswer(['mitochondria', 'energy'], [chunk('a', table)]);
    expect(answer).toBe('Mitochondria — Produce energy for the cell.');
    expect(answer).not.toMatch(/[|*]/);
  });

  it('ends every table row with a period so rows do not run together', () => {
    const table = [
      '| Organelle | Job | Where |',
      '| --- | --- | --- |',
      '| **Nucleus** | Stores DNA | Centre of the cell |',
      '| __Ribosome__ | Builds proteins | Cytoplasm and ER |',
    ].join('\n');
    const answer = whisperAnswer(['nucleus', 'ribosome'], [chunk('a', table)]);
    expect(answer).toBe(
      'Nucleus — Stores DNA — Centre of the cell. Ribosome — Builds proteins — Cytoplasm and ER.',
    );
  });

  it('does not add a second period to a row that already ends a sentence', () => {
    const answer = whisperAnswer(['nucleus'], [chunk('a', '| Nucleus | Stores the DNA of the cell. |')]);
    expect(answer).toBe('Nucleus — Stores the DNA of the cell.');
  });

  it('skips a table header row because it has fewer than three words', () => {
    expect(whisperAnswer(['organelle'], [chunk('a', '| Organelle | Function |')])).toBe('');
  });

  it('strips headings, list markers, bold and underscore emphasis, and collapses spaces', () => {
    const md = '# Plant   biology notes\n- **Photosynthesis** makes   sugar from light.\n* __Roots__ absorb water slowly.';
    const answer = whisperAnswer(['photosynthesis', 'roots', 'biology'], [chunk('a', md)]);
    expect(answer).toBe('Plant biology notes Photosynthesis makes sugar from light. Roots absorb water slowly.');
  });

  it('treats each line as its own sentence', () => {
    const answer = whisperAnswer(
      ['energy'],
      [chunk('a', 'Cells make energy daily\nThe sky is blue today')],
    );
    expect(answer).toBe('Cells make energy daily');
  });

  it('skips fragments shorter than three words', () => {
    expect(whisperAnswer(['energy'], [chunk('a', 'Energy matters.\n## Energy')])).toBe('');
  });

  it('ignores horizontal rules and separator-only rows', () => {
    const answer = whisperAnswer(['energy'], [chunk('a', '---\n|:--|--:|\nEnergy flows through every cell.')]);
    expect(answer).toBe('Energy flows through every cell.');
  });
});

describe('cleanMarkdownText (shared by whisper answers and the LLM prompt)', () => {
  it('turns table rows into "a — b." lines and drops separator rows and the blank lines', () => {
    const table = '| Organelle | Function |\n|---|---|\n\n| **Mitochondria** | Release usable energy |';
    expect(cleanMarkdownText(table)).toBe('Organelle — Function.\nMitochondria — Release usable energy.');
  });

  it('removes heading marks, list markers and bold or underscore marks, one line per line', () => {
    expect(cleanMarkdownText('# Title\n- **Bold** item\n* __under__ item\nPlain   line')).toBe(
      'Title\nBold item\nunder item\nPlain line',
    );
  });

  it('leaves plain text alone and copes with Windows line endings and empty input', () => {
    expect(cleanMarkdownText('One.\r\nTwo.')).toBe('One.\nTwo.');
    expect(cleanMarkdownText('')).toBe('');
    expect(cleanMarkdownText('---\n|:--|--:|')).toBe('');
  });

  it('matches what whisper mode shows for the same notes', () => {
    const notes = '| **Nucleus** | Stores the DNA of the cell |';
    expect(whisperAnswer(['nucleus'], [chunk('a', notes)])).toBe(cleanMarkdownText(notes));
  });
});
