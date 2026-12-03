import { useEffect, useRef } from 'react';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PMREMGenerator,
  Path,
  PerspectiveCamera,
  PointLight,
  Points,
  PointsMaterial,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  Shape,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GHOST_BOTTOM, GHOST_TOP, generateGhostPoints } from './ghost-shape';
import {
  CAMERA_FOV_DEG,
  DISC_HOLE_RADIUS,
  DISC_HUB_RADIUS,
  DISC_OUTER_RADIUS,
  DISC_ROTATION_X,
  cameraDistance,
  cameraPosition,
  viewOffsetY,
} from './scene-layout';
import { cappedPixelRatio } from './scene-support';
import styles from './welcome.module.css';

/** Procedural CD-ROM and ghost, drawn with plain three.js. No textures or models are fetched, so it works offline. */

const DISC_THICKNESS = 0.05;
const GHOST_POINT_COUNT = 1500;

/** Ghost tuning. Points are soft additive sprites, so these three set how bright and blobby the ghost looks. */
const GHOST_POINT_SIZE = 0.1;
const GHOST_INTENSITY = 0.2;
const GHOST_MAX_OPACITY = 0.9;
/** Final ghost size relative to its unit-space silhouette, and the gap between its hem and the hole at rest. */
const GHOST_SCALE = 0.9;
const GHOST_START_SCALE = 0.25;
const GHOST_HOVER_GAP = 0.18;
const GHOST_START_GAP = -0.12;

const RISE_DELAY_S = 0.8;
const RISE_DURATION_S = 3.2;

/** Decorative hues that are not design tokens: the purple rim light, the ghost's base colour and two sheen stops. */
const RIM_PURPLE = '#9b6dff';
const SHEEN_YELLOW = '#ffe14a';
const SHEEN_CYAN = '#4ad7ff';

export interface DiscSceneProps {
  /** Called when WebGL cannot start or the GPU context is lost, so the caller can show the static picture. */
  onUnavailable?: () => void;
}

/** Reads a design token (a CSS custom property) so the scene uses the same palette as the rest of the UI. */
export function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  return value || fallback;
}

/** Maps the extruded disc's shape-space UVs ([-R, R]) onto a texture that covers the full disc. */
function fitToDisc(texture: CanvasTexture): void {
  const scale = 1 / (2 * DISC_OUTER_RADIUS);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(scale, scale);
  texture.offset.set(0.5, 0.5);
  texture.anisotropy = 4;
}

/**
 * Colour map (faint rainbow, hub, track rings) and bump map (fine concentric tracks that catch the moving
 * light), both drawn procedurally on canvases.
 */
