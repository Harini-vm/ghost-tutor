import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * The small scenes (Insert Disc, Séance ghost) share ONE extra WebGL context. Whoever holds the slot may
 * create a renderer; everyone else shows the static picture until the slot is free again. This keeps GPU
 * memory low on the shared laptops and phones Ghost Tutor targets.
 */
let holder: symbol | null = null;
const listeners = new Set<() => void>();

const emit = (): void => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Takes the slot if it is free (or already yours). Returns whether you hold it. */
export function claimSlot(id: symbol): boolean {
  if (holder !== null && holder !== id) return false;
  if (holder === null) {
    holder = id;
    emit();
  }
  return true;
}

/** Gives the slot back and lets waiting components try again. Does nothing if you do not hold it. */
export function releaseSlot(id: symbol): void {
  if (holder !== id) return;
  holder = null;
  emit();
}

/** Who holds the slot right now; used by tests. */
export function slotHeldBy(): symbol | null {
  return holder;
}

/**
 * True while this component holds the WebGL slot. While `wanted` is true it claims the slot, and it keeps
 * trying whenever another holder lets go. The slot is released when `wanted` becomes false or on unmount,
 * which is when the scene's renderer has been disposed.
 */
export function useWebglSlot(wanted: boolean): boolean {
  const [id] = useState(() => Symbol('webgl-slot'));
  const granted = useSyncExternalStore(
    subscribe,
    () => holder === id,
    () => false,
  );

  useEffect(() => {
    if (!wanted) return;
    claimSlot(id);
    const unsubscribe = subscribe(() => {
      if (holder === null) claimSlot(id);
    });
    return () => {
      unsubscribe();
      releaseSlot(id);
    };
  }, [wanted, id]);

  return granted;
}
