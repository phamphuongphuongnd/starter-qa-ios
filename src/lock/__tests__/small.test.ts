/** Config switch, Recents hiding, wording, dev trace. */
import { readAppLockConfig, appLockConfig } from '../config';
import { applyRecentsHiding } from '../recents';
import { lockAfterLabel, lockRowHint, unlockHint } from '../text';
import { lockTrace } from '../trace';

describe('config', () => {
  it('missing = on, no screenshot blocking; the plugin decides', () => {
    expect(readAppLockConfig(undefined)).toEqual({ enabled: true, blockScreenshots: false });
    expect(readAppLockConfig({})).toEqual({ enabled: true, blockScreenshots: false });
    expect(readAppLockConfig({ appLock: { enabled: false, blockScreenshots: true } })).toEqual({ enabled: false, blockScreenshots: true });
  });
  it('the app reads app.json through expo-constants', () => {
    expect(appLockConfig().enabled).toBe(true);
  });
});

describe('applyRecentsHiding', () => {
  it('no port / old module → nothing; a throw → false; secure only while hiding', async () => {
    expect(await applyRecentsHiding(null, true, false)).toBe(false);
    expect(await applyRecentsHiding({} as never, true, false)).toBe(false);
    expect(await applyRecentsHiding({ setHideInRecents: () => Promise.reject(new Error('x')) }, true, false)).toBe(false);
    const setHideInRecents = jest.fn(async () => {});
    expect(await applyRecentsHiding({ setHideInRecents }, true, true)).toBe(true);
    await applyRecentsHiding({ setHideInRecents }, false, true);
    expect(setHideInRecents.mock.calls).toEqual([
      [true, true],
      [false, false],
    ]);
  });
});

describe('wording', () => {
  it('names what the phone asks for, Apple names on iOS only', () => {
    expect(unlockHint(null, 'android')).toMatch(/PIN, pattern or password/);
    expect(unlockHint({ biometric: null, deviceSecure: true }, 'android')).toMatch(/PIN, pattern or password/);
    expect(unlockHint({ biometric: 'fingerprint', deviceSecure: true }, 'android')).toMatch(/fingerprint or phone PIN/);
    expect(unlockHint({ biometric: 'face', deviceSecure: true }, 'android')).toMatch(/face or phone PIN/);
    expect(unlockHint({ biometric: 'iris', deviceSecure: true }, 'android')).toMatch(/fingerprint, face or phone PIN/);
    expect(unlockHint({ biometric: 'face', deviceSecure: true }, 'ios')).toMatch(/Face ID/);
    expect(unlockHint({ biometric: 'fingerprint', deviceSecure: true }, 'ios')).toMatch(/Touch ID/);
    expect(unlockHint(null, 'ios')).toBe('Use your passcode to unlock.');
    expect(lockRowHint('ios')).toMatch(/Face ID/);
    expect(lockRowHint('android')).not.toMatch(/Face ID|Touch ID/);
    expect([lockAfterLabel('immediately'), lockAfterLabel('1min'), lockAfterLabel('5min')]).toEqual(['Immediately', 'After 1 minute', 'After 5 minutes']);
  });
});

it('trace: silent unless asked (dev builds), event names only', () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  lockTrace('background');
  expect(log).not.toHaveBeenCalled();
  lockTrace('active', { locked: true }, true);
  lockTrace('shown', undefined, true);
  expect(log.mock.calls).toEqual([['[lock] active {"locked":true}'], ['[lock] shown']]);
  log.mockRestore();
});