export function makeDiscTextures(size = 1024): { map: CanvasTexture; bump: CanvasTexture } | null {
  const c = size / 2;
  const pxPerUnit = c / DISC_OUTER_RADIUS;
  const hubPx = DISC_HUB_RADIUS * pxPerUnit;

  const colour = document.createElement('canvas');
  const bump = document.createElement('canvas');
  colour.width = colour.height = bump.width = bump.height = size;
  const cctx = colour.getContext('2d');
  const bctx = bump.getContext('2d');
  if (!cctx || !bctx) return null;

  // Colour: silver base with a faint rainbow wedge pattern that turns with the disc.
  cctx.fillStyle = '#cfd3e6';
  cctx.fillRect(0, 0, size, size);
  const conic = cctx.createConicGradient(0, c, c);
  const pumpkin = token('pumpkin', '#ff7a1a');
  const stops = [
    pumpkin,
    SHEEN_YELLOW,
    token('ectoplasm', '#7cff6b'),
    SHEEN_CYAN,
    RIM_PURPLE,
    token('blood', '#e5484d'),
    pumpkin,
  ];
  stops.forEach((stop, i) => conic.addColorStop(i / (stops.length - 1), stop));
  cctx.globalAlpha = 0.24;
  cctx.fillStyle = conic;
  cctx.fillRect(0, 0, size, size);
  cctx.globalAlpha = 1;

  // Bump: flat grey, then fine alternating tracks outside the hub.
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  cctx.lineWidth = 3;
  bctx.lineWidth = 3;
  for (let r = hubPx + 14, i = 0; r < c - 8; r += 6, i++) {
    cctx.strokeStyle = i % 2 === 0 ? 'rgba(20, 16, 40, 0.16)' : 'rgba(255, 255, 255, 0.10)';
    cctx.beginPath();
    cctx.arc(c, c, r, 0, Math.PI * 2);
    cctx.stroke();
    bctx.strokeStyle = i % 2 === 0 ? '#6c6c6c' : '#969696';
    bctx.beginPath();
    bctx.arc(c, c, r, 0, Math.PI * 2);
    bctx.stroke();
  }

  // Dark groove where the data area starts, and a bright lip at the outer edge.
  cctx.strokeStyle = 'rgba(20, 16, 40, 0.55)';
  cctx.lineWidth = 5;
  cctx.beginPath();
  cctx.arc(c, c, hubPx + 6, 0, Math.PI * 2);
  cctx.stroke();
  cctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  cctx.lineWidth = 4;
  cctx.beginPath();
  cctx.arc(c, c, c - 3, 0, Math.PI * 2);
  cctx.stroke();

  const map = new CanvasTexture(colour);
  map.colorSpace = SRGBColorSpace;
  fitToDisc(map);
  const bumpMap = new CanvasTexture(bump);
  fitToDisc(bumpMap);
  return { map, bump: bumpMap };
}

/** Soft round sprite for the ghost particles. */
export function makeGlowTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.5)');
    gradient.addColorStop(0.65, 'rgba(255, 255, 255, 0.12)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Per-point colours that fade from soft purple at the hem to spectral green at the head. */
export function makeGhostColours(positions: Float32Array, intensity = GHOST_INTENSITY): Float32Array {
  const purple = new Color(RIM_PURPLE).lerp(new Color(0xffffff), 0.2);
  const green = new Color(token('ectoplasm', '#7cff6b')).lerp(new Color(0xffffff), 0.3);
  const mixed = new Color();
  const colours = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const t = MathUtils.clamp(((positions[i + 1] ?? 0) - GHOST_BOTTOM) / (GHOST_TOP - GHOST_BOTTOM), 0, 1);
    mixed.copy(purple).lerp(green, t);
    colours[i] = mixed.r * intensity;
    colours[i + 1] = mixed.g * intensity;
    colours[i + 2] = mixed.b * intensity;
  }
  return colours;
}

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const smoothstep = (t: number): number => t * t * (3 - 2 * t);

/**
 * Builds the scene inside `container` and starts rendering. Returns a function that tears everything
 * down. If setup throws part-way, everything created so far is disposed before the error propagates.
 */
