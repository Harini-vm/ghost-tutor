/** How the welcome scene is drawn. */
export type SceneMode = 'webgl' | 'static';

/** Highest devicePixelRatio the 3D scene renders at, so integrated GPUs and phones stay smooth. */
export const MAX_PIXEL_RATIO = 1.5;

/** The animated 3D scene needs WebGL and a user who has not asked for less motion. */
export function chooseSceneMode(options: { reducedMotion: boolean; webgl: boolean }): SceneMode {
  return options.reducedMotion || !options.webgl ? 'static' : 'webgl';
}

/** Clamps devicePixelRatio to [1, MAX_PIXEL_RATIO]; unknown or invalid values count as 1. */
export function cappedPixelRatio(devicePixelRatio: number, cap: number = MAX_PIXEL_RATIO): number {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio < 1) return 1;
  return Math.min(devicePixelRatio, cap);
}

function probeWebGl(createCanvas: () => HTMLCanvasElement): boolean {
  try {
    const canvas = createCanvas();
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

let defaultProbe: boolean | undefined;

/**
 * True when the browser can create a WebGL context. The probe context is released straight away so it does
 * not count against the browser's limit on live contexts. The default probe runs once and is remembered;
 * it reports false right away where WebGL cannot exist (for example jsdom). Pass `createCanvas` to probe
 * a specific canvas (used by tests).
 */
export function hasWebGl(createCanvas?: () => HTMLCanvasElement): boolean {
  if (createCanvas) return probeWebGl(createCanvas);
  if (typeof WebGLRenderingContext === 'undefined') return false;
  defaultProbe ??= probeWebGl(() => document.createElement('canvas'));
  return defaultProbe;
}

/** True when the user has asked the system for less motion. */
export function prefersReducedMotionNow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
/** Keys that only move focus, change modes or drive a screen reader, so they never close the welcome screen. */
const NON_DISMISS_KEYS: ReadonlySet<string> = new Set([
  'Tab', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Insert',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Dead', 'Process',
]);

/**
 * True when a key press should close the welcome screen ("press any key"). Modifier-only keys,
 * navigation keys, shortcuts with Ctrl/Alt/Meta, and held-down repeats are ignored, so screen-reader and
 * browser keys do not skip it. Enter and Space on a focused button press that button instead.
 */
export function isDismissKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'repeat'>,
  onButton: boolean,
): boolean {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return false;
  if (NON_DISMISS_KEYS.has(event.key)) return false;
  if (onButton && (event.key === 'Enter' || event.key === ' ')) return false;
  return true;
}
