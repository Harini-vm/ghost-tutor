import { useId } from 'react';
import styles from './welcome.module.css';

/**
 * Still picture of the disc with a ghost rising from it. Used when the animated scene cannot run:
 * reduced motion, no WebGL, a lost GPU context, or while the 3D code is still loading.
 */
export function StaticDisc() {
  const id = useId();
  const sheen = `${id}-sheen`;
  const body = `${id}-body`;
  const glow = `${id}-glow`;
  return (
    <svg
      className={styles.staticDisc}
      viewBox="0 0 400 300"
      role="img"
      aria-label="A glowing study disc with a friendly ghost rising out of it"
    >
      <defs>
        <linearGradient id={sheen} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff7a1a" />
          <stop offset="0.3" stopColor="#ede6d6" />
          <stop offset="0.55" stopColor="#7cff6b" />
          <stop offset="0.8" stopColor="#9b6dff" />
          <stop offset="1" stopColor="#ff7a1a" />
        </linearGradient>
        <radialGradient id={body} cx="0.5" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#b8f7c0" />
        </radialGradient>
        <filter id={glow} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>

      <ellipse cx="200" cy="222" rx="160" ry="56" fill="#9b6dff" opacity="0.25" filter={`url(#${glow})`} />
      <ellipse cx="200" cy="216" rx="150" ry="52" fill={`url(#${sheen})`} stroke="#ede6d6" strokeWidth="2" />
      <ellipse cx="200" cy="216" rx="104" ry="35" fill="none" stroke="#0e0b16" strokeOpacity="0.25" strokeWidth="2" />
      <ellipse cx="200" cy="216" rx="52" ry="17" fill="#ede6d6" opacity="0.7" />
      <ellipse cx="200" cy="216" rx="24" ry="8" fill="#0e0b16" />

      <path
        d="M150 168V96a50 50 0 0 1 100 0V168q-12.5 22-25 0q-12.5 22-25 0q-12.5 22-25 0q-12.5 22-25 0Z"
        fill="#7cff6b"
        opacity="0.55"
        filter={`url(#${glow})`}
      />
      <path
        d="M150 168V96a50 50 0 0 1 100 0V168q-12.5 22-25 0q-12.5 22-25 0q-12.5 22-25 0q-12.5 22-25 0Z"
        fill={`url(#${body})`}
        opacity="0.92"
      />
      <ellipse cx="183" cy="100" rx="6" ry="9" fill="#0e0b16" />
      <ellipse cx="217" cy="100" rx="6" ry="9" fill="#0e0b16" />
      <ellipse cx="200" cy="124" rx="5" ry="8" fill="#0e0b16" />
    </svg>
  );
}
