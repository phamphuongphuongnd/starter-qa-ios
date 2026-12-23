import * as SplashScreen from 'expo-splash-screen';

import { perfMark } from '@/perf/marks';

/**
 * The native splash (app.json expo-splash-screen: the app icon on `bg`, light and dark) stays up until the data is ready and
 * the first screen has laid out — no flash of system font or empty window. `keepSplash()` once at module level of
 * app/_layout.tsx; `hideSplash()` from the root's first layout (AppRoot does it). Both are idempotent and never throw.
 */
let kept = false;
let hidden = false;

export function keepSplash(): void {
  if (kept) return;
  kept = true;
  SplashScreen.preventAutoHideAsync().catch(() => {});
  // No fade: the first screen is already drawn under the splash when it hides, so it can go at once (A13 release: the
  // 200 ms fade showed the cards 0.28–0.32 s later). Android 12+ no longer runs this fade at all — the system removes
  // its splash itself (plugins/withSplashNoHandover.js); it still applies to Android 11 and older, and to iOS.
  SplashScreen.setOptions({ duration: SPLASH_FADE_MS, fade: false });
}

/** Splash fade-out after the hide: none. */
export const SPLASH_FADE_MS = 0;

export function hideSplash(): void {
  if (hidden) return;
  hidden = true;
  perfMark('splashHide');
  SplashScreen.hideAsync().catch(() => {});
}

/**
 * The first screen calls this once its real content is laid out (a list: FlashList onLoad, itself a frame after the
 * grid's first layout; onboarding: its page's onLayout), so the splash goes straight to content — no empty paper.
 * Hidden at once: while the native splash holds the window, a requestAnimationFrame here came 0.6–1.3 s late
 * (emulator, dev — and A13 release showed the content 1.3–1.6 s later than before).
 */
export function firstContentShown(): void {
  if (hidden) return;
  perfMark('firstContent');
  hideSplash();
}

/**
 * After the root's first screen mounts, at most this long on the splash waiting for `firstContentShown()` (a screen
 * that never calls it — a deep link, the crash / database screens — still shows within this).
 */
export const FIRST_CONTENT_FALLBACK_MS = 1500;

/** Never more than this on the splash, whatever is still loading (mockup: splash ≤ 1 s on a warm start). */
export const SPLASH_MAX_MS = 4000;

/** Tests only. */
export function resetSplash(): void {
  kept = false;
  hidden = false;
}
