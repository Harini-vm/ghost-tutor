import { describe, expect, it } from 'vitest';
import {
  SILENT_SECONDS,
  SLIDE_SECONDS,
  SPIN_MAX,
  SPIN_MIN,
  SWIRL_PEAK,
  SWIRL_SECONDS,
  ghostTargets,
  slideProgress,
  spinSpeed,
  swirlAmount,
} from '../src/ui/three/scene-motion';

describe('spinSpeed (disc spin follows ingestion progress)', () => {
  it('goes from the slowest to the fastest spin as progress goes from 0 to 1', () => {
    expect(spinSpeed(0)).toBe(SPIN_MIN);
    expect(spinSpeed(1)).toBe(SPIN_MAX);
  });

  it('never slows down as progress increases', () => {
    let previous = spinSpeed(0);
    for (let p = 0.05; p <= 1; p += 0.05) {
      const speed = spinSpeed(p);
      expect(speed).toBeGreaterThanOrEqual(previous);
      previous = speed;
    }
  });

  it('clamps out-of-range and invalid progress', () => {
    expect(spinSpeed(-1)).toBe(SPIN_MIN);
    expect(spinSpeed(7)).toBe(SPIN_MAX);
    expect(spinSpeed(Number.NaN)).toBe(SPIN_MIN);
  });
});

describe('slideProgress (disc slides into the drive slot)', () => {
  it('starts at 0, ends at 1 after SLIDE_SECONDS, and stays there', () => {
    expect(slideProgress(0)).toBe(0);
    expect(slideProgress(SLIDE_SECONDS)).toBe(1);
    expect(slideProgress(SLIDE_SECONDS * 5)).toBe(1);
    expect(slideProgress(-1)).toBe(0);
  });

  it('is eased: slow at both ends, fast in the middle, and never goes backwards', () => {
    expect(slideProgress(SLIDE_SECONDS * 0.1)).toBeLessThan(0.1);
    expect(slideProgress(SLIDE_SECONDS * 0.9)).toBeGreaterThan(0.9);
    expect(slideProgress(SLIDE_SECONDS * 0.5)).toBeCloseTo(0.5, 5);
    let previous = 0;
    for (let t = 0; t <= SLIDE_SECONDS; t += SLIDE_SECONDS / 20) {
      expect(slideProgress(t)).toBeGreaterThanOrEqual(previous);
      previous = slideProgress(t);
    }
  });
});

describe('ghost moods', () => {
  it('idle is dim and level, answering is brighter and bigger, silent fades and sinks', () => {
    const idle = ghostTargets('idle');
    const answering = ghostTargets('answering');
    const silent = ghostTargets('silent');
    expect(idle.sink).toBe(0);
    expect(answering.opacity).toBeGreaterThan(idle.opacity);
    expect(answering.sizeScale).toBeGreaterThan(idle.sizeScale);
    expect(silent.opacity).toBeLessThan(idle.opacity);
    expect(silent.sink).toBeLessThan(0);
  });

  it('the swirl lasts 1.5 seconds: it rises, peaks mid-way, and is exactly 0 outside the window', () => {
    expect(SWIRL_SECONDS).toBe(1.5);
    expect(SILENT_SECONDS).toBe(1.5);
    expect(swirlAmount(0)).toBe(0);
    expect(swirlAmount(-0.2)).toBe(0);
    expect(swirlAmount(SWIRL_SECONDS)).toBe(0);
    expect(swirlAmount(10)).toBe(0);
    expect(swirlAmount(SWIRL_SECONDS / 2)).toBeCloseTo(SWIRL_PEAK, 5);
    expect(swirlAmount(0.3)).toBeGreaterThan(0);
    expect(swirlAmount(0.3)).toBeLessThan(swirlAmount(0.75));
  });
});
