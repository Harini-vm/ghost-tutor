# Design: Haunted Polish

## Window manager
`src/ui/desktop/window-manager.ts` holds a pure reducer (`open`, `close`, `focus`, `move`) over
`{ id, title, x, y, z }`. The active window is the one with the highest `z`. `useWindowManager()` wraps it.
`Window` renders absolutely positioned inside `Desktop`'s workspace. Drag uses pointer events on the title
bar; arrow keys move the window when the title bar is focused. `Desktop` renders the taskbar (Start button,
one button per window, `aria-pressed` on the active one) and the Start menu (`role="menu"`, arrow keys, Esc).
Under 768px CSS makes the active window a full-screen sheet and hides the others.

## Boot screen
`BootScreen` prints BIOS lines on a timer, or all at once when `prefers-reduced-motion` is set. A
`ghost-boot-seen` localStorage flag limits it to the first visit. Skip works by button, click or key.

## Demo disc
`insert-disc/demo-disc.ts`: `insertDemoDisc(file, runIngest)` creates the disc, runs the ingest runner
(the real one posts to `src/workers`), then calls `addFilesMeta` and `commitIngestion`. If a disc named
"Demo: Biology" with files already exists it is returned instead. The page fetches the file from
`public/demo/biology.md` (precached by the PWA for offline use).

## Delete disc
`deleteDisc(discId)` in `src/core/disc` deletes from `discs`, `chunks`, `indexes` and `chatHistory` in one
transaction. `ConfirmDialog` (`role="alertdialog"`, focus on Cancel, Esc cancels, Tab stays inside) asks first.

## Séance
`Try the full ghost` removes both localStorage flags, drops the cached backend, and re-runs the model-cache check.

## DB
`openDB` gets `blocking()` (close the connection, reload) and `terminated()` (forget the cached promise).
`App` keeps a `discsError` string and shows it in My Discs.

## Whisper text
`stripMarkdown` treats any fragment containing `|` as a table row: split on `|`, trim, drop empty cells,
join with " — ", end with ".". Word counting for the 3-word minimum ignores punctuation-only tokens.
