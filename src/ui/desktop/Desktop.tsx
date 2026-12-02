import type { ReactNode } from 'react';
import styles from './desktop.module.css';

export function Desktop({ children }: { children: ReactNode }) {
  return (
    <div className={styles.desktop}>
      <main className={styles.workspace}>{children}</main>
      <nav className={styles.tray} aria-label="Tray">
        <span className={styles.trayBrand}>GhostOS 95</span>
      </nav>
    </div>
  );
}
