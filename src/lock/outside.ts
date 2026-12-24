/**
 * "About to leave the app on purpose" — the API every other block calls so that coming back does NOT lock the app, also at
 * "Lock after: Immediately" (A009 B-41 / B-46). Safe to call with App lock off or switched out (nothing locks then).
 *
 * - withLockSuspended(fn): for a system sheet / picker whose promise settles when it CLOSES — image / document / folder
 *   picker, share sheet, print dialog, camera.
 * - openOutsideApp(open): for something whose promise settles as soon as the other screen STARTS — Linking.openURL,
 *   Linking.openSettings, a mail / maps intent. The lock stays held until the app has gone to the background and come back,
 *   or — if it never leaves (no app for the link, the user stayed) — until a short grace time is over.
 */
import { AppState } from 'react-native';

import { lockStore, type LockStore } from './controller';

export { withLockSuspended } from './controller';

/** How long to wait for the app to leave after the other screen was started. */
export const LEAVE_GRACE_MS = 4000;

export interface AppStatePort {
  current(): string;
  subscribe(cb: (state: string) => void): () => void;
}

const phoneAppState: AppStatePort = {
  current: () => AppState.currentState ?? 'active',
  subscribe(cb) {
    const sub = AppState.addEventListener('change', cb);
    return () => sub.remove();
  },
};

export interface LeaveOptions {
  store?: LockStore;
  appState?: AppStatePort;
  graceMs?: number;
}

/**
 * Runs `open` with App lock held off until the app is back in front. Resolves with `open`'s result right away (it does not
 * wait for the user to come back); rejects with `open`'s error after letting go.
 */
export async function openOutsideApp<T>(open: () => Promise<T>, opts: LeaveOptions = {}): Promise<T> {
  const store = opts.store ?? lockStore;
  const appState = opts.appState ?? phoneAppState;
  const graceMs = opts.graceMs ?? LEAVE_GRACE_MS;

  store.dispatch({ type: 'suspend' });
  let released = false;
  let away = appState.current() !== 'active';
  let timer: ReturnType<typeof setTimeout> | undefined;
  // `release` is only ever called after subscribe() has returned (a change event, the timer, a failed open).
  const unsubscribe = appState.subscribe((s) => {
    if (s !== 'active') {
      away = true;
      clearTimeout(timer);
      timer = undefined;
    } else if (away) {
      release();
    }
  });
  const release = () => {
    if (released) return;
    released = true;
    unsubscribe();
    clearTimeout(timer);
    store.dispatch({ type: 'resume' });
  };
  try {
    const result = await open();
    if (!released && !away) timer = setTimeout(release, graceMs);
    return result;
  } catch (e) {
    release();
    throw e;
  }
}
