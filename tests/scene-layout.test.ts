import { describe, expect, it } from 'vitest';
import { Euler, PerspectiveCamera, Vector3 } from 'three';
import {
  CAMERA_FOV_DEG,
  DISC_OPENNESS,
  DISC_OUTER_RADIUS,
  DISC_ROTATION_X,
  DISC_TILT_DEG,
  cameraDistance,
  cameraPosition,
  viewOffsetY,
} from '../src/ui/three/scene-layout';

/** The welcome scene takes the top 66% of the viewport (see welcome.module.css). */
const SCENE_SHARE = 0.66;

/** Projects the disc rim with the same camera set-up DiscScene uses and measures it on screen. */
function measureDisc(viewportWidth: number, viewportHeight: number) {
  const width = viewportWidth;
  const height = Math.round(viewportHeight * SCENE_SHARE);
  const camera = new PerspectiveCamera(CAMERA_FOV_DEG, width / height, 0.1, 80);
  const position = cameraPosition(cameraDistance(camera.aspect));
  camera.position.set(position.x, position.y, position.z);
  camera.lookAt(0, 0, 0);
  camera.setViewOffset(width, height, 0, viewOffsetY(height), width, height);
  camera.updateMatrixWorld(true);

  const rotation = new Euler(DISC_ROTATION_X, 0, 0);
  const toScreen = (point: Vector3) => {
    const ndc = point.applyEuler(rotation).project(camera);
    return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
  };

  const rim = Array.from({ length: 180 }, (_, i) => {
    const angle = (i / 180) * Math.PI * 2;
    return toScreen(new Vector3(Math.cos(angle) * DISC_OUTER_RADIUS, Math.sin(angle) * DISC_OUTER_RADIUS, 0));
  });
  const centre = toScreen(new Vector3(0, 0, 0));
  const ys = rim.map((p) => p.y);
  const xs = rim.map((p) => p.x);
  return {
    centreFromTop: centre.y / viewportHeight,
    top: Math.min(...ys) / viewportHeight,
    bottom: Math.max(...ys) / viewportHeight,
    heightShare: (Math.max(...ys) - Math.min(...ys)) / viewportHeight,
    widthShare: (Math.max(...xs) - Math.min(...xs)) / viewportWidth,
    left: Math.min(...xs),
    right: Math.max(...xs),
  };
}

describe('welcome scene layout', () => {
  it.each([
    [1920, 1080],
    [1366, 768],
  ])('at %ix%i the disc is centred about 40%% from the top and fits within 45%% of the height', (w, h) => {
    const disc = measureDisc(w, h);
    expect(disc.centreFromTop).toBeGreaterThan(0.37);
    expect(disc.centreFromTop).toBeLessThan(0.43);
    expect(disc.heightShare).toBeLessThanOrEqual(0.45);
    // The disc never reaches the bottom third, where the title and buttons sit.
    expect(disc.bottom).toBeLessThan(1 - 0.34);
    expect(disc.top).toBeGreaterThan(0);
    expect(disc.left).toBeGreaterThan(0);
    expect(disc.right).toBeLessThan(w);
  });

  it('keeps the whole disc on screen and above the text on a phone-sized portrait viewport', () => {
    const disc = measureDisc(390, 844);
    expect(disc.left).toBeGreaterThanOrEqual(0);
    expect(disc.right).toBeLessThanOrEqual(390);
    expect(disc.bottom).toBeLessThan(1 - 0.34);
    expect(disc.top).toBeGreaterThan(0);
    expect(disc.widthShare).toBeLessThanOrEqual(0.92);
  });

  it('leans the disc about 25 degrees toward the camera so its face is visible', () => {
    expect(DISC_TILT_DEG).toBe(25);
    // Laid flat, then tipped 25 degrees: -90 + 25 = -65 degrees about X.
    expect((DISC_ROTATION_X * 180) / Math.PI).toBeCloseTo(-65, 5);
    // The face is clearly visible: the ellipse is more than 60% as tall as it is wide.
    expect(DISC_OPENNESS).toBeGreaterThan(0.6);
  });

  it('pulls the camera back further on narrower screens', () => {
    expect(cameraDistance(0.5)).toBeGreaterThan(cameraDistance(1.5));
    expect(cameraDistance(1.5)).toBeGreaterThanOrEqual(cameraDistance(2.7));
  });
});
