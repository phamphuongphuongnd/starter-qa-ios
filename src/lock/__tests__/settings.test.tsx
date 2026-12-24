/** Settings › Security: App lock switch (confirmed with the prompt), Lock after. Real settings on an in-memory database. */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('@/features/settings/testing/mocks').windowDimensions());
jest.mock('react-native-safe-area-context', () => require('@/features/settings/testing/mocks').safeArea());
jest.mock('react-native-gesture-handler', () => require('@/features/settings/testing/mocks').gestures());
jest.mock('expo-haptics', () => require('@/features/settings/testing/mocks').haptics());
jest.mock('expo-sqlite', () => require('@/features/settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('@/features/settings/testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('@/features/settings/testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('@/features/settings/testing/mocks').crypto());
jest.mock('expo-localization', () => require('@/features/settings/testing/mocks').localization());

/* eslint-disable import/first -- after the mocks */
import { Platform } from 'react-native';

import { appDeps } from '@/db/app';
import { updateSettings } from '@/db/repos/settings';
import { byId, doubleTap, render, settle, tap, texts, unmount, written } from '@/features/settings/testing/harness';

import { AppLockSettings } from '../AppLockSettings';
import * as config from '../config';
import type { AuthAdapter, AuthResult, AuthText } from '../controller';
import type { AuthCapability } from '../lock';
import * as store from '../store';
/* eslint-enable import/first */

/** App lock values (device.* rows, ../store.ts) and, if given, the onboarding flag. */
const put = ({ onboarded, ...lockValues }: { appLock?: boolean; lockAfter?: 'immediately' | '1min' | '5min'; onboarded?: boolean }) => {
  if (onboarded !== undefined) updateSettings(appDeps.db, { onboarded });
  store.writeLockSettings(appDeps.db, lockValues);
};

function fake(cap: AuthCapability, answers: AuthResult[] = []) {
  const prompts: string[] = [];
  let release: (() => void) | null = null;
  const adapter: AuthAdapter = {
    capability: async () => cap,
    authenticate: async (text: AuthText) => {
      prompts.push(text.prompt);
      if (answers[0] === ('hold' as never)) {
        answers.shift();
        await new Promise<void>((r) => (release = r));
      }
      return answers.shift() ?? 'success';
    },
    cancel: async () => {},
  };
  return { adapter, prompts, release: () => release?.() };
}

const SECURE: AuthCapability = { biometric: 'face', deviceSecure: true };
const lock = () => store.readLockSettings(appDeps.db);
const show = async (adapter: AuthAdapter) => {
  const c = await render(<AppLockSettings adapter={adapter} />);
  await settle();
  return c;
};
const flip = async (c: Awaited<ReturnType<typeof render>>) => {
  await tap(byId(c, 'row-app-lock'));
  await settle();
  await written(['settings']);
};

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  updateSettings(appDeps.db, { onboarded: true });
});
afterEach(unmount);

it('block switched off: nothing in Settings', async () => {
  const spy = jest.spyOn(config, 'appLockConfig').mockReturnValue({ enabled: false, blockScreenshots: false });
  const c = await render(<AppLockSettings adapter={fake(SECURE).adapter} />);
  expect(texts(c)).toEqual([]);
  spy.mockRestore();
});

it('defaults: "App lock" off, the platform wording, no "Lock after"; no adapter given → the phone one (jest-expo: no screen lock)', async () => {
  const mine = await show(fake(SECURE).adapter);
  expect(texts(mine)).toEqual(['SECURITY', 'App lock', 'Ask for Face ID, Touch ID or your passcode to open Starter']);
  const c = await render(<AppLockSettings />);
  await settle();
  expect(texts(c)).toEqual(['SECURITY', 'App lock', 'Set a screen lock (PIN, pattern or password) on your phone first.']);
  expect(byId(c, 'row-app-lock').props.accessibilityState).toMatchObject({ checked: false });
  expect(texts(c)).not.toContain('Lock after');
});

it('Android wording', async () => {
  const was = Platform.OS;
  Platform.OS = 'android';
  const c = await show(fake(SECURE).adapter);
  expect(texts(c)).toContain('Ask for your fingerprint, face or phone PIN to open Starter');
  Platform.OS = was;
});

it('on: asks first, then saves and says so; "Lock after" appears', async () => {
  const f = fake(SECURE);
  const c = await show(f.adapter);
  await flip(c);
  expect(f.prompts).toEqual(['Turn on App lock']);
  expect(lock().appLock).toBe(true);
  expect(texts(c)).toEqual(expect.arrayContaining(['App lock is on', 'Lock after', 'Immediately']));
});

it('on, cancelled: stays off, says nothing', async () => {
  const c = await show(fake(SECURE, ['cancel']).adapter);
  await flip(c);
  expect(lock().appLock).toBe(false);
  expect(texts(c)).not.toContain('App lock is on');
});

it.each([
  ['lockout', 'Too many tries. Wait a moment, then try again.'],
  ['failed', "Couldn't check that. Try again."],
  ['unavailable', "Couldn't check that. Try again."],
] as const)('on, %s: stays off and says why', async (answer, message) => {
  const c = await show(fake(SECURE, [answer]).adapter);
  await flip(c);
  expect(lock().appLock).toBe(false);
  expect(texts(c)).toContain(message);
});

it('no screen lock on the phone: the row says so, switching on only tells how', async () => {
  const c = await show(fake({ biometric: null, deviceSecure: false }).adapter);
  expect(texts(c)).toContain('Set a screen lock (PIN, pattern or password) on your phone first.');
  await flip(c);
  expect(lock().appLock).toBe(false);
  expect(texts(c).filter((x) => x.startsWith('Set a screen lock'))).toHaveLength(2); // row + toast
});

it('off: asks first; a cancelled prompt keeps it on', async () => {
  put({ appLock: true });
  const f = fake(SECURE, ['cancel']);
  const c = await show(f.adapter);
  await flip(c);
  expect(f.prompts).toEqual(['Turn off App lock']);
  expect(lock().appLock).toBe(true);
  await flip(c);
  expect(lock().appLock).toBe(false);
  expect(texts(c)).not.toContain('App lock is on');
  expect(texts(c)).not.toContain('Lock after');
});

it('off on a phone whose screen lock is gone: off without asking (nothing could be asked)', async () => {
  put({ appLock: true });
  const f = fake({ biometric: null, deviceSecure: false });
  const c = await show(f.adapter);
  expect(texts(c)).toContain('Ask for Face ID, Touch ID or your passcode to open Starter'); // the hint while it is on
  await flip(c);
  expect(f.prompts).toEqual([]);
  expect(lock().appLock).toBe(false);
});

it('one prompt at a time: a second tap while it is up does nothing', async () => {
  const f = fake(SECURE, ['hold' as never, 'success']);
  const c = await show(f.adapter);
  await tap(byId(c, 'row-app-lock'));
  await settle();
  expect(byId(c, 'row-app-lock').props.accessibilityState).toMatchObject({ disabled: true });
  await byId(c, 'row-app-lock').props.onClick?.({ stopPropagation() {}, nativeEvent: {} });
  expect(f.prompts).toHaveLength(1);
  f.release();
  await settle();
  await written(['settings']);
  expect(lock().appLock).toBe(true);
});

it('a double tap (before anything re-renders) asks once', async () => {
  const f = fake(SECURE, ['hold' as never]);
  const c = await show(f.adapter);
  await doubleTap(byId(c, 'row-app-lock'));
  expect(f.prompts).toHaveLength(1);
  f.release();
  await settle();
  await written(['settings']);
  expect(lock().appLock).toBe(true);
});

it('Lock after: the sheet writes the choice and the row follows', async () => {
  put({ appLock: true });
  const c = await show(fake(SECURE).adapter);
  await tap(byId(c, 'row-lock-after'));
  await settle();
  expect(byId(c, 'lock-after-immediately').props.accessibilityState).toMatchObject({ checked: true });
  await tap(byId(c, 'lock-after-5min'));
  await settle();
  await written(['settings']);
  expect(lock().lockAfter).toBe('5min');
  expect(texts(c)).toContain('After 5 minutes');
  // closed without a choice (BACK): nothing changes
  await tap(byId(c, 'row-lock-after'));
  await settle();
  const { act } = require('react') as typeof import('react');
  await act(async () => c.queryAll((n) => typeof n.props.onRequestClose === 'function').forEach((n) => n.props.onRequestClose()));
  await settle(500);
  expect(c.queryAll((n) => n.props.testID === 'lock-after-1min')).toHaveLength(0);
  expect(lock().lockAfter).toBe('5min');
});

it('a write that fails says so and changes nothing', async () => {
  put({ appLock: true });
  const spy = jest.spyOn(store, 'writeLockSettings').mockImplementation(() => {
    throw new Error('disk full');
  });
  const c = await show(fake(SECURE).adapter);
  await tap(byId(c, 'row-lock-after'));
  await settle();
  await tap(byId(c, 'lock-after-1min'));
  await settle();
  expect(texts(c)).toContain("Couldn't save that. Try again.");
  await flip(c); // turning off fails too: still on
  expect(lock()).toMatchObject({ appLock: true, lockAfter: 'immediately' });
  spy.mockRestore();
  // the same failure while turning ON: no "App lock is on"
  put({ appLock: false });
  await written(['settings']);
  const spy2 = jest.spyOn(store, 'writeLockSettings').mockImplementation(() => {
    throw new Error('disk full');
  });
  await flip(c);
  expect(texts(c)).not.toContain('App lock is on');
  spy2.mockRestore();
});
