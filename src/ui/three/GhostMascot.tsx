import { Suspense, useId } from 'react';
import { SceneBoundary } from './SceneBoundary';
import { safeLazy } from './safe-lazy';
import type { GhostMood } from './scene-motion';
import { useLazyScene } from './use-lazy-scene';
import styles from './mini.module.css';

/** Still ghost, used whenever the animated one cannot run. Moods show as brightness only, with no motion. */
export function StaticGhost() {
  const halo = `${useId()}-halo`;
  return (
    <svg className={styles.staticGhost} viewBox="0 0 120 120" role="presentation" focusable="false">
      <defs>
        <radialGradient id={halo}>
          <stop offset="0" stopColor="var(--spectral-purple)" stopOpacity="0.85" />
          <stop offset="0.55" stopColor="var(--spectral-purple)" stopOpacity="0.3" />
          <stop offset="1" stopColor="var(--spectral-purple)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="62" r="58" fill={`url(#${halo})`} />
      <path
        d="M30 96V54a30 30 0 0 1 60 0V96q-7.5 13-15 0q-7.5 13-15 0q-7.5 13-15 0q-7.5 13-15 0Z"
        fill="var(--ectoplasm)"
        stroke="var(--bone)"
        strokeOpacity="0.7"
        strokeWidth="1.5"
      />
      <ellipse cx="49" cy="56" rx="4" ry="6" fill="var(--midnight)" />
      <ellipse cx="71" cy="56" rx="4" ry="6" fill="var(--midnight)" />
      <ellipse cx="60" cy="72" rx="3.5" ry="5" fill="var(--midnight)" />
    </svg>
  );
}
/** The three.js code is only fetched when the animated ghost is actually shown. */
const GhostMascotScene = safeLazy(() => import('./GhostMascotScene'), () => <StaticGhost />);

/**
 * The Séance window's small ghost (about 120px). It holds the shared WebGL slot while mounted, so only one
 * extra WebGL context exists at a time, and it releases it when the window closes.
 */
export function GhostMascot({ mood }: { mood: GhostMood }) {
  const { renderWebgl, onUnavailable } = useLazyScene();
  return (
    <div className={styles.mascot} data-mood={mood} aria-hidden="true">
      {renderWebgl ? (
        <SceneBoundary fallback={<StaticGhost />} onError={onUnavailable}>
          <Suspense fallback={<StaticGhost />}>
            <GhostMascotScene mood={mood} onUnavailable={onUnavailable} />
          </Suspense>
        </SceneBoundary>
      ) : (
        <StaticGhost />
      )}
    </div>
  );
}
