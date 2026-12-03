import { useCallback, useEffect, useReducer, useRef } from 'react';

export interface WindowState {
  id: string;
  title: string;
  x: number;
  y: number;
  /** Stacking order; the window with the highest z is the active one. */
  z: number;
}

export type WindowAction =
  | { type: 'open'; id: string; title: string }
  | { type: 'close'; id: string }
  | { type: 'focus'; id: string }
  | { type: 'move'; id: string; x: number; y: number };

/** A new window opens this far right and down from the last opened window. */
export const CASCADE_STEP = 32;
export const CASCADE_START = 16;
/** After this many steps the cascade starts over, so windows never drift off screen. */
const CASCADE_MAX_STEPS = 6;

function nextPosition(state: WindowState[]): { x: number; y: number } {
  const last = state[state.length - 1]; // windows are stored in the order they were opened
  if (!last) return { x: CASCADE_START, y: CASCADE_START };
  const limit = CASCADE_START + CASCADE_STEP * CASCADE_MAX_STEPS;
  const x = last.x + CASCADE_STEP;
  const y = last.y + CASCADE_STEP;
  return x > limit || y > limit ? { x: CASCADE_START, y: CASCADE_START } : { x, y };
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
      return [...state, { id: action.id, title: action.title, ...nextPosition(state), z: topZ(state) + 1 }];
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

export function useWindowManager(initial: { id: string; title: string }[] = []): WindowManager {
  const [windows, dispatch] = useReducer(windowReducer, initial, (seed) =>
    seed.reduce<WindowState[]>((state, w) => windowReducer(state, { type: 'open', ...w }), []),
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
    dispatch({ type: 'open', id, title });
    requestRender();
  }, []);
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
