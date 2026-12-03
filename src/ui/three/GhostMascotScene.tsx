import { useEffect, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  SRGBColorSpace,
} from 'three';
import { makeGlowTexture, token } from './DiscScene';
import { GHOST_BOTTOM, GHOST_TOP, generateGhostPoints } from './ghost-shape';
import { runScene } from './scene-base';
import type { SceneKit, SceneSetup } from './scene-base';
import { ghostTargets, swirlAmount } from './scene-motion';
import type { GhostMood } from './scene-motion';
import { prefersReducedMotionNow } from './scene-support';
import styles from './mini.module.css';

/**
 * The small ghost in the Séance window's corner: the same purple-to-green point cloud as the welcome scene.
 * Idle it floats; while answering it is brighter and swirls for SWIRL_SECONDS; on a silent reply it fades
 * and sinks, then returns to idle when the mood does.
 */

const POINT_COUNT = 1100;
/** Point size and brightness are tuned for a ~120px canvas. */
const POINT_SIZE = 0.3;
/** 2.5x the first version (0.2), which was nearly invisible on the dark window. */
const POINT_INTENSITY = 0.9;
const GHOST_SCALE = 0.95;
/** Soft purple halo behind the ghost: its colour, peak strength and size in scene units. */
const HALO_PURPLE = '#9b6dff';
const HALO_RGB = '155, 109, 255';
const HALO_OPACITY = 0.75;
const HALO_SIZE = 2.8;
/** Swirl centre in the ghost's own space, and how far from it the twist fades out. */
const SWIRL_CENTRE_Y = 0.1;
const SWIRL_RADIUS = 0.9;

export interface GhostMascotSceneProps {
  mood: GhostMood;
  /** Called when WebGL cannot start or the GPU context is lost, so the caller can show the static picture. */
  onUnavailable?: () => void;
}

/** Per-point colours: purple at the hem to spectral green at the head, with no white wash so both ends read. */
function makeMascotColours(positions: Float32Array): Float32Array {
  const purple = new Color(HALO_PURPLE);
  const green = new Color(token('ectoplasm', '#7cff6b'));
  const mixed = new Color();
  const colours = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const t = MathUtils.clamp(((positions[i + 1] ?? 0) - GHOST_BOTTOM) / (GHOST_TOP - GHOST_BOTTOM), 0, 1);
    mixed.copy(purple).lerp(green, MathUtils.smoothstep(t, 0.15, 0.85));
    colours[i] = mixed.r * POINT_INTENSITY;
    colours[i + 1] = mixed.g * POINT_INTENSITY;
    colours[i + 2] = mixed.b * POINT_INTENSITY;
  }
  return colours;
}

