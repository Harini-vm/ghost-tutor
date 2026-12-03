import { ACESFilmicToneMapping, PMREMGenerator, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cappedPixelRatio } from './scene-support';

/** What a scene gets while it is being built. */
export interface SceneKit {
  renderer: WebGLRenderer;
  scene: Scene;
  /** Registers a cleanup (run newest first on teardown) and returns the item, for chaining. */
  track: <T>(item: T, dispose: () => void) => T;
}

/** What a scene gives back so the runner can drive it. */
export interface SceneSetup {
  camera: PerspectiveCamera;
  /** Advance the animation; `dt` and `elapsed` are in seconds. */
  update: (dt: number, elapsed: number) => void;
  /** Called with the canvas size in CSS pixels whenever it changes, and once at the start. */
  resize: (width: number, height: number) => void;
}

/** Procedural reflections for metal, with no image files. */
export function addRoomEnvironment(kit: SceneKit, intensity: number): void {
  const { renderer, scene, track } = kit;
  const pmrem = track(new PMREMGenerator(renderer), () => pmrem.dispose());
  const room = track(new RoomEnvironment(), () => room.dispose());
  const envMap = track(pmrem.fromScene(room, 0.04).texture, () => {
    scene.environment = null;
    envMap.dispose();
  });
  scene.environment = envMap;
  scene.environmentIntensity = intensity;
}

/**
 * Runs a small transparent WebGL scene inside `container` and returns a function that tears it down.
 * Shared safety rules for every small scene: the pixel ratio is capped (see cappedPixelRatio), rendering
 * pauses while the tab is hidden, a lost GPU context is reported through `onContextLost`, and every tracked
 * resource plus the renderer is disposed on teardown, or straight away if setup throws part-way.
 */
export function runScene(
  container: HTMLElement,
  onContextLost: () => void,
  build: (kit: SceneKit) => SceneSetup,
): () => void {
  const disposers: (() => void)[] = [];
  const track = <T>(item: T, dispose: () => void): T => {
    disposers.push(dispose);
    return item;
  };
  const teardown = (): void => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };

  try {
    const renderer = track(new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }), () => {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    });
    renderer.setPixelRatio(cappedPixelRatio(window.devicePixelRatio));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const scene = new Scene();
    const setup = build({ renderer, scene, track });

    function resize(): void {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      setup.resize(width, height);
    }
    const resizeObserver = track(new ResizeObserver(resize), () => resizeObserver.disconnect());
    resizeObserver.observe(container);
    resize();

    let elapsed = 0;
    let last = 0;
    let frameId = 0;
    let running = false;

    function frame(now: number): void {
      frameId = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      elapsed += dt;
      setup.update(dt, elapsed);
      renderer.render(scene, setup.camera);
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
