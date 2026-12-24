/**
 * App lock wording. Names what the phone really asks for (A008 B-103: never "Face ID" when the prompt will ask for a
 * fingerprint; never Apple's names on Android). Literal keys only (src/i18n/__tests__/keys.test.ts checks each one).
 */
import { t } from '@/i18n';

import type { AuthCapability, LockAfter } from './lock';

export type LockPlatform = 'ios' | 'android';

/** Line under "Starter is locked". Before the phone has answered (cap null): the screen lock wording. */
export function unlockHint(cap: AuthCapability | null, platform: LockPlatform): string {
  const kind = cap?.biometric ?? null;
  if (platform === 'ios') {
    if (kind === 'face') return t('settings:lock.hint.faceId');
    if (kind === 'fingerprint') return t('settings:lock.hint.touchId');
    return t('settings:lock.hint.passcode');
  }
  if (kind === 'fingerprint') return t('settings:lock.hint.fingerprint');
  if (kind === 'face') return t('settings:lock.hint.face');
  if (kind) return t('settings:lock.hint.biometric');
  return t('settings:lock.hint.pin');
}

/** Settings row under "App lock". */
export const lockRowHint = (platform: LockPlatform): string => (platform === 'ios' ? t('settings:lock.rowHintIos') : t('settings:lock.rowHintAndroid'));

const AFTER: Record<LockAfter, () => string> = {
  immediately: () => t('settings:lock.after.immediately'),
  '1min': () => t('settings:lock.after.1min'),
  '5min': () => t('settings:lock.after.5min'),
};

/** "Immediately" · "After 1 minute" · "After 5 minutes". */
export const lockAfterLabel = (v: LockAfter): string => AFTER[v]();
