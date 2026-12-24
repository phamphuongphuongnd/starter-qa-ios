/** Root gate + lock screen: real hooks on an in-memory database, a fake prompt, AppState driven by hand. */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('@/features/settings/testing/mocks').windowDimensions());
jest.mock('react-native-safe-area-context', () => ({ ...require('@/features/settings/testing/mocks').safeArea(), SafeAreaView: require('react-native').View }));
jest.mock('expo-haptics', () => require('@/features/settings/testing/mocks').haptics());
jest.mock('expo-sqlite', () => require('@/features/settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('@/features/settings/testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('@/features/settings/testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('@/features/settings/testing/mocks').crypto());
jest.mock('expo-localization', () => require('@/features/settings/testing/mocks').localization());
const mockAuth = {
  cap: { biometric: 'fingerprint', deviceSecure: true } as import('../lock').AuthCapability,
  answers: [] as import('../controller').AuthResult[],
  asked: 0,
  hold: null as null | Promise<void>,
  capHold: null as null | Promise<void>,
};
const mockRecents = { setHideInRecents: jest.fn(async (_hide: boolean, _secure: boolean) => {}) };
jest.mock('@/lock/native', () => ({
  get recentsPort() {
    return mockRecents;
  },
  expoAuthAdapter: {
    capability: async () => {
      if (mockAuth.capHold) await mockAuth.capHold;
      return mockAuth.cap;
    },
    authenticate: async () => {
      mockAuth.asked++;
      if (mockAuth.hold) await mockAuth.hold;
      return mockAuth.answers.shift() ?? 'success';
    },
    cancel: async () => {},
  },
}));

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { AppState, Platform, Text } from 'react-native';

import { appDeps } from '@/db/app';
import { updateSettings } from '@/db/repos/settings';
import { byId, doubleTap, flat, render, settle, tap, texts, unmount, written } from '@/features/settings/testing/harness';

import * as config from '../config';
import { lockStore } from '../controller';
import { monotonicNow } from '../hooks';
import { LockGate } from '../LockGate';
import { overlayShown } from '@/ui/overlayEvents';
import { writeLockSettings } from '../store';
/* eslint-enable import/first */

/** App lock values (device.* rows, ../store.ts) and, if given, the onboarding flag. */
const put = ({ onboarded, ...lockValues }: { appLock?: boolean; lockAfter?: 'immediately' | '1min' | '5min'; onboarded?: boolean }) => {
  if (onboarded !== undefined) updateSettings(appDeps.db, { onboarded });
  writeLockSettings(appDeps.db, lockValues);
};

const appListeners = new Set<(s: string) => void>();
let now = 1_000_000;
beforeAll(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
    appListeners.add(cb as (s: string) => void);
    return { remove: () => appListeners.delete(cb as (s: string) => void) } as never;
  });
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
});
const appState = (s: string) => act(async () => appListeners.forEach((cb) => cb(s)));

const setLock = async (patch: { appLock?: boolean; lockAfter?: 'immediately' | '1min' | '5min'; onboarded?: boolean }) => {
  put(patch);
  await written(['settings']);
};

const App = () => (
  <LockGate>
    <Text testID="app-content">Notes</Text>
  </LockGate>
);
const lockScreen = (c: Awaited<ReturnType<typeof render>>) => c.queryAll((n) => n.props.testID === 'lock-screen').length > 0;
const cover = (c: Awaited<ReturnType<typeof render>>) => c.queryAll((n) => n.props.testID === 'lock-cover').length > 0;

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  updateSettings(appDeps.db, { onboarded: true });
  lockStore.dispatch({ type: 'disabled' });
  while (lockStore.get().suspended > 0) lockStore.dispatch({ type: 'resume' }); // a prompt a test left unanswered
  Object.assign(mockAuth, { cap: { biometric: 'fingerprint', deviceSecure: true }, answers: [], asked: 0, hold: null, capHold: null });
  mockRecents.setHideInRecents.mockClear();
  appListeners.clear();
  now = 1_000_000;
});
afterEach(unmount);

it('block switched off (app.json withAppLock enabled false): the app alone, no shield, no lock', async () => {
  const spy = jest.spyOn(config, 'appLockConfig').mockReturnValue({ enabled: false, blockScreenshots: false });
  put({ appLock: true });
  const c = await render(<App />);
  expect(c.queryAll((n) => n.props.testID === 'lock-shield')).toHaveLength(0);
  expect(texts(c)).toEqual(['Notes']);
  spy.mockRestore();
});

