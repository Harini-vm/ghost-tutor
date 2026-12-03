// DiscScene is deliberately not exported here: it pulls in three.js and is loaded on demand by WelcomeScreen.
export { WelcomeScreen, hasSeenWelcome, markWelcomeSeen, WELCOME_SEEN_KEY } from './WelcomeScreen';
export { StaticDisc } from './StaticDisc';
export { chooseSceneMode, hasWebGl, cappedPixelRatio, MAX_PIXEL_RATIO } from './scene-support';
export type { SceneMode } from './scene-support';