/** Radial gradient for the halo: purple in the middle, fading to nothing at the edge. */
function makeHaloTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, `rgba(${HALO_RGB}, 0.9)`);
    gradient.addColorStop(0.5, `rgba(${HALO_RGB}, 0.35)`);
    gradient.addColorStop(1, `rgba(${HALO_RGB}, 0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function buildGhostScene(kit: SceneKit, live: { current: GhostMood }): SceneSetup {
  const { scene, track } = kit;

  const base = generateGhostPoints(POINT_COUNT);
  const positions = new Float32Array(base);
  const geometry = track(new BufferGeometry(), () => geometry.dispose());
  const positionAttribute = new BufferAttribute(positions, 3);
  positionAttribute.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('color', new BufferAttribute(makeMascotColours(base), 3));
  const glow = track(makeGlowTexture(), () => glow.dispose());
  const material = track(
    new PointsMaterial({
      map: glow,
      vertexColors: true,
      size: POINT_SIZE,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
    () => material.dispose(),
  );
  // Purple halo on a plane just behind the ghost.
  const haloTexture = track(makeHaloTexture(), () => haloTexture.dispose());
  const haloGeometry = track(new PlaneGeometry(HALO_SIZE, HALO_SIZE), () => haloGeometry.dispose());
  const haloMaterial = track(
    new MeshBasicMaterial({
      map: haloTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
    () => haloMaterial.dispose(),
  );
  const halo = new Mesh(haloGeometry, haloMaterial);
  halo.position.set(0, 0.05, -0.5);
  scene.add(halo);

  const ghost = new Points(geometry, material);
  ghost.scale.setScalar(GHOST_SCALE);
  // Positions are rewritten during the swirl, so the original bounding sphere would be wrong.
  ghost.frustumCulled = false;
  scene.add(ghost);

  const camera = new PerspectiveCamera(30, 1, 0.1, 30);
  camera.position.set(0, 0.05, 5.2);
  camera.lookAt(0, 0.05, 0);

  const current = { opacity: 0, sink: 0, sizeScale: 1 };
  let lastMood: GhostMood = 'idle';
  let moodSince = 0;
  let swirling = false;

  function writeSwirl(amount: number): void {
    for (let i = 0; i < base.length; i += 3) {
      const x = base[i] ?? 0;
      const y = (base[i + 1] ?? 0) - SWIRL_CENTRE_Y;
      // Points near the centre twist the most, so the ghost winds up like a little whirlpool.
      const falloff = 1 - Math.min(Math.hypot(x, y) / SWIRL_RADIUS, 1);
      const angle = amount * falloff;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      positions[i] = x * cos - y * sin;
      positions[i + 1] = x * sin + y * cos + SWIRL_CENTRE_Y;
    }
    positionAttribute.needsUpdate = true;
  }

  return {
    camera,
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    update(dt, elapsed) {
      const mood = live.current;
      if (mood !== lastMood) {
        lastMood = mood;
        moodSince = elapsed;
      }

      // Ease toward the mood's targets, so changes fade instead of snapping.
      const target = ghostTargets(mood);
      const ease = 1 - Math.exp(-dt * 2.6);
      current.opacity += (target.opacity - current.opacity) * ease;
      current.sink += (target.sink - current.sink) * ease;
      current.sizeScale += (target.sizeScale - current.sizeScale) * ease;

      ghost.position.y = Math.sin(elapsed * 1.3) * 0.05 + current.sink;
      ghost.rotation.z = Math.sin(elapsed * 0.9) * 0.04;
      material.size = POINT_SIZE * current.sizeScale;
      // A slight flicker, about 6%.
      material.opacity = current.opacity * (0.94 + 0.06 * Math.sin(elapsed * 7));
      // The halo follows the ghost: it dims and sinks with it, but never disappears completely.
      haloMaterial.opacity = HALO_OPACITY * (0.35 + 0.65 * current.opacity);
      halo.position.y = 0.05 + current.sink * 0.5;

      const amount = mood === 'answering' ? swirlAmount(elapsed - moodSince) : 0;
      if (amount > 0) {
        writeSwirl(amount);
        swirling = true;
      } else if (swirling) {
        // Swirl just ended (or the mood changed): put every point back exactly.
        positions.set(base);
        positionAttribute.needsUpdate = true;
        swirling = false;
      }
    },
  };
}

/** A 120px ghost. Decorative, so it is hidden from assistive technology. */
export default function GhostMascotScene({ mood, onUnavailable }: GhostMascotSceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<GhostMood>(mood);

  // The animation reads the latest mood every frame, so a mood change never rebuilds the scene.
  useEffect(() => {
    live.current = mood;
  });

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    // The caller should already pick the static picture for reduced motion; this keeps the scene safe if it doesn't.
    if (prefersReducedMotionNow()) {
      onUnavailable?.();
      return;
    }
    let teardown: (() => void) | undefined;
    try {
      teardown = runScene(container, () => onUnavailable?.(), (kit) => buildGhostScene(kit, live));
    } catch {
      onUnavailable?.();
      return;
    }
    return () => teardown?.();
  }, [onUnavailable]);

  return <div ref={host} className={styles.host} aria-hidden="true" />;
}