it('App lock off: the app as usual, Recents card shown, nothing asked', async () => {
  const c = await render(<App />);
  await settle(400);
  expect(lockScreen(c)).toBe(false);
  expect(flat(byId(c, 'lock-shield').props.style).opacity).toBeUndefined();
  expect(byId(c, 'lock-shield').props.importantForAccessibility).toBe('auto');
  expect(mockRecents.setHideInRecents).toHaveBeenCalledWith(false, false);
  expect(mockAuth.asked).toBe(0);
});

it('cold start with App lock on: locked from the first frame, the prompt comes by itself, success opens the app', async () => {
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {}); // never answers during the first check
  const c = await render(<App />);
  expect(lockScreen(c)).toBe(true);
  const shield = byId(c, 'lock-shield');
  expect(flat(shield.props.style).opacity).toBe(0);
  expect(shield.props.pointerEvents).toBe('none');
  expect(shield.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(texts(c)).toContain('Starter is locked');
  await settle(10);
  expect(texts(c)).toContain('Use Touch ID or your passcode to unlock.'); // jest-expo runs as iOS
  expect(mockRecents.setHideInRecents).toHaveBeenCalledWith(true, false);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  expect(byId(c, 'lock-unlock').props.accessibilityState).toMatchObject({ busy: true });
  // the second tap while the prompt is up asks nothing
  await tap(byId(c, 'lock-unlock'));
  expect(mockAuth.asked).toBe(1);
});

it('auto prompt success → unlocked; Recents re-applied when the app comes back', async () => {
  put({ appLock: true, lockAfter: '1min' });
  const c = await render(<App />);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  expect(lockScreen(c)).toBe(false);
  expect(flat(byId(c, 'lock-shield').props.style).opacity).toBeUndefined();
  mockRecents.setHideInRecents.mockClear();
  await appState('background');
  expect(cover(c)).toBe(true);
  expect(byId(c, 'lock-shield').props.importantForAccessibility).toBe('no-hide-descendants');
  now += 30_000; // under "Lock after"
  await appState('active');
  await settle(400);
  expect(cover(c)).toBe(false);
  expect(lockScreen(c)).toBe(false);
  expect(mockRecents.setHideInRecents).toHaveBeenCalledWith(true, false);
  expect(mockAuth.asked).toBe(1);
});

it('back after "Lock after" → locked, the prompt comes by itself; iOS inactive is not leaving', async () => {
  put({ appLock: true, lockAfter: '1min' });
  const c = await render(<App />);
  await settle(400);
  await appState('inactive');
  await appState('background');
  now += 61_000;
  await appState('active');
  expect(lockScreen(c)).toBe(true);
  await settle(400);
  expect(mockAuth.asked).toBe(2);
  expect(lockScreen(c)).toBe(false);
});

it('cancel: stays on the lock screen, no second prompt by itself; Unlock asks again', async () => {
  put({ appLock: true });
  mockAuth.answers = ['cancel', 'success'];
  const c = await render(<App />);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  expect(lockScreen(c)).toBe(true);
  expect(c.queryAll((n) => n.props.testID === 'lock-message')).toHaveLength(0);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  await doubleTap(byId(c, 'lock-unlock')); // two taps before a re-render: one prompt
  await settle();
  expect(mockAuth.asked).toBe(2);
  expect(lockScreen(c)).toBe(false);
});

it('Android: the hint names the fingerprint, never Apple names', async () => {
  const was = Platform.OS;
  Platform.OS = 'android';
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {});
  const c = await render(<App />);
  await settle(10);
  expect(texts(c)).toContain('Use your fingerprint or phone PIN to unlock.');
  Platform.OS = was;
});

it('index: one import for the root, Settings and the other blocks', () => {
  const lock = require('../index') as typeof import('../index');
  expect(Object.keys(lock).sort()).toEqual(['AppLockSettings', 'LOCK_AFTER', 'LockGate', 'appLockConfig', 'lockStore', 'openOutsideApp', 'withLockSuspended']);
});

it.each([
  ['lockout', 'Too many tries. Wait a moment, then try again.'],
  ['failed', "Couldn't check that. Try again."],
  ['unavailable', "Couldn't check that. Try again."],
] as const)('%s: says so and stays locked', async (answer, message) => {
  put({ appLock: true });
  mockAuth.answers = [answer];
  const c = await render(<App />);
  await settle(400);
  expect(lockScreen(c)).toBe(true);
  expect(texts(byId(c, 'lock-message'))).toEqual([message]);
});

