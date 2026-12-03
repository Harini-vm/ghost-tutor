import type { ReactNode } from 'react';
import { DesktopIcons } from './DesktopIcons';
import type { DesktopIconItem } from './DesktopIcons';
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
  icons: DesktopIconItem[];
  /** Whether the decorative CRT scanlines are on. */
  effects: boolean;
  onToggleEffects: () => void;
}

export function Desktop({
  children,
  windows,
  activeId,
  onActivate,
  startItems,
  icons,
  effects,
  onToggleEffects,
}: DesktopProps) {
  return (
    <div className={styles.desktop} data-effects={effects ? 'on' : 'off'}>
      <main className={styles.workspace}>
        <div className={styles.wallpaper} aria-hidden="true">
          <div className={styles.logo}>
            <svg viewBox="0 0 120 120" focusable="false">
              <path d="M30 96V54a30 30 0 0 1 60 0V96q-7.5 13-15 0q-7.5 13-15 0q-7.5 13-15 0q-7.5 13-15 0Z" />
            </svg>
            <span>Ghost Tutor</span>
          </div>
          <div className={styles.scanlines} />
        </div>
        <DesktopIcons items={icons} />
        {children}
      </main>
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
        <button type="button" className={styles.effectsToggle} aria-pressed={effects} onClick={onToggleEffects}>
          CRT effects
        </button>
        <span className={styles.trayBrand}>GhostOS 95</span>
      </nav>
    </div>
  );
}
