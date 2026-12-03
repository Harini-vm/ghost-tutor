import { useCallback, useEffect, useReducer, useRef } from 'react';

export interface WindowSize {
  width: number;
  height: number;
}

/** Used for windows that do not ask for a size. */
export const DEFAULT_WINDOW_SIZE: WindowSize = { width: 576, height: 360 };
/** Height reserved for the taskbar when centring the first window. */
export const TASKBAR_HEIGHT = 44;

export interface WindowState {
  id: string;
  title: string;
  /** Preferred size in CSS pixels; the window shrinks to fit small screens. */
  width: number;
  height: number;
  x: number;
  y: number;
  /** Stacking order; the window with the highest z is the active one. */
  z: number;
}

export type WindowAction =
  | {
      type: 'open';
      id: string;
      title: string;
      size?: WindowSize;
      /** Where the first window goes, so it opens in the middle; later windows cascade instead. */
      centered?: { x: number; y: number };
      /** Space the window can use. When given, the cascade starts over once the next window would not fit in it. */
      viewport?: WindowSize;
    }
  | { type: 'close'; id: string }
  | { type: 'focus'; id: string }
  | { type: 'move'; id: string; x: number; y: number };

/** A new window opens this far right and down from the last opened window. */
export const CASCADE_STEP = 32;
export const CASCADE_START = 16;
/** After this many steps the cascade starts over, so windows never drift off screen. */
const CASCADE_MAX_STEPS = 6;

function nextPosition(state: WindowState[], size: WindowSize, viewport?: WindowSize): { x: number; y: number } {
  const last = state[state.length - 1]; // windows are stored in the order they were opened
  if (!last) return { x: CASCADE_START, y: CASCADE_START };
  const x = last.x + CASCADE_STEP;
  const y = last.y + CASCADE_STEP;
  // With a known viewport, start over once the window would no longer fit; otherwise after a fixed number of steps.
  const limit = CASCADE_START + CASCADE_STEP * CASCADE_MAX_STEPS;
  const overflows = viewport
    ? x + size.width > viewport.width || y + size.height > viewport.height
    : x > limit || y > limit;
  return overflows ? { x: CASCADE_START, y: CASCADE_START } : { x, y };
}
/** Top-left position that centres a window of the given size in the viewport, never closer than CASCADE_START to an edge. */
export function centeredPosition(viewport: WindowSize, size: WindowSize): { x: number; y: number } {
  return {
    x: Math.max(CASCADE_START, Math.round((viewport.width - size.width) / 2)),
    y: Math.max(CASCADE_START, Math.round((viewport.height - size.height) / 2)),
  };
}

function topZ(state: WindowState[]): number {
  return state.reduce((max, w) => Math.max(max, w.z), 0);
}

/** The active window is the one on top, or undefined when nothing is open. */
export function activeWindowId(state: WindowState[]): string | undefined {
  let top: WindowState | undefined;
  for (const w of state) if (!top || w.z > top.z) top = w;
  return top?.id;
}

export function windowReducer(state: WindowState[], action: WindowAction): WindowState[] {
  switch (action.type) {
    case 'open': {
      const existing = state.find((w) => w.id === action.id);
      if (existing) {
        const z = topZ(state) + 1;
        return state.map((w) => (w.id === action.id ? { ...w, title: action.title, z } : w));
      }
      const size = action.size ?? DEFAULT_WINDOW_SIZE;
      const position =
        state.length === 0 && action.centered ? action.centered : nextPosition(state, size, action.viewport);
      return [...state, { id: action.id, title: action.title, ...size, ...position, z: topZ(state) + 1 }];
    }
    case 'close':
      return state.filter((w) => w.id !== action.id);
    case 'focus': {
      const target = state.find((w) => w.id === action.id);
      if (!target || activeWindowId(state) === action.id) return state;
      const z = topZ(state) + 1;
      return state.map((w) => (w.id === action.id ? { ...w, z } : w));
    }
    case 'move':
      return state.map((w) => (w.id === action.id ? { ...w, x: action.x, y: action.y } : w));
  }
}

export interface WindowManager {
  windows: WindowState[];
  activeId: string | undefined;
  /** Opens a window, or brings it to the front if it is already open, and moves keyboard focus to it. */
  open(id: string, title: string): void;
  close(id: string): void;
  /** Brings a window to the front and moves keyboard focus to it (taskbar buttons). */
  activate(id: string): void;
  /** Brings a window to the front without moving keyboard focus (pointer and focus events). */
  raise(id: string): void;
  move(id: string, x: number, y: number): void;
}

export const windowDomId = (id: string): string => `window-${id}`;

function openAction(id: string, title: string, sizeFor: (id: string) => WindowSize): WindowAction {
  const size = sizeFor(id);
  const viewport =
    typeof window === 'undefined'
      ? { width: 1024, height: 700 }
      : { width: window.innerWidth, height: window.innerHeight - TASKBAR_HEIGHT };
  return { type: 'open', id, title, size, centered: centeredPosition(viewport, size), viewport };
}

/**
 * sizeFor gives each window its preferred size (keep it a stable function). The first window opens centred;
 * the rest cascade from the last one.
 */
export function useWindowManager(
  initial: { id: string; title: string }[] = [],
  sizeFor: (id: string) => WindowSize = () => DEFAULT_WINDOW_SIZE,
): WindowManager {
  const [windows, dispatch] = useReducer(windowReducer, initial, (seed) =>
    seed.reduce<WindowState[]>((state, w) => windowReducer(state, openAction(w.id, w.title, sizeFor)), []),
  );
  const pendingFocus = useRef<string | null>(null);
  // Forces a render so the focus effect runs even when the window state does not change.
  const [, requestRender] = useReducer((n: number) => n + 1, 0);

  // Runs after the render that mounted or raised the window, so the element exists.
  useEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    document.getElementById(windowDomId(id))?.focus();
  });

  const open = useCallback((id: string, title: string) => {
    pendingFocus.current = id;
    dispatch(openAction(id, title, sizeFor));
    requestRender();
  }, [sizeFor]);
  const close = useCallback((id: string) => dispatch({ type: 'close', id }), []);
  const raise = useCallback((id: string) => dispatch({ type: 'focus', id }), []);
  const activate = useCallback((id: string) => {
    pendingFocus.current = id;
    dispatch({ type: 'focus', id });
    requestRender();
  }, []);
  const move = useCallback((id: string, x: number, y: number) => dispatch({ type: 'move', id, x, y }), []);

  return { windows, activeId: activeWindowId(windows), open, close, activate, raise, move };
}
