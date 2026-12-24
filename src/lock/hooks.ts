/**
 * App lock hooks for the root gate (./LockGate.tsx) and Settings (./AppLockSettings.tsx).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { db, useLive } from '@/db';

import { lockStore, type AuthAdapter, type LockStore } from './controller';
import { privacyCoverVisible, type AuthCapability, type LockSettings, type LockState } from './lock';
import { applyRecentsHiding, type RecentsPort } from './recents';
import { readLockSettings } from './store';
import { lockTrace } from './trace';

/** App lock settings (./store.ts), live. */
export function useLockSettings(): LockSettings {
  'use no memo';
  return useLive(() => readLockSettings(db), [], ['settings']);
}

/** What this phone offers for unlocking; read again each time the app comes back (a screen lock may have been set up). */
export function useAuthCapability(adapter: AuthAdapter): AuthCapability | null {
  const [cap, setCap] = useState<AuthCapability | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () =>
      void adapter.capability().then((c) => {
        if (alive) setCap(c);
      });
    read();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') read();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [adapter]);
  return cap;
}

/** performance.now(): monotonic, not moved by the phone's clock settings (null where missing). */
export function monotonicNow(): number | null {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : null;
}

/**
 * The root gate's lock: locked at start when App lock is on (decided before the first paint, so no frame of the app shows),
 * and again on a real return from the background after "Lock after". Run it once, in the gate.
 */
export function useAppLockGate(settings: LockSettings, store: LockStore = lockStore): LockState {
  'use no memo';
  const latest = useRef(settings);
  useEffect(() => {
    latest.current = settings;
  });
  useState(() => store.dispatch({ type: 'start', settings }));

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      const now = Date.now();
      const mono = monotonicNow();
      // iOS 'inactive' (Control Centre, a call banner, the app switcher opening) is not leaving the app.
      if (s === 'background') store.dispatch({ type: 'background', now, mono });
      else if (s === 'active') store.dispatch({ type: 'foreground', now, mono, settings: latest.current });
      else return;
      const st = store.get();
      lockTrace(s, { locked: st.locked, suspended: st.suspended, returns: st.returns, lockAfter: latest.current.lockAfter });
    });
    return () => sub.remove();
  }, [store]);

  useEffect(() => {
    if (!settings.appLock) store.dispatch({ type: 'disabled' });
  }, [settings.appLock, store]);

  return useSyncExternalStore(store.subscribe, store.get);
}

/**
 * true while App lock is on and the app is not in front: the gate draws a plain cover, so the app switcher shows nothing
 * (iOS). Android also hides the Recents card natively while App lock is on (./recents.ts) — applied again each time the
 * app comes back (a recreated activity starts without it).
 */
export function usePrivacyCover(appLock: boolean, port: RecentsPort | null, secure: boolean): boolean {
  'use no memo';
  const [appState, setAppState] = useState<string>(AppState.currentState ?? 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', setAppState);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    void applyRecentsHiding(port, appLock, secure);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void applyRecentsHiding(port, appLock, secure);
    });
    return () => sub.remove();
  }, [appLock, port, secure]);
  return privacyCoverVisible(appLock, appState);
}
