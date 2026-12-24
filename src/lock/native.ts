/**
 * The phone side of App lock: expo-local-authentication behind AuthAdapter, and the Recents switch of modules/system-bars.
 * Screens get it through ./hooks.ts; tests mock this file (`jest.mock('@/lock/native', …)`) or pass a fake adapter.
 *
 * expo-local-authentication 58 on Android (read from its source): `disableDeviceFallback: false` = BiometricPrompt with
 * BIOMETRIC_WEAK | DEVICE_CREDENTIAL — the prompt itself offers "Use PIN", and on a biometric lockout / no biometric
 * enrolled it goes straight to the phone's PIN / pattern / password. A second authenticateAsync while one is open
 * answers 'app_cancel' → cancel() first. A phone with no screen lock answers 'not_enrolled' without a prompt.
 */
import * as LocalAuthentication from 'expo-local-authentication';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { AuthAdapter, AuthResult } from './controller';
import { biometricKind } from './lock';
import type { RecentsPort } from './recents';

export function toAuthResult(r: LocalAuthentication.LocalAuthenticationResult): AuthResult {
  if (r.success) return 'success';
  switch (r.error) {
    case 'user_cancel':
    case 'system_cancel':
    case 'app_cancel':
    case 'user_fallback':
      return 'cancel';
    case 'lockout':
      return 'lockout';
    case 'not_enrolled':
    case 'not_available':
    case 'passcode_not_set':
      return 'unavailable';
    default:
      return 'failed';
  }
}

export const expoAuthAdapter: AuthAdapter = {
  async capability() {
    try {
      const [level, types] = await Promise.all([LocalAuthentication.getEnrolledLevelAsync(), LocalAuthentication.supportedAuthenticationTypesAsync()]);
      const T = LocalAuthentication.AuthenticationType;
      const L = LocalAuthentication.SecurityLevel;
      const enrolled = level === L.BIOMETRIC_STRONG || level === L.BIOMETRIC_WEAK;
      const biometric = biometricKind(
        enrolled,
        { face: types.includes(T.FACIAL_RECOGNITION), fingerprint: types.includes(T.FINGERPRINT), iris: types.includes(T.IRIS) },
        Platform.OS === 'ios',
      );
      return { biometric, deviceSecure: level !== L.NONE };
    } catch {
      return { biometric: null, deviceSecure: false };
    }
  },
  async authenticate({ prompt, cancel }) {
    try {
      return toAuthResult(await LocalAuthentication.authenticateAsync({ promptMessage: prompt, cancelLabel: cancel, disableDeviceFallback: false }));
    } catch {
      return 'failed';
    }
  },
  async cancel() {
    try {
      await LocalAuthentication.cancelAuthenticate();
    } catch {
      // Nothing open.
    }
  },
};

/** modules/system-bars (Android only; a build without it → null, the AppState cover is then the only one). */
export const recentsPort: RecentsPort | null = Platform.OS === 'android' ? requireOptionalNativeModule<RecentsPort>('StarterSystemBars') : null;
