import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { IngestDisc } from '../src/ui/three/IngestDisc';
import { GhostMascot } from '../src/ui/three/GhostMascot';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// jsdom has no WebGL, so these exercise the static fallback that is also used for reduced motion.
describe('IngestDisc without WebGL', () => {
  it('shows a still, decorative disc picture and no canvas', async () => {
    await act(async () => root.render(<IngestDisc progress={0.4} ready={false} />));
    await flush();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('does not report the disc as settled while it is still reading', async () => {
    const onSettled = vi.fn();
    await act(async () => root.render(<IngestDisc progress={0.5} ready={false} onSettled={onSettled} />));
    await flush();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('reports the disc as settled straight away when ready, because there is no animation to wait for', async () => {
    const onSettled = vi.fn();
    await act(async () => root.render(<IngestDisc progress={1} ready={false} onSettled={onSettled} />));
    await act(async () => root.render(<IngestDisc progress={1} ready onSettled={onSettled} />));
    await flush();
    expect(onSettled).toHaveBeenCalled();
  });
});

describe('GhostMascot without WebGL', () => {
  it('shows a still ghost, hidden from assistive technology, and exposes the mood for styling', async () => {
    await act(async () => root.render(<GhostMascot mood="idle" />));
    await flush();
    const mascot = container.firstElementChild as HTMLElement;
    expect(mascot.getAttribute('aria-hidden')).toBe('true');
    expect(mascot.getAttribute('data-mood')).toBe('idle');
    expect(mascot.querySelector('svg')).not.toBeNull();
    expect(mascot.querySelector('canvas')).toBeNull();

    await act(async () => root.render(<GhostMascot mood="silent" />));
    expect(mascot.getAttribute('data-mood')).toBe('silent');
  });
});
