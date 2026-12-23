/**
 * The first visit to a tab builds its whole screen (A13: Library 0.95 s, Create 1.9 s; built ahead: 0.4 s).
 * Once Home is there, the other tabs are built off-screen one at a time, only while nobody touches the screen; a tab tapped
 * before its turn opens the old way. (Pattern: A010 src/services/tabPreload.ts.)
 */
export const PRELOAD_ORDER = ['/settings'] as const;
/** Home has drawn its second half by then. */
export const PRELOAD_FIRST_MS = 900;
/** Room for a tap between two tabs. */
export const PRELOAD_GAP_MS = 700;
/** No touch for this long = idle enough to build a tab. */
export const PRELOAD_QUIET_MS = 1000;
/** Asked again after this long while the screen is being used. */
export const PRELOAD_RETRY_MS = 400;

let lastTouchAt = -Infinity;

/** Every touch that starts, from the root view. */
export function noteTouch(): void {
  lastTouchAt = Date.now();
}

/**
 * Calls `prefetch(href)` for each tab in turn. Returns the way to stop. One that fails does not stop the rest.
 * `inFront`: are the tabs on top? With a screen above them the router takes the link for a new screen and builds the whole
 * tab navigator a second time (settingsTab.test.tsx), so it waits until they are back.
 */
export function preloadTabs(prefetch: (href: string) => void, inFront: () => boolean = () => true, hrefs: readonly string[] = PRELOAD_ORDER): () => void {
  let i = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (ms: number) => {
    timer = setTimeout(() => {
      const since = Date.now() - lastTouchAt;
      // A clock that went back counts as idle.
      if ((since >= 0 && since < PRELOAD_QUIET_MS) || !inFront()) return schedule(PRELOAD_RETRY_MS);
      try {
        prefetch(hrefs[i]!);
      } catch {
        // The tabs are not on screen any more: nothing to prepare.
      }
      if (++i < hrefs.length) schedule(PRELOAD_GAP_MS);
    }, ms);
  };
  if (hrefs.length) schedule(PRELOAD_FIRST_MS);
  return () => clearTimeout(timer);
}

/** Tests only. */
export function resetTouches(): void {
  lastTouchAt = -Infinity;
}