it('still locked and the user leaves and comes back: the prompt comes again by itself', async () => {
  put({ appLock: true });
  mockAuth.answers = ['cancel', 'success'];
  const c = await render(<App />);
  await settle(400);
  await appState('background');
  await appState('active');
  await settle(400);
  expect(mockAuth.asked).toBe(2);
  expect(lockScreen(c)).toBe(false);
});

it('a prompt that never answers (A006 B-53): after leaving and coming back, Unlock works again', async () => {
  put({ appLock: true });
  let answer: () => void = () => {};
  mockAuth.hold = new Promise<void>((r) => (answer = r));
  const c = await render(<App />);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  await appState('background');
  expect(byId(c, 'lock-unlock').props.accessibilityState).toMatchObject({ busy: false });
  await appState('active');
  mockAuth.hold = null;
  answer();
  await settle(400);
  expect(lockScreen(c)).toBe(false);
  expect(lockStore.get().suspended).toBe(0);
});

it('no screen lock any more: opens without a prompt; the hint names the screen lock', async () => {
  put({ appLock: true });
  mockAuth.cap = { biometric: null, deviceSecure: false };
  mockAuth.hold = new Promise(() => {});
  const c = await render(<App />);
  await settle(50);
  expect(texts(c)).toContain('Use your passcode to unlock.'); // jest-expo runs as iOS
  await settle(400);
  expect(mockAuth.asked).toBe(0);
  expect(lockScreen(c)).toBe(false);
});

it('not onboarded: never the lock screen', async () => {
  put({ appLock: true, onboarded: false });
  const c = await render(<App />);
  expect(lockScreen(c)).toBe(false);
  expect(cover(c)).toBe(false);
});

it('App lock turned off elsewhere (Delete all data): the lock lets go at once', async () => {
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {});
  const c = await render(<App />);
  expect(lockScreen(c)).toBe(true);
  await setLock({ appLock: false });
  expect(lockScreen(c)).toBe(false);
  expect(mockRecents.setHideInRecents).toHaveBeenLastCalledWith(false, false);
});

it('blockScreenshots: FLAG_SECURE asked while App lock is on', async () => {
  const spy = jest.spyOn(config, 'appLockConfig').mockReturnValue({ enabled: true, blockScreenshots: true });
  put({ appLock: true });
  await render(<App />);
  expect(mockRecents.setHideInRecents).toHaveBeenCalledWith(true, true);
  spy.mockRestore();
});

it('a capability read that answers after unmount is dropped', async () => {
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {});
  let answer: () => void = () => {};
  mockAuth.capHold = new Promise<void>((r) => (answer = r));
  await render(<App />);
  await unmount();
  answer();
  await settle(10);
});

it('BACK on the lock screen does nothing; the Modal reports when shown; AppState unknown counts as in front', async () => {
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {});
  Object.defineProperty(AppState, 'currentState', { value: null, configurable: true, writable: true });
  const c = await render(<App />);
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
  expect(cover(c)).toBe(true); // locked: the cover is there under the lock screen anyway
  const modal = c.queryAll((n) => typeof n.props.onRequestClose === 'function')[0]!;
  await act(async () => {
    modal.props.onRequestClose();
    modal.props.onShow?.();
  });
  expect(lockScreen(c)).toBe(true);
});

it('monotonicNow: performance.now, or null where missing', () => {
  expect(typeof monotonicNow()).toBe('number');
  const was = performance.now;
  (performance as { now?: unknown }).now = undefined;
  expect(monotonicNow()).toBeNull();
  performance.now = was;
});

it('Android: a Sheet re-shown while locked (RN re-creates it on return) → the lock screen is made again on top, no second prompt', async () => {
  const was = Platform.OS;
  Platform.OS = 'android';
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {});
  const c = await render(<App />);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  const modal = () => c.queryAll((n) => typeof n.props.onRequestClose === 'function' && n.props.animationType === 'none')[0]!;
  const before = modal();
  await act(async () => overlayShown());
  expect(modal()).not.toBe(before);
  expect(lockScreen(c)).toBe(true);
  await settle(400);
  expect(mockAuth.asked).toBe(1);
  Platform.OS = was;
});

it('iOS: an overlay shown changes nothing', async () => {
  put({ appLock: true });
  mockAuth.hold = new Promise(() => {});
  const c = await render(<App />);
  const before = c.queryAll((n) => typeof n.props.onRequestClose === 'function')[0];
  await act(async () => overlayShown());
  expect(c.queryAll((n) => typeof n.props.onRequestClose === 'function')[0]).toBe(before);
});
