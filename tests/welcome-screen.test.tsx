import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  WELCOME_INPUT_DELAY_MS,
  WELCOME_SEEN_KEY,
  WelcomeScreen,
  hasSeenWelcome,
  markWelcomeSeen,
} from '../src/ui/three/WelcomeScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Stands in for the three.js scene, which needs a real GPU. "fail" simulates a lost context.
const stub = vi.hoisted(() => ({ fail: false, mounted: 0 }));
vi.mock('../src/ui/three/DiscScene', async () => {
  const { useEffect } = await import('react');
  function SceneStub({ onUnavailable }: { onUnavailable?: () => void }) {
    useEffect(() => {
      stub.mounted += 1;
      if (stub.fail) onUnavailable?.();
    }, [onUnavailable]);
    return <div data-testid="scene-stub" />;
  }
  return { default: SceneStub };
});

let container: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

function setReducedMotion(reduced: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

/** Most tests skip the input delay; the delay itself has its own tests below. */
async function render(props: { webglAvailable: boolean; inputDelayMs?: number }) {
  const onEnter = vi.fn();
  const onTryDemo = vi.fn();
  await act(async () => {
    root.render(
      <WelcomeScreen
        onEnter={onEnter}
        onTryDemo={onTryDemo}
        webglAvailable={props.webglAvailable}
        inputDelayMs={props.inputDelayMs ?? 0}
      />,
    );
  });
  await flush();
  return { onEnter, onTryDemo };
}

const staticPicture = () => container.querySelector('svg[role="img"]');
const scene = () => container.querySelector('[data-testid="scene-stub"]');
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label)!;
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  });

beforeEach(() => {
  localStorage.clear();
  stub.fail = false;
  stub.mounted = 0;
  setReducedMotion(false);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('WelcomeScreen scene choice', () => {
  it('shows the static SVG, and never loads the 3D scene, when WebGL is unavailable', async () => {
    await render({ webglAvailable: false });
    expect(staticPicture()).not.toBeNull();
    expect(scene()).toBeNull();
    expect(stub.mounted).toBe(0);
  });

  it('shows the static SVG when the user prefers reduced motion, even with WebGL', async () => {
    setReducedMotion(true);
    await render({ webglAvailable: true });
    expect(staticPicture()).not.toBeNull();
    expect(scene()).toBeNull();
    expect(stub.mounted).toBe(0);
  });

  it('loads the animated scene when WebGL works and motion is allowed', async () => {
    await render({ webglAvailable: true });
    expect(scene()).not.toBeNull();
    expect(staticPicture()).toBeNull();
  });

  it('falls back to the static SVG if the scene reports it cannot run (for example a lost GPU context)', async () => {
    stub.fail = true;
    await render({ webglAvailable: true });
    expect(scene()).toBeNull();
    expect(staticPicture()).not.toBeNull();
  });
});

describe('WelcomeScreen content and controls', () => {
  it('shows the title and both buttons in every mode', async () => {
    await render({ webglAvailable: false });
    expect(container.querySelector('h1')?.textContent).toBe('Ghost Tutor — the study disc, resurrected');
    expect(button('Try the demo disc')).toBeDefined();
    expect(button('Enter')).toBeDefined();
    expect(container.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
  });

  it('puts focus on the primary button', async () => {
    await render({ webglAvailable: false });
    expect(document.activeElement).toBe(button('Try the demo disc'));
  });

  it('the Enter button calls onEnter once and not onTryDemo', async () => {
    const { onEnter, onTryDemo } = await render({ webglAvailable: false });
    await act(async () => button('Enter').click());
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(onTryDemo).not.toHaveBeenCalled();
  });

  it('the demo button calls onTryDemo once and not onEnter', async () => {
    const { onEnter, onTryDemo } = await render({ webglAvailable: false });
    await act(async () => button('Try the demo disc').click());
    expect(onTryDemo).toHaveBeenCalledTimes(1);
    expect(onEnter).not.toHaveBeenCalled();
  });
  it('any ordinary key enters, but Tab and modifier keys do not', async () => {
    const { onEnter } = await render({ webglAvailable: false });
    await press('Tab');
    await press('Shift');
    await press('Control');
    await press('ArrowDown');
    expect(onEnter).not.toHaveBeenCalled();
    await press('x');
    expect(onEnter).toHaveBeenCalledTimes(1);
    await press('y');
    expect(onEnter).toHaveBeenCalledTimes(1);
  });
});

describe('welcome-seen flag', () => {
  it('is stored under ghost-welcome-seen', () => {
    expect(WELCOME_SEEN_KEY).toBe('ghost-welcome-seen');
    expect(hasSeenWelcome()).toBe(false);
    markWelcomeSeen();
    expect(localStorage.getItem('ghost-welcome-seen')).toBe('1');
    expect(hasSeenWelcome()).toBe(true);
  });
});

describe('WelcomeScreen input delay (one key press must not skip boot and welcome)', () => {
  const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

  it('waits 600 ms by default', () => {
    expect(WELCOME_INPUT_DELAY_MS).toBe(600);
  });

  it('ignores keys, key repeats and button clicks right after it appears, then accepts input', async () => {
    const { onEnter, onTryDemo } = await render({ webglAvailable: false, inputDelayMs: 150 });

    // The press that skipped the boot screen, its repeats, and a follow-up click or Enter on the focused button.
    await press('Enter');
    await press('Enter', { repeat: true });
    await press(' ');
    await act(async () => button('Try the demo disc').click());
    await act(async () => button('Enter').click());
    expect(onEnter).not.toHaveBeenCalled();
    expect(onTryDemo).not.toHaveBeenCalled();

    await wait(200);
    await press('x', { repeat: true }); // a held key still does nothing
    expect(onEnter).not.toHaveBeenCalled();
    await press('x');
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(onTryDemo).not.toHaveBeenCalled();
  });

  it('buttons work after the delay too', async () => {
    const { onEnter, onTryDemo } = await render({ webglAvailable: false, inputDelayMs: 100 });
    await act(async () => button('Enter').click());
    expect(onEnter).not.toHaveBeenCalled();
    await wait(150);
    await act(async () => button('Try the demo disc').click());
    expect(onTryDemo).toHaveBeenCalledTimes(1);
  });
});
