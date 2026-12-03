/**
 * Camera and disc layout for the welcome scene. Pure numbers, no three.js, so the placement can be tested
 * without WebGL.
 *
 * Layout: the scene fills the top ~66% of the screen and the title and buttons sit in the bottom third
 * (see welcome.module.css). The disc centre sits about 60% of the way down the scene, which is about 40%
 * of the viewport height, and its on-screen height stays under 45% of the viewport.
 */

export const CAMERA_FOV_DEG = 35;

/** The disc lies almost flat; its face leans this many degrees from straight up toward the camera. */
export const DISC_TILT_DEG = 25;

/** The camera looks down at the disc from this angle above the horizon. */
export const CAMERA_ELEVATION_DEG = 22;

export const DISC_OUTER_RADIUS = 1.7;
export const DISC_HOLE_RADIUS = 0.3;
/** Outer edge of the clear plastic hub ring around the centre hole. */
export const DISC_HUB_RADIUS = 0.62;

/** Where the disc centre sits, as a fraction of the scene height measured from the top. */
export const DISC_CENTER_FRACTION = 0.6;
/** On-screen disc height as a fraction of the scene height (the scene is at most 66% of the viewport). */
export const DISC_MAX_HEIGHT_FRACTION = 0.62;
/** On-screen disc width as a fraction of the scene width, which only matters on tall, narrow screens. */
export const DISC_MAX_WIDTH_FRACTION = 0.9;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Rotation about X that lays the disc down (its face normal is +Z) and then leans it toward the camera. */
export const DISC_ROTATION_X = -Math.PI / 2 + toRadians(DISC_TILT_DEG);

/** Camera position for a given distance: straight in front of the disc, raised by the elevation angle. */
export function cameraPosition(distance: number): { x: number; y: number; z: number } {
  const elevation = toRadians(CAMERA_ELEVATION_DEG);
  return { x: 0, y: distance * Math.sin(elevation), z: distance * Math.cos(elevation) };
}

/**
 * How open the disc's ellipse looks: the cosine of the angle between its face normal and the direction to
 * the camera. 1 would be face-on, 0 edge-on.
 */
export const DISC_OPENNESS = Math.sin(toRadians(DISC_TILT_DEG + CAMERA_ELEVATION_DEG));

/** Distance from the camera to the disc so the disc fits the height and width limits above. */
export function cameraDistance(aspect: number): number {
  const tanHalfFov = Math.tan(toRadians(CAMERA_FOV_DEG / 2));
  const diameter = 2 * DISC_OUTER_RADIUS;
  const forHeight = (diameter * DISC_OPENNESS) / (2 * tanHalfFov * DISC_MAX_HEIGHT_FRACTION);
  const forWidth = diameter / (2 * tanHalfFov * aspect * DISC_MAX_WIDTH_FRACTION);
  return Math.max(forHeight, forWidth);
}

/**
 * Vertical view offset in pixels for `PerspectiveCamera.setViewOffset`, so the disc centre lands
 * DISC_CENTER_FRACTION of the way down the canvas instead of in the middle.
 */
export function viewOffsetY(heightPx: number): number {
  return (0.5 - DISC_CENTER_FRACTION) * heightPx;
}
