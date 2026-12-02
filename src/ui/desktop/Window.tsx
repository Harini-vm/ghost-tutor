import type { ReactNode } from 'react';
import styles from './desktop.module.css';

interface WindowProps {
  title: string;
  titleId: string;
  children?: ReactNode;
  /** When provided, a Close button is shown in the title bar. */
  onClose?: () => void;
}

export function Window({ title, titleId, children, onClose }: WindowProps) {
  return (
    <section className={styles.window} aria-labelledby={titleId}>
      <header className={styles.titleBar}>
        <h1 id={titleId} className={styles.title}>
          {title}
        </h1>
        {onClose && (
          <button type="button" className={styles.close} onClick={onClose} aria-label={`Close ${title}`}>
            ×
          </button>
        )}
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  );
}
