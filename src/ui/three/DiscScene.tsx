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
  MeshPhysicalMaterial,
  PMREMGenerator,
  Path,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  Shape,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { generateGhostPoints } from './ghost-shape';
import { cappedPixelRatio } from './scene-support';
import styles from './welcome.module.css';

/** Procedural CD-ROM and ghost, drawn with plain three.js. No textures or models are fetched, so it works offline. */

const DISC_OUTER_RADIUS = 1.7;
const DISC_HOLE_RADIUS = 0.3;
const DISC_THICKNESS = 0.05;
const GHOST_POINT_COUNT = 1500;

const RISE_DELAY_S = 0.8;
const RISE_DURATION_S = 3.5;
const GHOST_START_Y = -0.55;
const GHOST_END_Y = 1.1;

/** Decorative hues that are not design tokens: the purple rim light and two rainbow stops on the disc. */
const RIM_PURPLE = '#9b6dff';
const SHEEN_YELLOW = '#ffe14a';
const SHEEN_CYAN = '#4ad7ff';

export interface DiscSceneProps {
  /** Called when WebGL cannot start or the GPU context is lost, so the caller can show the static picture. */
  onUnavailable?: () => void;
}

/** Reads a design token (a CSS custom property) so the scene uses the same palette as the rest of the UI. */
function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  return value || fallback;
}

/** Concentric track rings and a faint rainbow, drawn on a canvas so the spin is visible. */
function makeDiscTexture(): CanvasTexture | null {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size / 2;

  ctx.fillStyle = '#c9cde0';
  ctx.fillRect(0, 0, size, size);

  const conic = ctx.createConicGradient(0, c, c);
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
  stops.forEach((color, i) => conic.addColorStop(i / (stops.length - 1), color));
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = conic;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 1;

  ctx.lineWidth = 1;
  for (let r = 60; r < c; r += 3) {
    ctx.strokeStyle = `rgba(20, 16, 40, ${0.05 + 0.06 * ((r / 3) % 2)})`;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Clear plastic hub around the centre hole.
  const holePx = (DISC_HOLE_RADIUS / DISC_OUTER_RADIUS) * c;
  ctx.fillStyle = 'rgba(240, 240, 255, 0.55)';
  ctx.beginPath();
  ctx.arc(c, c, holePx * 2.2, 0, Math.PI * 2);
  ctx.arc(c, c, holePx, 0, Math.PI * 2, true);
  ctx.fill('evenodd');

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // Extruded caps use shape coordinates as UVs, so map [-R, R] onto [0, 1].
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  const scale = 1 / (2 * DISC_OUTER_RADIUS);
  texture.repeat.set(scale, scale);
  texture.offset.set(0.5, 0.5);
  return texture;
}

/** Soft round sprite for the ghost particles. */
function makeGlowTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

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

    const camera = new PerspectiveCamera(40, 1, 0.1, 60);
    camera.position.set(0, 0.9, 6);

    // Procedural reflections for the metal, with no image files.
    const pmrem = track(new PMREMGenerator(renderer), () => pmrem.dispose());
    const room = track(new RoomEnvironment(), () => room.dispose());
    const envMap = track(pmrem.fromScene(room, 0.04).texture, () => {
      scene.environment = null;
      envMap.dispose();
    });
    scene.environment = envMap;
    scene.environmentIntensity = 0.55;

    const rim = new DirectionalLight(RIM_PURPLE, 4);
    rim.position.set(-3, 2.5, -4);
    scene.add(rim);
    const fill = new DirectionalLight(token('bone', '#ede6d6'), 0.7);
    fill.position.set(3, 1.5, 4);
    scene.add(fill);

    // Disc: a thin extruded ring, so there is a real hole in the middle.
    const shape = new Shape();
    shape.absarc(0, 0, DISC_OUTER_RADIUS, 0, Math.PI * 2, false);
    const hole = new Path();
    hole.absarc(0, 0, DISC_HOLE_RADIUS, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const discGeometry = track(
      new ExtrudeGeometry(shape, { depth: DISC_THICKNESS, bevelEnabled: false, curveSegments: 96 }),
      () => discGeometry.dispose(),
    );
    discGeometry.translate(0, 0, -DISC_THICKNESS / 2);
    const discMap = makeDiscTexture();
    if (discMap) track(discMap, () => discMap.dispose());
    const discMaterial = track(
      new MeshPhysicalMaterial({
        map: discMap,
        metalness: 0.9,
        roughness: 0.22,
        iridescence: 1,
        iridescenceIOR: 1.8,
        iridescenceThicknessRange: [250, 700],
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
      }),
      () => discMaterial.dispose(),
    );
    const discMesh = new Mesh(discGeometry, discMaterial);
    const disc = new Group();
    disc.rotation.x = -1.05;
    disc.position.set(0, -0.9, 0);
    disc.add(discMesh);
    scene.add(disc);

    // Ghost: a point cloud in a ghost silhouette that rises out of the disc.
    const ghostGeometry = track(new BufferGeometry(), () => ghostGeometry.dispose());
    ghostGeometry.setAttribute('position', new BufferAttribute(generateGhostPoints(GHOST_POINT_COUNT), 3));
    const glowTexture = track(makeGlowTexture(), () => glowTexture.dispose());
    const ghostMaterial = track(
      new PointsMaterial({
        map: glowTexture,
        color: new Color(token('ectoplasm', '#7cff6b')).lerp(new Color(0xffffff), 0.45),
        size: 0.075,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
      () => ghostMaterial.dispose(),
    );
    const ghost = new Points(ghostGeometry, ghostMaterial);
    ghost.position.set(0, GHOST_START_Y, 0.1);
    ghost.scale.setScalar(0.3);
    scene.add(ghost);

    function resize(): void {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // Pull the camera back on tall screens so the whole disc stays in view.
      const halfFov = Math.tan(MathUtils.degToRad(camera.fov / 2));
      camera.position.z = Math.max(6, 2.1 / (halfFov * camera.aspect));
      camera.lookAt(0, 0.35, 0);
      camera.updateProjectionMatrix();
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
      discMesh.rotation.z -= dt * 0.55;
      disc.rotation.y = Math.sin(elapsed * 0.4) * 0.12;

      const rise = easeOutCubic(MathUtils.clamp((elapsed - RISE_DELAY_S) / RISE_DURATION_S, 0, 1));
      ghost.position.set(
        0,
        MathUtils.lerp(GHOST_START_Y, GHOST_END_Y, rise) + Math.sin(elapsed * 1.3) * 0.06 * rise,
        MathUtils.lerp(0.1, 0.4, rise),
      );
      ghost.scale.setScalar(MathUtils.lerp(0.3, 1.25, rise));
      ghost.rotation.y = Math.sin(elapsed * 0.7) * 0.3 * rise;
      ghostMaterial.opacity = rise * (0.85 + 0.1 * Math.sin(elapsed * 2));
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
