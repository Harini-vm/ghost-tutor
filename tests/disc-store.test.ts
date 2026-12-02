import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDb } from '../src/core/db';
import { createDisc, getDisc, listDiscs } from '../src/core/disc';

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('Disc_Store createDisc validation (Req 1.2)', () => {
  it.each([
    ['', 'Biology'],
    ['   ', 'Biology'],
    ['\t\n', 'Biology'],
    ['Cells', ''],
    ['Cells', '   '],
    ['', ''],
  ])('rejects name=%j subject=%j and creates no disc', async (name, subject) => {
    await expect(createDisc(name, subject)).rejects.toThrow();
    expect(await listDiscs()).toEqual([]);
  });
});

describe('Disc_Store persistence (Req 1.1, 1.3)', () => {
  it('returns created discs unchanged from a fresh listDiscs', async () => {
    const a = await createDisc('Cells', 'Biology');
    const b = await createDisc('  Limits  ', ' Calculus ');
    expect(b.name).toBe('Limits');
    expect(b.subject).toBe('Calculus');

    await closeDb(); // force a fresh connection
    const listed = await listDiscs();
    expect(listed).toHaveLength(2);
    expect(listed).toContainEqual(a);
    expect(listed).toContainEqual(b);
    expect(await getDisc(a.id)).toEqual(a);
  });

  it('creates an empty disc with a unique id', async () => {
    const a = await createDisc('A', 'S');
    const b = await createDisc('A', 'S');
    expect(a.id).not.toBe(b.id);
    expect(a.files).toEqual([]);
    expect(a.totalSize).toBe(0);
  });
});
