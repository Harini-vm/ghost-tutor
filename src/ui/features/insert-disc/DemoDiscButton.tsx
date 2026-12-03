import type { DemoDiscState } from './use-demo-disc';
import styles from './insert-disc.module.css';

export const DEMO_BUTTON_LABEL = 'Load demo disc';

/** One-click demo: ingests the bundled biology notes so a first-time user can ask a question at once. */
export function DemoDiscButton({ demo }: { demo: DemoDiscState }) {
  const loading = demo.percent !== null;
  return (
    <div className={styles.demo}>
      {/* aria-disabled, not disabled, so keyboard focus stays on the button while it loads. */}
      <button
        type="button"
        className={styles.button}
        aria-disabled={loading}
        aria-busy={loading}
        onClick={() => void demo.load()}
      >
        {DEMO_BUTTON_LABEL}
      </button>
      {loading && (
        <p role="status">
          Reading demo disc…{' '}
          {/* Shown, but not announced on every step. */}
          <span aria-hidden="true">{demo.percent}%</span>
        </p>
      )}
      {demo.error && (
        <p role="alert" className={styles.error}>
          {demo.error}
        </p>
      )}
    </div>
  );
}
