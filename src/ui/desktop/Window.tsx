import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { windowDomId } from './window-manager';
import styles from './desktop.module.css';

interface WindowProps {
  id: string;
  title: string;
  /** Preferred size in CSS pixels; it shrinks to fit the screen. */
  width: number;
  height: number;
  x: number;
  y: number;
  z: number;
  active: boolean;
  children?: ReactNode;
  /** The body does not scroll; the content manages its own scrolling (used by the Séance). */
  fill?: boolean;
  onClose: () => void;
  /** Brings the window to the front. */
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
}

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;
/** Keeps at least this much of a window on screen so its title bar can always be reached. */
const VISIBLE_MARGIN = 96;

function clamp(x: number, y: number): { x: number; y: number } {
  const maxX = Math.max(0, window.innerWidth - VISIBLE_MARGIN);
  const maxY = Math.max(0, window.innerHeight - VISIBLE_MARGIN);
  return { x: Math.min(Math.max(0, x), maxX), y: Math.min(Math.max(0, y), maxY) };
}

/** A window never reaches closer than this to the taskbar. */
const TASKBAR_GAP = 24;

export function Window({
  id,
  title,
  width,
  height,
  x,
  y,
  z,
  active,
  children,
  fill = false,
  onClose,
  onFocus,
  onMove,
}: WindowProps) {
  const titleId = `${id}-title`;
  const hintId = `${id}-move-hint`;
  const drag = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);

  function onPointerDown(event: PointerEvent<HTMLElement>): void {
    if ((event.target as HTMLElement).closest('button')) return; // the close button is not a drag handle
    drag.current = { pointerX: event.clientX, pointerY: event.clientY, x, y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>): void {
    const start = drag.current;
    if (!start) return;
    const next = clamp(start.x + event.clientX - start.pointerX, start.y + event.clientY - start.pointerY);
    onMove(next.x, next.y);
  }

  function endDrag(event: PointerEvent<HTMLElement>): void {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onTitleKeyDown(event: KeyboardEvent<HTMLElement>): void {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    const next = clamp(x + move[0], y + move[1]);
    onMove(next.x, next.y);
  }

  return (
    <section
      id={windowDomId(id)}
      className={styles.window}
      style={{
        left: x,
        top: y,
        zIndex: z,
        width: `min(${width}px, calc(100% - 1rem))`,
        minHeight: `min(${height}px, calc(100% - ${y}px - ${TASKBAR_GAP}px))`,
        maxHeight: `calc(100% - ${y}px - ${TASKBAR_GAP}px)`,
      }}
      data-active={active}
      aria-labelledby={titleId}
      tabIndex={-1}
      onPointerDown={onFocus}
      onFocus={onFocus}
    >
      <header
        className={styles.titleBar}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <h1 id={titleId} className={styles.title} tabIndex={0} aria-describedby={hintId} onKeyDown={onTitleKeyDown}>
          {title}
        </h1>
        <span id={hintId} className={styles.visuallyHidden}>
          Drag the title bar or use the arrow keys to move this window. Hold Shift to move faster.
        </span>
        <button type="button" className={styles.close} onClick={onClose} aria-label={`Close ${title}`}>
          <span aria-hidden="true">×</span>
        </button>
      </header>
      <div className={fill ? styles.bodyFill : styles.body}>{children}</div>
    </section>
  );
}
