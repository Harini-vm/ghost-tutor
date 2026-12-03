# Requirements: Haunted Polish

## Introduction

A small polish pass that makes the GhostOS 95 desktop feel like an operating system and removes the
rough edges a first-time user or judge would hit. It follows `.kiro/steering/ui-haunting.md`.

## Requirements

### Requirement 1: Desktop windows, taskbar and Start menu
1.1 Windows can be dragged by their title bar and moved with the arrow keys when the title bar has focus.
1.2 Clicking or focusing a window brings it to the front; the front window is the active one.
1.3 The taskbar shows one button per open window; activating it focuses that window.
1.4 A Start menu offers "Insert Disc", "My Discs" and "About". Choosing an item opens the window, or focuses it if already open.
1.5 On screens under 768px wide, windows are full-screen sheets and the taskbar is a bottom bar.

### Requirement 2: Boot screen
2.1 On the first visit a short BIOS-style "GhostOS 95" boot text is shown; later visits go straight to the desktop.
2.2 The boot screen can be skipped with a button, click, or key press.
2.3 Under `prefers-reduced-motion: reduce` all boot text appears at once, with no typing animation.

### Requirement 3: Demo disc
3.1 "Load demo disc" ingests the bundled `public/demo/biology.md` through the existing ingest pipeline (worker, `addFilesMeta`, `commitIngestion`).
3.2 Loading the demo disc twice does not create a second disc.
3.3 The README credits the source and licence of the demo notes.

### Requirement 4: Delete disc
4.1 Deleting a disc, after a confirm dialog, removes its disc record, chunks, index and chat history in one transaction.
4.2 Cancelling the dialog changes nothing. Any open Séance for the disc is closed after deletion.

### Requirement 5: Try the full ghost
5.1 When WebGPU exists but the Séance is in whisper mode, a "Try the full ghost" button clears `ghost-whisper-mode` and `ghost-light-mode` and returns to the model check, which shows the summon button if the model is not downloaded.

### Requirement 6: Database robustness
6.1 If another tab needs a database upgrade (`blocking`), this tab closes its connection and reloads.
6.2 If `listDiscs` fails, My Discs shows a plain error that says what to do next.

### Requirement 7: Accessibility
7.1 Everything is reachable and operable by keyboard, with a visible focus ring.
7.2 All new text and control colours meet WCAG AA contrast.

### Requirement 8: Readable whisper text
8.1 In whisper answers, Markdown table cells are joined with " — " and each row ends with ".".
