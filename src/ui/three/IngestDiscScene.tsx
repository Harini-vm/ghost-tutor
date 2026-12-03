import { useEffect, useRef } from 'react';
import {
  BoxGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PerspectiveCamera,
  PointLight,
  RingGeometry,
  Shape,
} from 'three';
import { makeDiscTextures, token } from './DiscScene';
import { addRoomEnvironment, runScene } from './scene-base';
import type { SceneKit, SceneSetup } from './scene-base';
import { DISC_HOLE_RADIUS, DISC_HUB_RADIUS, DISC_OUTER_RADIUS } from './scene-layout';
import { SLIDE_SECONDS, slideProgress, spinSpeed } from './scene-motion';
import { prefersReducedMotionNow } from './scene-support';
import styles from './mini.module.css';

/**
 * The Insert Disc picture: a small copy of the welcome disc that spins faster as ingestion progresses, then
 * slides down into a drive slot when it is ready. Loaded on demand, like the welcome scene.
 */

const DISC_SCALE = 0.6;
const DISC_THICKNESS = 0.05;
const SLOT_TOP_Y = -1.25;
const SLIDE_DISTANCE = 2.4;
const RIM_PURPLE = '#9b6dff';

export interface IngestDiscSceneProps {
  /** Ingestion progress from 0 to 1; sets how fast the disc spins. */
  progress: number;
  /** True once the disc is fully read; the disc then slides into the slot. */
  ready: boolean;
  /** Called once, when the disc has finished sliding into the slot. */
  onSlid?: () => void;
  /** Called when WebGL cannot start or the GPU context is lost, so the caller can show the static picture. */
  onUnavailable?: () => void;
}

interface Live {
  progress: number;
  ready: boolean;
  onSlid: (() => void) | undefined;
}

function buildIngestScene(kit: SceneKit, live: { current: Live }): SceneSetup {
  const { scene, track } = kit;
  addRoomEnvironment(kit, 0.5);

  const rim = new DirectionalLight(RIM_PURPLE, 4);
  rim.position.set(-3, 2.5, -4);
  scene.add(rim);
  const sweep = new PointLight(0xffffff, 18, 0, 2);
  scene.add(sweep);

  // The disc, with a real centre hole.
  const shape = new Shape();
  shape.absarc(0, 0, DISC_OUTER_RADIUS, 0, Math.PI * 2, false);
  const hole = new Path();
  hole.absarc(0, 0, DISC_HOLE_RADIUS, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = track(
    new ExtrudeGeometry(shape, { depth: DISC_THICKNESS, bevelEnabled: false, curveSegments: 64 }),
    () => geometry.dispose(),
  );
  geometry.translate(0, 0, -DISC_THICKNESS / 2);
  const textures = makeDiscTextures(512);
  if (textures) {
    track(textures.map, () => textures.map.dispose());
    track(textures.bump, () => textures.bump.dispose());
  }
  const material = track(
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
    () => material.dispose(),
  );
  const discMesh = new Mesh(geometry, material);

  const hubGeometry = track(new RingGeometry(DISC_HOLE_RADIUS + 0.01, DISC_HUB_RADIUS, 64), () => hubGeometry.dispose());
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

  const disc = new Group();
  disc.scale.setScalar(DISC_SCALE);
  disc.rotation.x = -0.25;
  disc.add(discMesh, hub);
  scene.add(disc);

  // The drive: a plate in front of the disc's lower half, with a glowing slot along its top edge.
  const plateGeometry = track(new BoxGeometry(3, 1.3, 0.5), () => plateGeometry.dispose());
  const plateMaterial = track(
    new MeshStandardMaterial({ color: token('surface', '#1c1730'), roughness: 0.6, metalness: 0.3 }),
    () => plateMaterial.dispose(),
  );
  const plate = new Mesh(plateGeometry, plateMaterial);
  plate.position.set(0, SLOT_TOP_Y - 0.65, 0.35);
  scene.add(plate);
  const slotGeometry = track(new BoxGeometry(2.6, 0.05, 0.02), () => slotGeometry.dispose());
  const slotMaterial = track(new MeshBasicMaterial({ color: token('pumpkin', '#ff7a1a') }), () => slotMaterial.dispose());
  const slot = new Mesh(slotGeometry, slotMaterial);
  slot.position.set(0, SLOT_TOP_Y - 0.02, 0.61);
  scene.add(slot);

  const camera = new PerspectiveCamera(35, 1, 0.1, 60);
  const lookY = -0.77;
  const tanHalfFov = Math.tan((35 / 2) * (Math.PI / 180));

  let omega = spinSpeed(0);
  let readyAt: number | null = null;
  let announced = false;

  return {
    camera,
    resize(width, height) {
      camera.aspect = width / height;
      // Fit the disc and the drive (about 3.9 units tall, 3.2 wide) in the canvas.
      const distance = Math.max(3.9 / (2 * tanHalfFov), 3.2 / (2 * tanHalfFov * camera.aspect));
      camera.position.set(0, lookY, distance);
      camera.lookAt(0, lookY, 0);
      camera.updateProjectionMatrix();
    },
    update(dt, elapsed) {
      const state = live.current;
      // Spin speed follows progress, eased so it never jumps.
      omega += (spinSpeed(state.progress) - omega) * (1 - Math.exp(-dt * 3));
      discMesh.rotation.z -= omega * dt;
      sweep.position.set(Math.cos(elapsed * 1.1) * 2.4, 1.2, 1.8 + Math.sin(elapsed * 1.1) * 0.6);
      material.iridescenceThicknessRange = [220 + 120 * Math.sin(elapsed * 0.9), 620 + 120 * Math.sin(elapsed * 0.6 + 1)];

      if (state.ready && readyAt === null) readyAt = elapsed;
      if (readyAt === null) {
        disc.position.y = Math.sin(elapsed * 1.5) * 0.02;
        return;
      }
      const slide = slideProgress(elapsed - readyAt);
      disc.position.y = -slide * SLIDE_DISTANCE;
      if (!announced && elapsed - readyAt >= SLIDE_SECONDS) {
        announced = true;
        state.onSlid?.();
      }
    },
  };
}

/** A 200px disc scene. Decorative, so it is hidden from assistive technology. */
export default function IngestDiscScene({ progress, ready, onSlid, onUnavailable }: IngestDiscSceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live>({ progress, ready, onSlid });

  // The animation reads the latest props every frame, so changes never rebuild the scene.
  useEffect(() => {
    live.current = { progress, ready, onSlid };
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
      teardown = runScene(container, () => onUnavailable?.(), (kit) => buildIngestScene(kit, live));
    } catch {
      onUnavailable?.();
      return;
    }
    return () => teardown?.();
  }, [onUnavailable]);

  return <div ref={host} className={styles.host} aria-hidden="true" />;
}
