/** Pure motion rules for the small scenes (Insert Disc and the Séance ghost). No three.js, so they are easy to test. */

const clamp01 = (value: number): number => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

/** Slowest and fastest disc spin, in radians per second. */
export const SPIN_MIN = 0.6;
export const SPIN_MAX = 7;

/** Disc spin speed for an ingestion progress between 0 and 1: slow at first, fast near the end. */
export function spinSpeed(progress: number): number {
  return SPIN_MIN + (SPIN_MAX - SPIN_MIN) * clamp01(progress);
}

/** How long the disc takes to slide into the drive slot once it is ready. */
export const SLIDE_SECONDS = 1.2;

const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Slide progress (0 to 1, eased) `seconds` after the disc became ready. */
export function slideProgress(seconds: number): number {
  return easeInOutCubic(clamp01(seconds / SLIDE_SECONDS));
}

export type GhostMood = 'idle' | 'answering' | 'silent';

/** How long the answering swirl and the silent-reply fade each last. */
export const SWIRL_SECONDS = 1.5;
export const SILENT_SECONDS = 1.5;

export interface GhostTargets {
  /** Overall brightness, 0 to 1. */
  opacity: number;
  /** How far the ghost sinks below its resting height, in scene units (0 or negative). */
  sink: number;
  /** Multiplier for the size of each glowing point. */
  sizeScale: number;
}

/** Where the ghost settles for each mood: idle floats, answering is brighter, silent fades and sinks. */
export function ghostTargets(mood: GhostMood): GhostTargets {
  switch (mood) {
    case 'answering':
      return { opacity: 1, sink: 0, sizeScale: 1.25 };
    case 'silent':
      return { opacity: 0.1, sink: -0.45, sizeScale: 0.9 };
    case 'idle':
      return { opacity: 0.6, sink: 0, sizeScale: 1 };
  }
}

/** Peak twist, in radians, of the answering swirl. */
export const SWIRL_PEAK = 3;

/** Swirl twist `seconds` after the ghost started answering: rises, falls, and is exactly 0 after SWIRL_SECONDS. */
export function swirlAmount(seconds: number): number {
  if (!(seconds > 0) || seconds >= SWIRL_SECONDS) return 0;
  return Math.sin((Math.PI * seconds) / SWIRL_SECONDS) * SWIRL_PEAK;
}
