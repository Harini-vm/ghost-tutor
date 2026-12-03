import { describe, expect, it } from 'vitest';
import { activeWindowId, windowReducer } from '../src/ui/desktop/window-manager';
import type { WindowState } from '../src/ui/desktop/window-manager';

const open = (state: WindowState[], id: string): WindowState[] =>
  windowReducer(state, { type: 'open', id, title: id });

describe('window cascade', () => {
  it('opens each new window 32px right and down from the last opened one', () => {
    let state = open([], 'a');
    state = open(state, 'b');
    state = open(state, 'c');
    expect(state.map((w) => [w.x, w.y])).toEqual([
      [16, 16],
      [48, 48],
      [80, 80],
    ]);
  });

  it('cascades from the last opened window even after it was moved', () => {
    let state = open(open([], 'a'), 'b');
    state = windowReducer(state, { type: 'move', id: 'b', x: 100, y: 60 });
    state = open(state, 'c');
    expect(state.find((w) => w.id === 'c')).toMatchObject({ x: 132, y: 92 });
  });

  it('starts over after six steps so windows stay on screen', () => {
    let state: WindowState[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) state = open(state, id);
    expect(state.map((w) => w.x)).toEqual([16, 48, 80, 112, 144, 176, 208, 16]);
  });

  it('does not move a window that is already open; it only raises it', () => {
    const state = open(open([], 'a'), 'b');
    const again = open(state, 'a');
    expect(again.find((w) => w.id === 'a')).toMatchObject({ x: 16, y: 16 });
    expect(activeWindowId(again)).toBe('a');
  });
});
