/** Half the ghost's width in unit space; the body spans x in [-GHOST_HALF_WIDTH, GHOST_HALF_WIDTH]. */
export const GHOST_HALF_WIDTH = 0.6;
export const GHOST_TOP = 0.9;
export const GHOST_BOTTOM = -0.75;

const DOME_CENTER_Y = 0.3;
const HEM_Y = -0.62;
const HEM_DEPTH = 0.1;
const SCALLOPS = 3;

/** Hem height at x: three scallops whose tips hang below the notches. */
function hemY(x: number): number {
  const u = (x + GHOST_HALF_WIDTH) / (2 * GHOST_HALF_WIDTH);
  return HEM_Y + HEM_DEPTH * Math.cos(SCALLOPS * 2 * Math.PI * u);
}

function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}

/** True when (x, y) is inside the ghost silhouette: a dome on a scalloped body, with eye and mouth holes. */
export function insideGhost(x: number, y: number): boolean {
  if (Math.abs(x) > GHOST_HALF_WIDTH) return false;
  const inDome = y >= DOME_CENTER_Y && x * x + (y - DOME_CENTER_Y) ** 2 <= GHOST_HALF_WIDTH ** 2;
  const inBody = y < DOME_CENTER_Y && y >= hemY(x);
  if (!inDome && !inBody) return false;
  const inEye = inEllipse(x, y, -0.22, 0.3, 0.09, 0.13) || inEllipse(x, y, 0.22, 0.3, 0.09, 0.13);
  const inMouth = inEllipse(x, y, 0, 0.0, 0.08, 0.12);
  return !inEye && !inMouth;
}

/** Small deterministic PRNG so the ghost looks the same on every visit. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half the depth of the point cloud, so the ghost has a little thickness when it turns. */
export const GHOST_DEPTH = 0.08;

/**
 * `count` points (x, y, z triples) scattered inside the ghost silhouette. The same seed always gives
 * the same points. Pure and free of three.js, so it can be tested without WebGL.
 */
export function generateGhostPoints(count: number, seed = 1337): Float32Array {
  const random = mulberry32(seed);
  const out = new Float32Array(count * 3);
  let filled = 0;
  while (filled < count) {
    const x = (random() * 2 - 1) * GHOST_HALF_WIDTH;
    const y = GHOST_BOTTOM + random() * (GHOST_TOP - GHOST_BOTTOM);
    const z = (random() * 2 - 1) * GHOST_DEPTH;
    if (!insideGhost(x, y)) continue;
    out[filled * 3] = x;
    out[filled * 3 + 1] = y;
    out[filled * 3 + 2] = z;
    filled += 1;
  }
  return out;
}
