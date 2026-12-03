import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DesktopIcons } from '../src/ui/desktop/DesktopIcons';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const opens = { insert: vi.fn(), discs: vi.fn(), demo: vi.fn(), about: vi.fn() };

const items = [
  { id: 'insert', label: 'Insert Disc', icon: null, onOpen: () => opens.insert() },
  { id: 'discs', label: 'My Discs', icon: null, onOpen: () => opens.discs() },
  { id: 'demo', label: 'Demo Disc', icon: null, onOpen: () => opens.demo() },
  { id: 'about', label: 'About', icon: null, onOpen: () => opens.about() },
];

const icon = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const mouseClick = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(async () => {
  Object.values(opens).forEach((fn) => fn.mockReset());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<DesktopIcons items={items} />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('DesktopIcons', () => {
  it('shows Insert Disc, My Discs, Demo Disc and About as buttons', () => {
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Insert Disc',
      'My Discs',
      'Demo Disc',
      'About',
    ]);
    expect(container.querySelector('ul')?.getAttribute('aria-label')).toBe('Desktop icons');
    expect(container.querySelector('ul')?.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('a single mouse click only selects; a double-click opens', async () => {
    await act(async () => mouseClick(icon('My Discs')));
    expect(opens.discs).not.toHaveBeenCalled();
    expect(icon('My Discs').getAttribute('data-selected')).toBe('true');
    expect(icon('About').getAttribute('data-selected')).toBe('false');

    await act(async () => {
      icon('My Discs').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    });
    expect(opens.discs).toHaveBeenCalledTimes(1);
  });

  it('Enter opens the focused icon, exactly once', async () => {
    await act(async () => icon('Demo Disc').focus());
    await act(async () => key(icon('Demo Disc'), 'Enter'));
    expect(opens.demo).toHaveBeenCalledTimes(1);
    expect(opens.about).not.toHaveBeenCalled();
  });

  it('a keyboard or screen-reader activation (a click with no mouse detail) opens the icon', async () => {
    await act(async () => icon('About').click());
    expect(opens.about).toHaveBeenCalledTimes(1);
  });

  it('arrow keys, Home and End move focus between icons and wrap around', async () => {
    await act(async () => icon('Insert Disc').focus());
    await act(async () => key(icon('Insert Disc'), 'ArrowDown'));
    expect(document.activeElement).toBe(icon('My Discs'));
    await act(async () => key(icon('My Discs'), 'ArrowUp'));
    await act(async () => key(icon('Insert Disc'), 'ArrowUp'));
    expect(document.activeElement).toBe(icon('About'));
    await act(async () => key(icon('About'), 'Home'));
    expect(document.activeElement).toBe(icon('Insert Disc'));
    await act(async () => key(icon('Insert Disc'), 'End'));
    expect(document.activeElement).toBe(icon('About'));
  });
});
