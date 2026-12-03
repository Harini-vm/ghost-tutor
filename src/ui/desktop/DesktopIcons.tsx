import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import styles from './desktop.module.css';

export interface DesktopIconItem {
  id: string;
  label: string;
  icon: ReactNode;
  onOpen: () => void;
}

/** Small original icon art (32x32), drawn with design tokens. */
const art = { width: 32, height: 32, viewBox: '0 0 32 32', 'aria-hidden': true, focusable: false } as const;

export const InsertDiscIcon = (
  <svg {...art}>
    <circle cx="16" cy="12" r="9" fill="var(--bone)" stroke="var(--pumpkin)" strokeWidth="2" />
    <circle cx="16" cy="12" r="3" fill="var(--midnight)" />
    <path d="M16 22v7m-4-3 4 4 4-4" fill="none" stroke="var(--ectoplasm)" strokeWidth="2.5" />
  </svg>
);

export const MyDiscsIcon = (
  <svg {...art}>
    <path d="M3 9h10l2 3h14v15H3z" fill="var(--pumpkin)" />
    <circle cx="16" cy="20" r="5.5" fill="var(--bone)" />
    <circle cx="16" cy="20" r="1.8" fill="var(--midnight)" />
  </svg>
);

export const DemoDiscIcon = (
  <svg {...art}>
    <circle cx="16" cy="16" r="13" fill="var(--bone)" stroke="var(--ectoplasm)" strokeWidth="2" />
    <path d="M10 22V14a6 6 0 0 1 12 0v8l-2-2-2 2-2-2-2 2-2-2z" fill="var(--midnight)" />
    <circle cx="14" cy="15" r="1.2" fill="var(--bone)" />
    <circle cx="18" cy="15" r="1.2" fill="var(--bone)" />
  </svg>
);

export const AboutIcon = (
  <svg {...art}>
    <path d="M4 5h24v17H15l-6 6v-6H4z" fill="var(--bone)" stroke="var(--pumpkin)" strokeWidth="2" />
    <path d="M13 12a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.1-1.5 2.4" fill="none" stroke="var(--midnight)" strokeWidth="2" />
    <circle cx="16" cy="19.5" r="1.2" fill="var(--midnight)" />
  </svg>
);

/** On touch screens a double-tap is hard, so one tap opens. */
function isCoarsePointer(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Win95-style desktop icons. Click or focus selects, double-click or Enter opens, and the arrow keys move
 * between icons. Every icon is a real button, so the tab order and screen readers work as usual.
 */
export function DesktopIcons({ items }: { items: DesktopIconItem[] }) {
  const hintId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const focusAt = (next: number): void => {
      event.preventDefault();
      buttons.current[(next + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'Enter':
        event.preventDefault();
        items[index]?.onOpen();
        return;
      case 'ArrowDown':
      case 'ArrowRight':
        return focusAt(index + 1);
      case 'ArrowUp':
      case 'ArrowLeft':
        return focusAt(index - 1);
      case 'Home':
        return focusAt(0);
      case 'End':
        return focusAt(items.length - 1);
    }
  }

  return (
    <>
      <span id={hintId} className={styles.visuallyHidden}>
        Press Enter or double-click an icon to open it. Use the arrow keys to move between icons.
      </span>
      <ul className={styles.icons} aria-label="Desktop icons" aria-describedby={hintId}>
        {items.map((item, index) => (
          <li key={item.id}>
            <button
              ref={(el) => {
                buttons.current[index] = el;
              }}
              type="button"
              className={styles.icon}
              data-selected={selected === item.id}
              onFocus={() => setSelected(item.id)}
              onClick={(event) => {
                // A click with detail 0 comes from a keyboard (Space) or a screen reader's activate command,
                // so it opens. A real mouse click only selects, and a double-click opens.
                if (event.detail === 0 || isCoarsePointer()) item.onOpen();
                else setSelected(item.id);
              }}
              onDoubleClick={item.onOpen}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span className={styles.iconArt}>{item.icon}</span>
              <span className={styles.iconLabel}>{item.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
