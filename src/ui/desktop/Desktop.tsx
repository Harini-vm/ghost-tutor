import type { ReactNode } from 'react';
import { StartMenu } from './StartMenu';
import type { StartMenuItem } from './StartMenu';
import styles from './desktop.module.css';

interface DesktopProps {
  children: ReactNode;
  /** One taskbar button is shown per open window. */
  windows: { id: string; title: string }[];
  activeId: string | undefined;
  onActivate: (id: string) => void;
  startItems: StartMenuItem[];
}

export function Desktop({ children, windows, activeId, onActivate, startItems }: DesktopProps) {
  return (
    <div className={styles.desktop}>
      <main className={styles.workspace}>{children}</main>
      <nav className={styles.tray} aria-label="Taskbar">
        <StartMenu items={startItems} />
        <ul className={styles.taskList} aria-label="Open windows">
          {windows.map((w) => (
            <li key={w.id} className={styles.taskItem}>
              <button
                type="button"
                className={styles.taskButton}
                aria-pressed={w.id === activeId}
                onClick={() => onActivate(w.id)}
              >
                {w.title}
              </button>
            </li>
          ))}
        </ul>
        <span className={styles.trayBrand}>GhostOS 95</span>
      </nav>
    </div>
  );
}
