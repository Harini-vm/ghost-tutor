import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WINDOW_SIZE,
  activeWindowId,
  centeredPosition,
  windowReducer,
} from '../src/ui/desktop/window-manager';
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

describe('window sizes and the centred first window', () => {
  const viewport = { width: 1366, height: 724 }; // 768 minus the taskbar
  const seance = { width: 560, height: 480 };

  it('centres a window in the viewport', () => {
    expect(centeredPosition(viewport, seance)).toEqual({ x: 403, y: 122 });
  });

  it('never centres closer than 16px to an edge, even when the window is bigger than the screen', () => {
    expect(centeredPosition({ width: 400, height: 300 }, seance)).toEqual({ x: 16, y: 16 });
  });

  it('puts the FIRST window at the centred position and records its size', () => {
    const state = windowReducer([], {
      type: 'open',
      id: 'seance:1',
      title: 'Seance',
      size: seance,
      centered: centeredPosition(viewport, seance),
    });
    expect(state[0]).toMatchObject({ x: 403, y: 122, width: 560, height: 480 });
  });

  it('cascades later windows 32px from the last one instead of centring them', () => {
    let state = windowReducer([], {
      type: 'open',
      id: 'a',
      title: 'a',
      size: seance,
      centered: centeredPosition(viewport, seance),
    });
    state = windowReducer(state, {
      type: 'open',
      id: 'b',
      title: 'b',
      size: { width: 600, height: 380 },
      centered: centeredPosition(viewport, { width: 600, height: 380 }),
      viewport,
    });
    expect(state[1]).toMatchObject({ x: 435, y: 154, width: 600, height: 380 });
  });

  it('starts the cascade over at the top-left once the next window would not fit the screen', () => {
    const open = (state: ReturnType<typeof windowReducer>, id: string) =>
      windowReducer(state, { type: 'open', id, title: id, size: seance, centered: centeredPosition(viewport, seance), viewport });
    let state = open([], 'a'); // centred at 403,122
    state = open(state, 'b'); // 435,154: right edge 995, bottom 634, fits
    state = open(state, 'c'); // 467,186: bottom 666, fits
    state = open(state, 'd'); // 499,218 would reach 698 high: still fits (724)
    expect(state.map((w) => [w.x, w.y])).toEqual([[403, 122], [435, 154], [467, 186], [499, 218]]);
    state = open(state, 'e'); // 531,250: bottom 730 > 724, so start over
    expect(state[4]).toMatchObject({ x: 16, y: 16 });
    state = open(state, 'f'); // and cascade on from there
    expect(state[5]).toMatchObject({ x: 48, y: 48 });
  });

  it('uses the default size when none is given', () => {
    const state = windowReducer([], { type: 'open', id: 'a', title: 'a' });
    expect(state[0]).toMatchObject(DEFAULT_WINDOW_SIZE);
  });
});
