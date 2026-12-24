/**
 * What the app does for notifications while it runs (mounted once by `<NotificationsRoot />` in the root stack):
 * - taps → the screen (the tap that cold-started the app too);
 * - a sync shortly after start (the first screen first), after data changes (`dataVersion` moves; a short pause coalesces a
 *   burst of writes) and every time the app comes back to the foreground — the permission may have been granted meanwhile
 *   (A008 B-58), the clock or time zone changed (A007 needsReschedule: the plan is local wall times, rebuilt on every sync).
 * Deps are injected so Jest drives it without the native module (index.ts passes the real ones).
 */
import { useEffect, useRef } from 'react';

export interface RootDeps {
  sync: () => Promise<unknown>;
  /** Calls back when the app comes back to the foreground; returns the unsubscribe. */
  watchForeground: (onActive: () => void) => () => void;
  /** Starts listening for taps (`open` gets the in-app path); returns the unsubscribe. */
  listenForTaps: (open: (url: string) => void) => () => void;
  open: (url: string) => void;
}

export const FIRST_SYNC_MS = 1500;
export const CHANGE_SYNC_MS = 500;

/** `dataVersion`: changes whenever a table the plan reads changed (useTablesVersion). */
export function useNotificationsRoot(deps: RootDeps, enabled: boolean, dataVersion: string): void {
  useEffect(() => {
    if (!enabled) return;
    const offTap = deps.listenForTaps(deps.open);
    const offFg = deps.watchForeground(() => void deps.sync());
    return () => {
      offTap();
      offFg();
    };
    // Mounted once; the deps object is module-level.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const first = useRef(true);
  useEffect(() => {
    if (!enabled) return;
    const id = setTimeout(() => void deps.sync(), first.current ? FIRST_SYNC_MS : CHANGE_SYNC_MS);
    first.current = false;
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, dataVersion]);
}
