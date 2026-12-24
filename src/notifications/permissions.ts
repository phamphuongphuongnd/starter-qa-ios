/**
 * Permission state from expo-notifications' answer, and "Turn on" (A007 src/notifications/permissions.ts, B-140 / B-40).
 */
import type { NotificationAdapter, PermissionState } from './types';

/** The fields of expo-notifications' NotificationPermissionsStatus this reads. */
export interface PermissionStatusLike {
  granted: boolean;
  canAskAgain: boolean;
  status: string;
  /** iOS: IosAuthorizationStatus — 3 PROVISIONAL, 4 EPHEMERAL show notifications too. */
  ios?: { status?: number } | null;
}

const IOS_PROVISIONAL = 3;
const IOS_EPHEMERAL = 4;

export function toPermission(s: PermissionStatusLike): PermissionState {
  const ios = s.ios?.status;
  if (ios === IOS_PROVISIONAL || ios === IOS_EPHEMERAL) return 'granted';
  // A007 B-140: Android 13+ reads status 'denied' on a FRESH install too (nothing asked: granted false, canAskAgain true), so
  // 'denied' alone is not "blocked". Blocked = switched off in the phone's Settings while POST_NOTIFICATIONS stays granted
  // (B-40: granted true + 'denied'), or refused for good (canAskAgain false).
  if (s.status === 'denied') return s.granted || !s.canAskAgain ? 'denied' : 'undetermined';
  if (s.granted) return 'granted';
  return s.canAskAgain ? 'undetermined' : 'denied';
}

/** An answer faster than this came without a prompt on screen (A007: Android shows none once refused twice). */
export const NO_PROMPT_MS = 600;

/**
 * "Turn on" (Settings row, a reminder saved while off): blocked → the app's page in the phone's Settings; otherwise the system
 * prompt — and when it comes back refused at once (no prompt was shown), the phone's Settings too. Returns the state after.
 */
export async function turnOn(
  adapter: Pick<NotificationAdapter, 'requestPermission'>,
  current: PermissionState,
  openSettings: () => void,
  clock: () => number = Date.now,
): Promise<PermissionState> {
  if (current === 'granted') return 'granted';
  if (current === 'denied') {
    openSettings();
    return 'denied';
  }
  const t0 = clock();
  const after = await adapter.requestPermission();
  if (after !== 'granted' && clock() - t0 < NO_PROMPT_MS) openSettings();
  return after;
}
