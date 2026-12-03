import { describe, expect, it, vi } from 'vitest';
import {
  MAX_PIXEL_RATIO,
  cappedPixelRatio,
  chooseSceneMode,
  hasWebGl,
  isDismissKey,
} from '../src/ui/three/scene-support';
import {
  GHOST_BOTTOM,
  GHOST_HALF_WIDTH,
  GHOST_TOP,
  generateGhostPoints,
  insideGhost,
} from '../src/ui/three/ghost-shape';

describe('chooseSceneMode (static fallback logic)', () => {
  it.each([
    [{ reducedMotion: false, webgl: true }, 'webgl'],
    [{ reducedMotion: true, webgl: true }, 'static'],
    [{ reducedMotion: false, webgl: false }, 'static'],
    [{ reducedMotion: true, webgl: false }, 'static'],
  ] as const)('%j -> %s', (input, expected) => {
    expect(chooseSceneMode(input)).toBe(expected);
  });
});

describe('hasWebGl', () => {
  const canvasWith = (getContext: (kind: string) => unknown) =>
    (() => ({ getContext }) as unknown as HTMLCanvasElement) as () => HTMLCanvasElement;

  it('is false when the browser gives no WebGL context', () => {
    expect(hasWebGl(canvasWith(() => null))).toBe(false);
  });

  it('is false when creating the context throws', () => {
    expect(
      hasWebGl(
        canvasWith(() => {
          throw new Error('blocked');
        }),
      ),
    ).toBe(false);
  });

  it('is true when a context exists, and releases the probe context', () => {
    const loseContext = vi.fn();
    const gl = { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) };
    expect(hasWebGl(canvasWith((kind) => (kind === 'webgl2' ? gl : null)))).toBe(true);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it('falls back to webgl1 when webgl2 is missing', () => {
    const gl = { getExtension: () => null };
    expect(hasWebGl(canvasWith((kind) => (kind === 'webgl' ? gl : null)))).toBe(true);
  });
});

describe('cappedPixelRatio', () => {
  it('caps at 1.5', () => {
    expect(MAX_PIXEL_RATIO).toBe(1.5);
    expect(cappedPixelRatio(3)).toBe(1.5);
    expect(cappedPixelRatio(2)).toBe(1.5);
  });

  it('keeps ratios at or below the cap', () => {
    expect(cappedPixelRatio(1)).toBe(1);
    expect(cappedPixelRatio(1.25)).toBe(1.25);
  });

  it('treats invalid or sub-1 ratios as 1', () => {
    expect(cappedPixelRatio(0)).toBe(1);
    expect(cappedPixelRatio(0.5)).toBe(1);
    expect(cappedPixelRatio(Number.NaN)).toBe(1);
  });
});

describe('isDismissKey ("press any key")', () => {
  const key = (k: string, extra: Partial<KeyboardEvent> = {}) => ({
    key: k,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    ...extra,
  });

  it.each(['a', 'Escape', 'Enter', ' ', '7'])('%j dismisses', (k) => {
    expect(isDismissKey(key(k), false)).toBe(true);
  });

  it.each(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Insert', 'ArrowDown', 'ArrowLeft'])(
    '%s does not dismiss (focus, modifier and screen-reader keys)',
    (k) => {
      expect(isDismissKey(key(k), false)).toBe(false);
    },
  );

  it('ignores browser shortcuts and held-down repeats', () => {
    expect(isDismissKey(key('r', { ctrlKey: true }), false)).toBe(false);
    expect(isDismissKey(key('a', { repeat: true }), false)).toBe(false);
  });

  it('lets Enter and Space press a focused button instead of dismissing', () => {
    expect(isDismissKey(key('Enter'), true)).toBe(false);
    expect(isDismissKey(key(' '), true)).toBe(false);
    expect(isDismissKey(key('a'), true)).toBe(true);
  });
});

describe('ghost silhouette points', () => {
  it('produces the requested number of points inside the silhouette', () => {
    const points = generateGhostPoints(1500);
    expect(points).toHaveLength(1500 * 3);
    for (let i = 0; i < 1500; i++) {
      const x = points[i * 3]!;
      const y = points[i * 3 + 1]!;
      expect(insideGhost(x, y)).toBe(true);
      expect(Math.abs(x)).toBeLessThanOrEqual(GHOST_HALF_WIDTH);
      expect(y).toBeGreaterThanOrEqual(GHOST_BOTTOM);
      expect(y).toBeLessThanOrEqual(GHOST_TOP);
    }
  });

  it('is deterministic for a seed and differs between seeds', () => {
    expect(generateGhostPoints(50, 7)).toEqual(generateGhostPoints(50, 7));
    expect(generateGhostPoints(50, 7)).not.toEqual(generateGhostPoints(50, 8));
  });

  it('has eye holes and a dome-and-body outline', () => {
    expect(insideGhost(0, 0.6)).toBe(true); // dome
    expect(insideGhost(0.4, -0.3)).toBe(true); // body
    expect(insideGhost(-0.22, 0.3)).toBe(false); // left eye
    expect(insideGhost(0.22, 0.3)).toBe(false); // right eye
    expect(insideGhost(0.59, 0.85)).toBe(false); // outside the dome corner
    expect(insideGhost(0, -0.9)).toBe(false); // below the hem
  });
});
