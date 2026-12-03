import { Suspense, useEffect, useId } from 'react';
import type { IngestDiscSceneProps } from './IngestDiscScene';
import { SceneBoundary } from './SceneBoundary';
import { safeLazy } from './safe-lazy';
import { useLazyScene } from './use-lazy-scene';
import styles from './mini.module.css';

/** Still picture of the disc and drive. When `ready`, the disc has already gone into the slot. */
export function StaticMiniDisc({ ready }: { ready: boolean }) {
  const sheen = `${useId()}-sheen`;
  return (
    <svg className={styles.staticMini} viewBox="0 0 200 200" role="presentation" focusable="false">
      <defs>
        <linearGradient id={sheen} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--pumpkin)" />
          <stop offset="0.35" stopColor="var(--bone)" />
          <stop offset="0.65" stopColor="var(--ectoplasm)" />
          <stop offset="1" stopColor="var(--pumpkin)" />
        </linearGradient>
      </defs>
      {!ready && (
        <g>
          <circle cx="100" cy="74" r="58" fill={`url(#${sheen})`} stroke="var(--bone)" strokeWidth="2" />
          <circle cx="100" cy="74" r="30" fill="none" stroke="var(--midnight)" strokeOpacity="0.3" strokeWidth="2" />
          <circle cx="100" cy="74" r="20" fill="var(--bone)" opacity="0.7" />
          <circle cx="100" cy="74" r="9" fill="var(--midnight)" />
        </g>
      )}
      <rect x="22" y="132" width="156" height="52" rx="4" fill="var(--surface)" stroke="var(--bevel-light)" strokeWidth="2" />
      <rect x="34" y="131" width="132" height="4" fill="var(--pumpkin)" />
    </svg>
  );
}

/** Used when the 3D chunk cannot be loaded: show the still picture and report that the disc has settled. */
function FailedScene({ ready, onSlid }: IngestDiscSceneProps) {
  useEffect(() => {
    if (ready) onSlid?.();
  }, [ready, onSlid]);
  return <StaticMiniDisc ready={ready} />;
}

/** The three.js code is only fetched when the animated disc is actually shown. */
const IngestDiscScene = safeLazy(() => import('./IngestDiscScene'), FailedScene);

interface IngestDiscProps {
  /** Ingestion progress from 0 to 1. */
  progress: number;
  /** True once the disc is fully read. */
  ready: boolean;
  /**
   * Called once the disc has settled in the drive: after the slide animation, or straight away when the
   * animation cannot run (reduced motion, no WebGL, or another scene already uses the WebGL slot).
   */
  onSettled?: () => void;
}

/** A spinning disc (about 200px) for the Insert Disc window; the spin speed follows `progress`. */
export function IngestDisc({ progress, ready, onSettled }: IngestDiscProps) {
  const { renderWebgl, onUnavailable } = useLazyScene();

  useEffect(() => {
    if (!renderWebgl && ready) onSettled?.();
  }, [renderWebgl, ready, onSettled]);

  return (
    <div className={styles.ingestDisc} aria-hidden="true">
      {renderWebgl ? (
        <SceneBoundary fallback={<StaticMiniDisc ready={ready} />} onError={onUnavailable}>
          <Suspense fallback={<StaticMiniDisc ready={false} />}>
            <IngestDiscScene progress={progress} ready={ready} onSlid={onSettled} onUnavailable={onUnavailable} />
          </Suspense>
        </SceneBoundary>
      ) : (
        <StaticMiniDisc ready={ready} />
      )}
    </div>
  );
}
