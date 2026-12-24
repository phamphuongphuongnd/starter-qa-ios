import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { PermissionState } from './types';

/**
 * Permission state, read again every time the app comes back to the foreground (the user may have changed it in the phone's
 * Settings meanwhile) and after `refresh()`. null until the first read. (A007 useNotificationPermission.)
 */
export function usePermissionState(read: () => Promise<PermissionState>): { permission: PermissionState | null; refresh: () => void } {
  const [permission, setPermission] = useState<PermissionState | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => void read().then((p) => alive && setPermission(p));
    load();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') load();
    });
    return () => {
      alive = false;
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
  return { permission, refresh: () => setTick((n) => n + 1) };
}
