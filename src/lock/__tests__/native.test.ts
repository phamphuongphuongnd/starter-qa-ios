/** The expo-local-authentication adapter and the Recents port, against a mocked library. */
jest.mock('expo-local-authentication', () => ({
  getEnrolledLevelAsync: jest.fn(),
  supportedAuthenticationTypesAsync: jest.fn(),
  authenticateAsync: jest.fn(),
  cancelAuthenticate: jest.fn(),
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
}));
jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn(() => ({ setHideInRecents: jest.fn() })) }));

/* eslint-disable import/first -- after the mocks */
import * as expo from 'expo';
import * as LA from 'expo-local-authentication';
import { Platform } from 'react-native';

import type { LocalAuthenticationResult } from 'expo-local-authentication';

import { expoAuthAdapter, recentsPort, toAuthResult } from '../native';
/* eslint-enable import/first */

const mockLA = LA as unknown as Record<'getEnrolledLevelAsync' | 'supportedAuthenticationTypesAsync' | 'authenticateAsync' | 'cancelAuthenticate', jest.Mock>;
const mockOptional = expo.requireOptionalNativeModule as unknown as jest.Mock;

const r = (error: string) => ({ success: false, error }) as LocalAuthenticationResult;

it('maps every answer of the prompt', () => {
  expect(toAuthResult({ success: true })).toBe('success');
  for (const e of ['user_cancel', 'system_cancel', 'app_cancel', 'user_fallback']) expect(toAuthResult(r(e))).toBe('cancel');
  expect(toAuthResult(r('lockout'))).toBe('lockout');
  for (const e of ['not_enrolled', 'not_available', 'passcode_not_set']) expect(toAuthResult(r(e))).toBe('unavailable');
  for (const e of ['timeout', 'unknown', 'authentication_failed']) expect(toAuthResult(r(e))).toBe('failed');
});

describe('capability', () => {
  it('strong / weak biometric enrolled → its kind; PIN only → secure, no biometric; nothing → not secure', async () => {
    const was = Platform.OS;
    Platform.OS = 'android';
    mockLA.supportedAuthenticationTypesAsync.mockResolvedValue([1]);
    mockLA.getEnrolledLevelAsync.mockResolvedValue(3);
    await expect(expoAuthAdapter.capability()).resolves.toEqual({ biometric: 'fingerprint', deviceSecure: true });
    mockLA.supportedAuthenticationTypesAsync.mockResolvedValue([1, 2, 3]);
    mockLA.getEnrolledLevelAsync.mockResolvedValue(2);
    await expect(expoAuthAdapter.capability()).resolves.toEqual({ biometric: 'biometric', deviceSecure: true });
    mockLA.getEnrolledLevelAsync.mockResolvedValue(1);
    await expect(expoAuthAdapter.capability()).resolves.toEqual({ biometric: null, deviceSecure: true });
    mockLA.getEnrolledLevelAsync.mockResolvedValue(0);
    await expect(expoAuthAdapter.capability()).resolves.toEqual({ biometric: null, deviceSecure: false });
    Platform.OS = was;
  });

  it('iOS: the one kind it has', async () => {
    const was = Platform.OS;
    Platform.OS = 'ios';
    mockLA.supportedAuthenticationTypesAsync.mockResolvedValue([2]);
    mockLA.getEnrolledLevelAsync.mockResolvedValue(3);
    await expect(expoAuthAdapter.capability()).resolves.toEqual({ biometric: 'face', deviceSecure: true });
    Platform.OS = was;
  });

  it('a failing library → nothing offered', async () => {
    mockLA.getEnrolledLevelAsync.mockRejectedValue(new Error('x'));
    await expect(expoAuthAdapter.capability()).resolves.toEqual({ biometric: null, deviceSecure: false });
  });
});

it('authenticate: the phone PIN stays as fallback; a throw → failed', async () => {
  mockLA.authenticateAsync.mockResolvedValue({ success: true });
  await expect(expoAuthAdapter.authenticate({ prompt: 'P', cancel: 'C' })).resolves.toBe('success');
  expect(mockLA.authenticateAsync).toHaveBeenCalledWith({ promptMessage: 'P', cancelLabel: 'C', disableDeviceFallback: false });
  mockLA.authenticateAsync.mockRejectedValue(new Error('no activity'));
  await expect(expoAuthAdapter.authenticate({ prompt: 'P', cancel: 'C' })).resolves.toBe('failed');
});

it('cancel never throws', async () => {
  mockLA.cancelAuthenticate.mockResolvedValue(undefined);
  await expect(expoAuthAdapter.cancel()).resolves.toBeUndefined();
  mockLA.cancelAuthenticate.mockRejectedValue(new Error('none open'));
  await expect(expoAuthAdapter.cancel()).resolves.toBeUndefined();
});

it('Recents port: modules/system-bars on Android, none on iOS', () => {
  expect(Platform.OS).toBe('ios'); // jest-expo default platform
  expect(recentsPort).toBeNull();
  jest.isolateModules(() => {
    Platform.OS = 'android';
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh copy for Android
    expect(require('../native').recentsPort).not.toBeNull();
    expect(mockOptional).toHaveBeenCalledWith('StarterSystemBars');
    Platform.OS = 'ios';
  });
});
