import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../desktop/use-prefers-reduced-motion';
import { SceneBoundary } from './SceneBoundary';
import { StaticDisc } from './StaticDisc';
import { safeLazy } from './safe-lazy';
import { chooseSceneMode, hasWebGl, isDismissKey } from './scene-support';
import styles from './welcome.module.css';

/** localStorage key set once the welcome scene has been shown. */
export const WELCOME_SEEN_KEY = 'ghost-welcome-seen';

/**
 * Input is ignored for this long after the welcome screen appears. The key press that skipped the boot screen
 * (or its follow-up click or key release) must not also skip the welcome.
 */
export const WELCOME_INPUT_DELAY_MS = 600;

export function hasSeenWelcome(): boolean {
  try {
    return localStorage.getItem(WELCOME_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

export function markWelcomeSeen(): void {
  try {
    localStorage.setItem(WELCOME_SEEN_KEY, '1');
  } catch {
    // Storage unavailable: the welcome scene will show again next visit.
  }
}

/**
 * The three.js code (a large chunk) is only fetched when the animated scene is actually used. If that chunk is
 * gone after a new deploy, the page reloads once; if that did not help, the still picture is shown.
 */
const DiscScene = safeLazy(() => import('./DiscScene'), () => <StaticDisc />);

interface WelcomeScreenProps {
  /** Close the welcome screen and show the desktop. */
  onEnter: () => void;
  /** Close the welcome screen, then load the demo disc. */
  onTryDemo: () => void;
  /** Overrides WebGL detection; used by tests. */
  webglAvailable?: boolean;
  /** Overrides WELCOME_INPUT_DELAY_MS; used by tests. */
  inputDelayMs?: number;
}

export function WelcomeScreen({ onEnter, onTryDemo, webglAvailable, inputDelayMs = WELCOME_INPUT_DELAY_MS }: WelcomeScreenProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [webgl] = useState(() => webglAvailable ?? hasWebGl());
  const [sceneFailed, setSceneFailed] = useState(false);
  const mode = sceneFailed ? 'static' : chooseSceneMode({ reducedMotion, webgl });

  const done = useRef(false);
  const accepting = useRef(false);
  const primary = useRef<HTMLButtonElement>(null);

  const finish = useCallback((action: () => void) => {
    if (done.current || !accepting.current) return;
    done.current = true;
    action();
  }, []);

  const onUnavailable = useCallback(() => setSceneFailed(true), []);

  useEffect(() => {
    primary.current?.focus();
  }, []);

  // Start listening only after a short delay (see WELCOME_INPUT_DELAY_MS).
  useEffect(() => {
    accepting.current = false;
    const timer = setTimeout(() => {
      accepting.current = true;
    }, inputDelayMs);
    return () => clearTimeout(timer);
  }, [inputDelayMs]);

  // Any key enters, except navigation and modifier keys (see isDismissKey).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const onButton = event.target instanceof Element && event.target.closest('button') !== null;
      if (isDismissKey(event, onButton)) finish(onEnter);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [finish, onEnter]);

  return (
    <div className={styles.welcome} role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className={styles.scene}>
        {mode === 'webgl' ? (
          <SceneBoundary fallback={<StaticDisc />} onError={onUnavailable}>
            <Suspense fallback={<StaticDisc />}>
              <DiscScene onUnavailable={onUnavailable} />
            </Suspense>
          </SceneBoundary>
        ) : (
          <StaticDisc />
        )}
      </div>
      <div className={styles.content}>
        <h1 id="welcome-title" className={styles.title}>
          Ghost Tutor — the study disc, resurrected
        </h1>
        <p className={styles.hint}>Press any key to enter.</p>
        <div className={styles.actions}>
          <button ref={primary} type="button" className={styles.primary} onClick={() => finish(onTryDemo)}>
            Try the demo disc
          </button>
          <button type="button" className={styles.secondary} onClick={() => finish(onEnter)}>
            Enter
          </button>
        </div>
      </div>
    </div>
  );
}