function startScene(container: HTMLElement, onContextLost: () => void): () => void {
  const disposers: (() => void)[] = [];
  /** Registers a cleanup to run (newest first) on teardown, and returns the item for chaining. */
  const track = <T,>(item: T, dispose: () => void): T => {
    disposers.push(dispose);
    return item;
  };
  const teardown = (): void => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };

  try {
    const renderer = track(new WebGLRenderer({ antialias: true, powerPreference: 'low-power' }), () => {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    });
    renderer.setPixelRatio(cappedPixelRatio(window.devicePixelRatio));
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    const canvas = renderer.domElement;
    container.appendChild(canvas);

    const scene = new Scene();
    scene.background = new Color(token('midnight', '#0e0b16'));

    const camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 80);

    // Procedural reflections for the metal, with no image files.
    const pmrem = track(new PMREMGenerator(renderer), () => pmrem.dispose());
    const room = track(new RoomEnvironment(), () => room.dispose());
    const envMap = track(pmrem.fromScene(room, 0.04).texture, () => {
      scene.environment = null;
      envMap.dispose();
    });
    scene.environment = envMap;
    scene.environmentIntensity = 0.5;

    const rim = new DirectionalLight(RIM_PURPLE, 4);
    rim.position.set(-3, 2.5, -4);
    scene.add(rim);
    const fill = new DirectionalLight(token('bone', '#ede6d6'), 0.6);
    fill.position.set(3, 1.5, 4);
    scene.add(fill);
    // A white light circling the disc, so highlights glide across the tracks like light on a real CD.
    const sweepLight = new PointLight(0xffffff, 45, 0, 2);
    scene.add(sweepLight);

    // Disc: a thin extruded ring, so there is a real hole in the middle.
    const shape = new Shape();
    shape.absarc(0, 0, DISC_OUTER_RADIUS, 0, Math.PI * 2, false);
    const hole = new Path();
    hole.absarc(0, 0, DISC_HOLE_RADIUS, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const discGeometry = track(
      new ExtrudeGeometry(shape, { depth: DISC_THICKNESS, bevelEnabled: false, curveSegments: 128 }),
      () => discGeometry.dispose(),
    );
    discGeometry.translate(0, 0, -DISC_THICKNESS / 2);
    const textures = makeDiscTextures();
    if (textures) {
      track(textures.map, () => textures.map.dispose());
      track(textures.bump, () => textures.bump.dispose());
    }
    const discMaterial = track(
      new MeshPhysicalMaterial({
        map: textures?.map ?? null,
        bumpMap: textures?.bump ?? null,
        bumpScale: 1.5,
        metalness: 0.85,
        roughness: 0.28,
        iridescence: 1,
        iridescenceIOR: 1.8,
        iridescenceThicknessRange: [250, 700],
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
      }),
      () => discMaterial.dispose(),
    );
    const discMesh = new Mesh(discGeometry, discMaterial);

    // Clear plastic hub ring around the hole, with a bright edge where the data area begins.
    const hubGeometry = track(new RingGeometry(DISC_HOLE_RADIUS + 0.01, DISC_HUB_RADIUS, 96), () =>
      hubGeometry.dispose(),
    );
    const hubMaterial = track(
      new MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: 0,
        roughness: 0.08,
        clearcoat: 1,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
      () => hubMaterial.dispose(),
    );
    const hub = new Mesh(hubGeometry, hubMaterial);
    hub.position.z = DISC_THICKNESS / 2 + 0.003;
    const hubEdgeGeometry = track(new RingGeometry(DISC_HUB_RADIUS - 0.012, DISC_HUB_RADIUS + 0.012, 96), () =>
      hubEdgeGeometry.dispose(),
    );
    const hubEdgeMaterial = track(
      new MeshBasicMaterial({
        color: token('bone', '#ede6d6'),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
      () => hubEdgeMaterial.dispose(),
    );
    const hubEdge = new Mesh(hubEdgeGeometry, hubEdgeMaterial);
    hubEdge.position.z = DISC_THICKNESS / 2 + 0.005;

    // The disc lies nearly flat and leans toward the camera; only the mesh spins, the hub stays still.
    const disc = new Group();
    disc.rotation.x = DISC_ROTATION_X;
    disc.add(discMesh, hub, hubEdge);
    scene.add(disc);

    // Ghost: a point cloud in a ghost silhouette that rises out of the hole and hovers above the disc.
    const ghostPositions = generateGhostPoints(GHOST_POINT_COUNT);
    const ghostGeometry = track(new BufferGeometry(), () => ghostGeometry.dispose());
    ghostGeometry.setAttribute('position', new BufferAttribute(ghostPositions, 3));
    ghostGeometry.setAttribute('color', new BufferAttribute(makeGhostColours(ghostPositions), 3));
    const glowTexture = track(makeGlowTexture(), () => glowTexture.dispose());
    const ghostMaterial = track(
      new PointsMaterial({
        map: glowTexture,
        vertexColors: true,
        size: GHOST_POINT_SIZE,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
      () => ghostMaterial.dispose(),
    );
    const ghost = new Points(ghostGeometry, ghostMaterial);
    ghost.scale.setScalar(GHOST_START_SCALE);
    ghost.position.set(0, GHOST_START_GAP - GHOST_BOTTOM * GHOST_START_SCALE, 0);
    scene.add(ghost);

    function resize(): void {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      const position = cameraPosition(cameraDistance(camera.aspect));
      camera.position.set(position.x, position.y, position.z);
      camera.lookAt(0, 0, 0);
      // Shift the picture so the disc sits in the upper middle, leaving the lower part of the canvas for the ghost's glow.
      camera.setViewOffset(width, height, 0, viewOffsetY(height), width, height);
    }
    const resizeObserver = track(new ResizeObserver(resize), () => resizeObserver.disconnect());
    resizeObserver.observe(container);
    resize();

    let elapsed = 0;
    let last = 0;
    let frameId = 0;
    let running = false;

    function update(dt: number): void {
      elapsed += dt;
      discMesh.rotation.z -= dt * 0.6;
      disc.rotation.y = Math.sin(elapsed * 0.4) * 0.06;

      // Sheen: the interference colours drift while the light circles the disc.
      discMaterial.iridescenceThicknessRange = [220 + 120 * Math.sin(elapsed * 0.7), 620 + 120 * Math.sin(elapsed * 0.5 + 1)];
      sweepLight.position.set(Math.cos(elapsed * 0.9) * 2.8, 1.6, Math.sin(elapsed * 0.9) * 2.8);

      // Ghost: rises through the hole first, then grows as it clears the disc, then hovers and bobs.
      const rise = easeOutCubic(MathUtils.clamp((elapsed - RISE_DELAY_S) / RISE_DURATION_S, 0, 1));
      const grow = smoothstep(MathUtils.clamp((rise - 0.3) / 0.7, 0, 1));
      const scale = MathUtils.lerp(GHOST_START_SCALE, GHOST_SCALE, grow);
      const gap = MathUtils.lerp(GHOST_START_GAP, GHOST_HOVER_GAP, rise);
      const bob = Math.sin(elapsed * 1.4) * 0.05 * rise;
      ghost.scale.setScalar(scale);
      ghost.position.set(0, gap - GHOST_BOTTOM * scale + bob, 0.1 * rise);
      // A slight, slow flicker: opacity varies by about 12%.
      const flicker = 0.88 + 0.12 * Math.sin(elapsed * 9 + Math.sin(elapsed * 3.7) * 2);
      ghostMaterial.opacity = GHOST_MAX_OPACITY * rise * flicker;
    }

    function frame(now: number): void {
      frameId = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      update(dt);
      renderer.render(scene, camera);
    }

    function start(): void {
      if (running || document.hidden) return;
      running = true;
      last = performance.now();
      frameId = requestAnimationFrame(frame);
    }

    function stop(): void {
      running = false;
      cancelAnimationFrame(frameId);
    }
    track(null, stop);

    // No point drawing frames nobody can see.
    const onVisibilityChange = (): void => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    track(null, () => document.removeEventListener('visibilitychange', onVisibilityChange));

    const onContextLostEvent = (event: Event): void => {
      event.preventDefault();
      stop();
      onContextLost();
    };
    canvas.addEventListener('webglcontextlost', onContextLostEvent);
    track(null, () => canvas.removeEventListener('webglcontextlost', onContextLostEvent));

    start();
    return teardown;
  } catch (error) {
    teardown();
    throw error;
  }
}

/** Full-size animated disc and rising ghost. Decorative, so it is hidden from assistive technology. */
export default function DiscScene({ onUnavailable }: DiscSceneProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    // The caller should already pick the static picture for reduced motion; this keeps the scene safe if it doesn't.
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onUnavailable?.();
      return;
    }
    let teardown: (() => void) | undefined;
    try {
      teardown = startScene(container, () => onUnavailable?.());
    } catch {
      onUnavailable?.();
      return;
    }
    return () => teardown?.();
  }, [onUnavailable]);

  return <div ref={host} className={styles.canvasHost} aria-hidden="true" />;
}
