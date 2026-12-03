# Implementation Plan: Haunted Polish

## Overview
Eight required tasks. Tests are required only for delete disc, demo disc ingest and whisper table text.

## Tasks
- [x] 1. Window manager, taskbar and Start menu
  - Pure reducer + `useWindowManager`, draggable and keyboard-movable `Window`, taskbar buttons, Start menu, mobile sheets
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 7.1_
- [x] 2. Boot screen
  - Skippable BIOS text, first visit only, reduced-motion safe
  - _Requirements: 2.1, 2.2, 2.3_
- [x] 3. Demo disc
  - [x] 3.1 Bundle `public/demo/biology.md`, add `insertDemoDisc` and the "Load demo disc" button, credit the source in README
    - _Requirements: 3.1, 3.2, 3.3_
  - [x] 3.2 Write test for demo disc ingest (disc, chunks, index stored; second load reuses the disc)
- [x] 4. Delete disc
  - [x] 4.1 `deleteDisc` in core, `ConfirmDialog`, Delete button in My Discs
    - _Requirements: 4.1, 4.2_
  - [x] 4.2 Write test that all four stores are emptied for the disc and other discs are untouched
- [x] 5. Séance "Try the full ghost"
  - _Requirements: 5.1_
- [x] 6. Database robustness
  - `blocking()` / `terminated()` handlers, show `listDiscs` errors
  - _Requirements: 6.1, 6.2_
- [x] 7. Whisper table text
  - [x] 7.1 Join table cells with " — " and end rows with "."
    - _Requirements: 8.1_
  - [x] 7.2 Update whisper tests for the new row format
- [x] 8. Accessibility pass and checkpoint
  - Check contrast of every new colour pair, keyboard order, focus rings; `npm run build` and `npx vitest --run` pass
  - _Requirements: 7.1, 7.2_
