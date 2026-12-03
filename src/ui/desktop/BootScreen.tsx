import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from './use-prefers-reduced-motion';
import styles from './overlay.module.css';

/** localStorage key set once the boot screen has been shown. */
export const BOOT_SEEN_KEY = 'ghost-boot-seen';

export function hasSeenBoot(): boolean {
  try {
    return localStorage.getItem(BOOT_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

export function markBootSeen(): void {
  try {
    localStorage.setItem(BOOT_SEEN_KEY, '1');
  } catch {
    // Storage unavailable: the boot screen will show again next visit.
  }
}

export const BOOT_LINES = [
  'GHOSTOS 95 BIOS v1.31',
  'Memory test: 640K .......... OK',
  'Detecting disc drive ....... found',
  'Counting spirits nearby .... 3',
  'Your notes stay on this device.',
  'Starting GhostOS 95...',
];

const LINE_DELAY_MS = 350;
const FINISH_DELAY_MS = 700;

export function BootScreen({ onDone }: { onDone: () => void }) {
  const reducedMotion = usePrefersReducedMotion();
  const [typed, setTyped] = useState(1);
  const done = useRef(false);
  const onDoneLatest = useRef(onDone);
  const skipButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    onDoneLatest.current = onDone;
  }, [onDone]);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDoneLatest.current();
  }, []);

  // With reduced motion every line is shown at once instead of being typed.
  const visible = reducedMotion ? BOOT_LINES.length : typed;

  useEffect(() => {
    skipButton.current?.focus();
  }, []);

  // Type one line at a time; once all are shown, continue to the desktop after a short pause.
  useEffect(() => {
    const complete = visible >= BOOT_LINES.length;
    const timer = setTimeout(
      complete ? finish : () => setTyped((n) => n + 1),
      complete ? FINISH_DELAY_MS * (reducedMotion ? 2 : 1) : LINE_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [visible, reducedMotion, finish]);

  // Any key except Tab and Shift (which only move focus) skips.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' && event.key !== 'Shift') finish();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [finish]);

  return (
    <div className={styles.boot} role="dialog" aria-modal="true" aria-label="GhostOS 95 is starting" onClick={finish}>
      <pre className={styles.bootText} aria-hidden="true">
        {BOOT_LINES.slice(0, visible).join('\n')}
        <span className={styles.cursor}>_</span>
      </pre>
      <button ref={skipButton} type="button" className={styles.bootSkip} onClick={finish}>
        Skip (press any key)
      </button>
    </div>
  );
}
