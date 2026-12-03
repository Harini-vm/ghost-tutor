import { useCallback, useState } from 'react';
import { usePrefersReducedMotion } from '../desktop/use-prefers-reduced-motion';
import { chooseSceneMode, hasWebGl } from './scene-support';
import { useWebglSlot } from './webgl-slot';

/**
 * Decides whether a small scene may use WebGL. It may only when the browser has WebGL, the user has not
 * asked for reduced motion, the scene has not failed, and this component holds the shared WebGL slot.
 * Otherwise show the static picture. Call `onUnavailable` if the scene fails (for example the GPU is lost).
 */
export function useLazyScene(): { renderWebgl: boolean; onUnavailable: () => void } {
  const reducedMotion = usePrefersReducedMotion();
  const [webgl] = useState(() => hasWebGl());
  const [failed, setFailed] = useState(false);
  const wanted = !failed && chooseSceneMode({ reducedMotion, webgl }) === 'webgl';
  const granted = useWebglSlot(wanted);
  const onUnavailable = useCallback(() => setFailed(true), []);
  return { renderWebgl: wanted && granted, onUnavailable };
}
