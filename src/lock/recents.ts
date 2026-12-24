/**
 * "App content is hidden in the app switcher while App lock is on" (A009 B-03). The AppState cover comes too late on
 * Android: the Recents thumbnail is taken before React re-renders. modules/system-bars does it natively:
 * - Android 13+: `setRecentsScreenshotEnabled(false)` — Recents shows a blank card, screenshots still work;
 * - older Android, or `secure` (config option blockScreenshots): FLAG_SECURE on the activity and every <Modal> window —
 *   blank in Recents AND no screenshots / screen recording.
 * iOS: the cover on 'inactive' is enough (the snapshot is taken after the app has gone inactive).
 */
export interface RecentsPort {
  setHideInRecents(hide: boolean, secure: boolean): Promise<void>;
}

/** Never throws: a failure only means the AppState cover is the fallback. false = nothing was applied. */
export async function applyRecentsHiding(port: RecentsPort | null | undefined, hide: boolean, secure: boolean): Promise<boolean> {
  if (!port?.setHideInRecents) return false;
  try {
    await port.setHideInRecents(hide, hide && secure);
    return true;
  } catch {
    return false;
  }
}
