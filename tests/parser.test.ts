import { describe, expect, it } from 'vitest';
import { parse } from '../src/core/ingest';

describe('parse: .md and .txt files', () => {
  it('returns a single page numbered 1 for a .txt file', async () => {
    const file = new File(['Hello, ghost tutor.\nSecond line.'], 'notes.txt', { type: 'text/plain' });
    const pages = await parse(file);
    expect(pages).toEqual([{ pageNumber: 1, text: 'Hello, ghost tutor.\nSecond line.' }]);
  });

  it('returns a single page numbered 1 for a .md file', async () => {
    const file = new File(['# Title\n\nBody text.'], 'readme.md', { type: 'text/markdown' });
    const pages = await parse(file);
    expect(pages).toHaveLength(1);
    expect(pages[0]?.pageNumber).toBe(1);
    expect(pages[0]?.text).toBe('# Title\n\nBody text.');
  });

  it('decodes UTF-8 content', async () => {
    const file = new File([new TextEncoder().encode('café — 日本語')], 'u.txt');
    const pages = await parse(file);
    expect(pages[0]?.text).toBe('café — 日本語');
  });

  it.each(['NOTES.TXT', 'README.MD', 'Mixed.Md'])('accepts uppercase extension: %s', async (name) => {
    const pages = await parse(new File(['some content'], name));
    expect(pages).toEqual([{ pageNumber: 1, text: 'some content' }]);
  });
});
