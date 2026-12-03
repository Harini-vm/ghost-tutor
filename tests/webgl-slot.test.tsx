import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { claimSlot, releaseSlot, slotHeldBy, useWebglSlot } from '../src/ui/three/webgl-slot';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('WebGL slot (only one extra context at a time)', () => {
  it('lets one holder in, refuses a second, and frees up on release', () => {
    const a = Symbol('a');
    const b = Symbol('b');
    expect(claimSlot(a)).toBe(true);
    expect(claimSlot(a)).toBe(true); // already held by a
    expect(claimSlot(b)).toBe(false);
    releaseSlot(b); // not the holder: no effect
    expect(slotHeldBy()).toBe(a);
    releaseSlot(a);
    expect(slotHeldBy()).toBeNull();
    expect(claimSlot(b)).toBe(true);
    releaseSlot(b);
  });
});

function Probe({ label, wanted = true }: { label: string; wanted?: boolean }) {
  const granted = useWebglSlot(wanted);
  return <span data-label={label}>{granted ? 'granted' : 'waiting'}</span>;
}

describe('useWebglSlot', () => {
  let container: HTMLDivElement;
  let root: Root;
  const state = (label: string) => container.querySelector(`[data-label="${label}"]`)?.textContent;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('grants the slot to the first component only; the second waits', async () => {
    await act(async () => root.render(<><Probe label="first" /><Probe label="second" /></>));
    expect([state('first'), state('second')]).toEqual(['granted', 'waiting']);
  });

  it('hands the slot over when the holder unmounts (the window closes)', async () => {
    await act(async () => root.render(<><Probe label="first" /><Probe label="second" /></>));
    await act(async () => root.render(<Probe label="second" />));
    expect(state('second')).toBe('granted');
    await act(async () => root.render(<></>));
    expect(slotHeldBy()).toBeNull();
  });

  it('never claims the slot when the scene is not wanted (reduced motion or no WebGL)', async () => {
    await act(async () => root.render(<Probe label="idle" wanted={false} />));
    expect(state('idle')).toBe('waiting');
    expect(slotHeldBy()).toBeNull();
  });

  it('releases the slot when the scene stops being wanted', async () => {
    await act(async () => root.render(<Probe label="a" />));
    expect(state('a')).toBe('granted');
    await act(async () => root.render(<Probe label="a" wanted={false} />));
    expect(slotHeldBy()).toBeNull();
  });
});
