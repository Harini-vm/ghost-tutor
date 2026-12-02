---
inclusion: fileMatch
fileMatchPattern: "src/ui/**/*"
---

# GhostOS 95 design rules (loaded only when editing UI files)

- Original look: chunky bevelled windows, pixel title bars, a glowing disc drive, a small
  ghost-floppy mascot. Do NOT copy Windows/Microsoft logos, icons, sounds or Clippy.
- Palette via tokens only: midnight background, bone-white text, pumpkin-orange accents,
  ectoplasm-green for success, blood-red for errors. Check AA contrast for every pair.
- Fonts: one pixel/retro display font for titles only; a highly readable sans for body text.
- Effects (CRT scanlines, flicker, glow) are decorative layers behind a single toggle and are
  disabled under `prefers-reduced-motion: reduce`.
- Every interactive element: visible focus ring, keyboard reachable, `aria-label` if icon-only.
- Mobile (<768px): windows become full-screen sheets; tray becomes a bottom bar.
- Loading states are always themed AND show real progress numbers.
