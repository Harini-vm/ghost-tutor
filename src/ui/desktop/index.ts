export { Desktop } from './Desktop';
export { Window } from './Window';
export { BootScreen, hasSeenBoot, markBootSeen } from './BootScreen';
export { ConfirmDialog } from './ConfirmDialog';
export { useWindowManager, windowReducer, activeWindowId } from './window-manager';
export type { WindowAction, WindowManager, WindowState } from './window-manager';
