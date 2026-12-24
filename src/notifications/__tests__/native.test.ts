/** expo-notifications glue (the fake module from jest.setup.js): permission mapping, scheduling payload, channel, taps. */
const mockSuspended = jest.fn();
jest.mock('@/lock/outside', () => ({
  withLockSuspended: <T,>(fn: () => Promise<T>) => {
    mockSuspended();
    return fn();
  },
}));

/* eslint-disable import/first -- after the mocks */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { CHANNEL_ID, expoAdapter, GROUP, listenForTaps, resetHandledTaps, setupNative } from '../native';
import { expoFake } from '../testing/fakeExpo';
/* eslint-enable import/first */

beforeEach(() => {
  expoFake.reset();
  resetHandledTaps();
  jest.useRealTimers();
});

describe('expoAdapter', () => {
  it('permission: Android 13+ fresh install ("denied", can ask) reads undetermined (B-140)', async () => {
    expoFake.setPermission({ status: 'denied', granted: false, canAskAgain: true });
    expect(await expoAdapter.permission()).toBe('undetermined');
  });

  it('requestPermission: prompts only while undetermined; returns the answer', async () => {
    expect(await expoAdapter.requestPermission()).toBe('granted');
    expect(expoFake.state.requests).toBe(1);
    expect(await expoAdapter.requestPermission()).toBe('granted');
    expect(expoFake.state.requests).toBe(1);
    expoFake.reset();
    expoFake.setPermission({ status: 'denied', granted: false, canAskAgain: false });
    expect(await expoAdapter.requestPermission()).toBe('denied');
    expect(expoFake.state.requests).toBe(0);
    expoFake.reset();
    expoFake.state.answer = { status: 'denied', granted: false, canAskAgain: true };
    expect(await expoAdapter.requestPermission()).toBe('undetermined');
    expect(Notifications.requestPermissionsAsync).toHaveBeenLastCalledWith({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
    // Every prompt runs with App lock held off (B-LK-02): one per prompt actually shown, none when nothing was asked.
    expect(mockSuspended).toHaveBeenCalledTimes(2);
  });

  it('schedule: a DATE trigger on the reminders channel, one group (A010 B-14), the path in data; cancel / list', async () => {
    const at = new Date(2027, 0, 1, 9, 0);
    await expoAdapter.schedule({ id: 'app-note-3', title: 'Lunch', body: 'With Mai', at, url: '/note/3' });
    expect(expoFake.state.scheduled.get('app-note-3')).toEqual({
      identifier: 'app-note-3',
      content: { title: 'Lunch', body: 'With Mai', data: { url: '/note/3' }, threadIdentifier: GROUP, sound: true },
      trigger: { type: 'date', date: at, channelId: CHANNEL_ID },
    });
    expect(await expoAdapter.scheduledIds()).toEqual(['app-note-3']);
    await expoAdapter.cancel('app-note-3');
    expect(await expoAdapter.scheduledIds()).toEqual([]);
  });
});

describe('exact alarms ("Alarms & reminders")', () => {
  it('exactAllowed reads it; requestExact opens the page under withLockSuspended and answers what the user did', async () => {
    expect(await expoAdapter.exactAllowed()).toBe(false);
    mockSuspended.mockClear();
    expect(await expoAdapter.requestExact()).toBe(true);
    expect(mockSuspended).toHaveBeenCalledTimes(1);
    expect(await expoAdapter.exactAllowed()).toBe(true);
    expoFake.reset();
    expoFake.state.exactAnswer = false;
    expect(await expoAdapter.requestExact()).toBe(false);
  });
});

describe('setupNative', () => {
  it('foreground reminders show as a banner with sound; Android gets its translated channel, iOS none', async () => {
    const os = Platform.OS;
    try {
      Platform.OS = 'android';
      await setupNative('Reminders');
      expect(await expoFake.state.handler!.handleNotification()).toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false });
      expect(expoFake.state.channels.get(CHANNEL_ID)).toEqual({ name: 'Reminders', importance: 4 });
      expoFake.reset();
      Platform.OS = 'ios';
      await setupNative('Reminders');
      expect(expoFake.state.handler).not.toBeNull();
      expect(expoFake.state.channels.size).toBe(0);
    } finally {
      Platform.OS = os;
    }
  });
});

describe('listenForTaps', () => {
  it('a tap while running opens its path; a dismiss, a foreign payload or the same tap twice do nothing; stop listening', async () => {
    const open = jest.fn();
    const off = listenForTaps(open);
    const tap = expoFake.response('/note/4', 'app-note-4', undefined, 1);
    expoFake.tap(tap);
    expoFake.tap(tap);
    expoFake.tap(expoFake.response('/note/5', 'app-note-5', 'expo.modules.notifications.actions.DISMISS', 2));
    expoFake.tap(expoFake.response('https://x', 'app-x', undefined, 3));
    await new Promise((r) => setTimeout(r, 5));
    expect(open.mock.calls).toEqual([['/note/4']]);
    off();
    expoFake.tap(expoFake.response('/note/6', 'app-note-6', undefined, 4));
    await new Promise((r) => setTimeout(r, 5));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('the tap that cold-started the app opens after the delay, once (also when the listener gets it again); then it is cleared', async () => {
    jest.useFakeTimers();
    const cold = expoFake.response('/note/9', 'app-note-9', undefined, 7);
    expoFake.state.lastResponse = cold;
    const open = jest.fn();
    const off = listenForTaps(open, 400);
    expect(expoFake.state.lastResponse).toBeNull();
    expoFake.tap(cold);
    jest.advanceTimersByTime(399);
    expect(open).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(open.mock.calls).toEqual([['/note/9']]);
    off();
  });

  it('unmounting before the cold-start delay ends opens nothing; no last response is fine; default delay', () => {
    jest.useFakeTimers();
    expoFake.state.lastResponse = expoFake.response('/note/1', 'app-note-1', undefined, 8);
    const open = jest.fn();
    listenForTaps(open)();
    jest.advanceTimersByTime(1000);
    expect(open).not.toHaveBeenCalled();
    const off = listenForTaps(open);
    off();
    expect(open).not.toHaveBeenCalled();
  });
});
