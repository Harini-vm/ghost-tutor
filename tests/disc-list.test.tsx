import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DiscList } from '../src/App';
import type { Disc } from '../src/core/disc';

const disc = (over: Partial<Disc>): Disc => ({
  id: 'a',
  name: 'Biology',
  subject: 'Cells',
  files: [{ name: 'a.txt', size: 1 }, { name: 'b.md', size: 2 }],
  totalSize: 3,
  createdAt: 0,
  ...over,
});

describe('DiscList', () => {
  it('renders each disc name, subject and file count', () => {
    const html = renderToStaticMarkup(<DiscList discs={[disc({}), disc({ id: 'b', name: 'Chem', subject: 'Acids', files: [] })]} />);
    expect(html).toContain('Biology');
    expect(html).toContain('Cells');
    expect(html).toContain('2 files');
    expect(html).toContain('Chem');
    expect(html).toContain('0 files');
  });

  it('shows the empty state', () => {
    expect(renderToStaticMarkup(<DiscList discs={[]} />)).toContain('No discs yet.');
  });
});
