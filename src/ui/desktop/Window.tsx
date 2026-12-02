import type { ReactNode } from 'react';
import styles from './desktop.module.css';

interface WindowProps {
  title: string;
  titleId: string;
  children?: ReactNode;
}

export function Window({ title, titleId, children }: WindowProps) {
  return (
    <section className={styles.window} aria-labelledby={titleId}>
      <header className={styles.titleBar}>
        <h1 id={titleId} className={styles.title}>
          {title}
        </h1>
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  );
}
