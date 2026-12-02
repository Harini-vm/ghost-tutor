import { describe, expect, it } from 'vitest';
import { DISC_SIZE_LIMIT } from '../src/core/disc';
import {
  SUPPORTED_EXTENSIONS,
  isSupportedFile,
  validateFileTypes,
  validateTotalSize,
} from '../src/ui/features/insert-disc/validation';

describe('file type validation (Req 2.1, 2.2)', () => {
  it('accepts report.PDF and .TXT case-insensitively', () => {
    expect(isSupportedFile('report.PDF')).toBe(true);
    expect(isSupportedFile('notes.TXT')).toBe(true);
    expect(isSupportedFile('readme.md')).toBe(true);
  });

  it('rejects .docx with a message naming the file and listing supported formats', () => {
    const { accepted, errors } = validateFileTypes([{ name: 'essay.docx', size: 10 }]);
    expect(accepted).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('essay.docx');
    for (const ext of SUPPORTED_EXTENSIONS) expect(errors[0]).toContain(ext);
  });

  it('rejects files without an extension', () => {
    expect(isSupportedFile('README')).toBe(false);
  });

  it('splits a mixed selection', () => {
    const files = [
      { name: 'a.PDF', size: 1 },
      { name: 'b.docx', size: 1 },
      { name: 'c.TXT', size: 1 },
    ];
    const { accepted, errors } = validateFileTypes(files);
    expect(accepted.map((f) => f.name)).toEqual(['a.PDF', 'c.TXT']);
    expect(errors).toHaveLength(1);
  });
});

describe('total size validation (Req 2.3)', () => {
  it('limit is 52_428_800', () => {
    expect(DISC_SIZE_LIMIT).toBe(52_428_800);
  });

  it('accepts limit-1 and limit', () => {
    expect(validateTotalSize(0, [{ name: 'a.pdf', size: DISC_SIZE_LIMIT - 1 }]).ok).toBe(true);
    expect(validateTotalSize(0, [{ name: 'a.pdf', size: DISC_SIZE_LIMIT }]).ok).toBe(true);
  });

  it('rejects limit+1 with a message showing current size and limit', () => {
    const r = validateTotalSize(0, [{ name: 'a.pdf', size: DISC_SIZE_LIMIT + 1 }]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('0 bytes');
    expect(r.error).toContain('50.0 MB');
  });

  it('counts existing total plus all new files', () => {
    const existing = 10_000_000;
    const rest = DISC_SIZE_LIMIT - existing;
    const split = (n: number) => [
      { name: 'a.pdf', size: Math.floor(n / 2) },
      { name: 'b.md', size: n - Math.floor(n / 2) },
    ];
    expect(validateTotalSize(existing, split(rest)).ok).toBe(true);
    const over = validateTotalSize(existing, split(rest + 1));
    expect(over.ok).toBe(false);
    expect(over.error).toContain('9.5 MB');
  });
});
