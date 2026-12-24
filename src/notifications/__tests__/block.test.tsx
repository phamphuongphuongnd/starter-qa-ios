/**
 * The notifications block wired to the app (index.tsx): the root (taps, sync at start / after data changes / on foreground),
 * the demo plan from notes, permission helpers, Settings › Notifications, the app.json switch off. Real database (in memory),
 * the fake expo-notifications of jest.setup.js.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../../features/settings/testing/mocks').windowDimensions());
jest.mock('expo-router', () => require('../../features/settings/testing/mocks').expoRouter());
jest.mock('react-native-safe-area-context', () => require('../../features/settings/testing/mocks').safeArea());
jest.mock('expo-sqlite', () => require('../../features/settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../../features/settings/testing/mocks').dbClient());
jest.mock('expo-haptics', () => require('../../features/settings/testing/mocks').haptics());
const mockConfig = { notifications: true as unknown, exact: false };
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { notifications: mockConfig.notifications, notificationsExact: mockConfig.exact } };
    },
  },
}));

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import { db } from '@/db';
import { deleteAllRows } from '@/db/repos/data';
import { deleteNoteRow, insertNote, updateNoteRow } from '@/db/repos/notes';
import { updateSettings } from '@/db/repos/settings';
import { localDateTime } from '@/domain/reminders';

import { allById, byId, render, settle, tap, texts, unmount, written } from '../../features/settings/testing/harness';
import { nav } from '../../features/settings/testing/mocks';
import {
  ensureNotificationPermission,
  notificationPermission,
  NotificationsRoot,
  NotificationsSettings,
  openNotificationSettings,
  refreshNotifications,
  turnOnNotifications,
} from '../index';
import { resetHandledTaps } from '../native';
import { NotificationsSettingsView } from '../SettingsRow';
import { usePermissionState } from '../usePermission';
import { planNoteReminders, readReminderPlan } from '../reminders';
import { CHANGE_SYNC_MS, FIRST_SYNC_MS } from '../root';
import { expoFake } from '../testing/fakeExpo';
/* eslint-enable import/first */

const inMinutes = (m: number) => localDateTime(new Date(Date.now() + m * 60_000));
const addNote = (title: string, remindAt: string | null, body = '') =>
  insertNote(db, { title, body, amountCents: null, date: '2026-12-01', photoPath: null, remindAt, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
const ours = () => expoFake.ids().filter((id) => id.startsWith('app-')).sort();

/** AppState listeners, so a test can bring the app back to the foreground. */
const appStateHandlers = new Set<(s: string) => void>();
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
  appStateHandlers.add(h);
  return { remove: () => appStateHandlers.delete(h) };
}) as never);
const foreground = () => act(async () => appStateHandlers.forEach((h) => h('active')));
const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);

beforeEach(async () => {
  await unmount();
  expoFake.reset();
  resetHandledTaps();
  deleteAllRows(db);
  nav.reset();
  openSettings.mockClear();
  mockConfig.notifications = true;
  mockConfig.exact = false;
});

describe('demo plan (reminders.ts)', () => {
  it('each note with a reminder from this minute on → title, first line of the note (or the default), tap → the note', () => {
    const a = addNote('Lunch', inMinutes(30), '  With Mai\nsecond line');
    const b = addNote('Call', inMinutes(10));
    addNote('Past', inMinutes(-10));
    addNote('None', null);
    const plan = readReminderPlan(db, new Date());
    expect(plan.map((n) => [n.id, n.title, n.body, n.url])).toEqual([
      [`app-note-${b}`, 'Call', 'Tap to open the note', `/note/${b}`],
      [`app-note-${a}`, 'Lunch', 'With Mai', `/note/${a}`],
    ]);
  });

  it('an unreadable stored value is skipped', () => {
    expect(planNoteReminders([{ id: 1, title: 'x', body: '', remindAt: 'soon' }])).toEqual([]);
  });
});

describe('NotificationsRoot', () => {
  it('nothing before the first sync; then the reminders; edit / delete / Delete all follow (B-61: a deleted note never rings)', async () => {
    expoFake.grant();
    const a = addNote('Lunch', inMinutes(30));
    const b = addNote('Call', inMinutes(60));
    await render(<NotificationsRoot />);
    expect(ours()).toEqual([]);
    await settle(FIRST_SYNC_MS + 100);
    expect(ours()).toEqual([`app-note-${a}`, `app-note-${b}`].sort());

    updateNoteRow(db, a, { remindAt: inMinutes(90) });
    deleteNoteRow(db, b);
    await written(['notes']);
    await settle(CHANGE_SYNC_MS + 100);
    expect(ours()).toEqual([`app-note-${a}`]);
    expect((expoFake.state.scheduled.get(`app-note-${a}`)!.trigger as { date: Date }).date.getTime()).toBeGreaterThan(Date.now() + 80 * 60_000);

    // "Delete all data": one `delete from` (no notes event on the phone) + a setting in the same transaction.
    deleteAllRows(db, (tx) => updateSettings(tx, { deletePending: null }));
    await written(['settings']);
    await settle(CHANGE_SYNC_MS + 100);
    expect(ours()).toEqual([]);
  });

  it('permission granted in the phone\'s Settings while away → back in the app, the reminder is scheduled (A008 B-58)', async () => {
    const a = addNote('Lunch', inMinutes(30));
    await render(<NotificationsRoot />);
    await settle(FIRST_SYNC_MS + 100);
    expect(ours()).toEqual([]);
    expoFake.grant();
    await foreground();
    await settle();
    expect(ours()).toEqual([`app-note-${a}`]);
  });

  it('data back from a backup (file restore or Android Auto Backup on a new phone): the next start schedules it; on a new phone only once allowed', async () => {
    // A restore replaces every row and announces every table (backup service `tablesChanged`).
    expoFake.grant();
    await render(<NotificationsRoot />);
    await settle(FIRST_SYNC_MS + 100);
    const { replaceAllData } = require('@/db/repos/data') as typeof import('@/db/repos/data');
    replaceAllData(db, { notes: [{ id: 3, title: 'Restored', body: '', amountCents: null, date: '2026-12-01', photoPath: null, remindAt: inMinutes(45), createdAt: 'x', updatedAt: 'x' }] });
    await written(['notes', 'settings']);
    await settle(CHANGE_SYNC_MS + 100);
    expect(ours()).toEqual(['app-note-3']);
    // Auto Backup → new phone: the database came, the phone's schedule and permission did not. First start: permission not
    // asked yet → nothing scheduled, Settings says "Off"; once allowed (a reminder saved, the Settings row) → scheduled.
    await unmount();
    expoFake.reset();
    await render(<NotificationsRoot />);
    await settle(FIRST_SYNC_MS + 100);
    expect(ours()).toEqual([]);
    await turnOnNotifications('undetermined');
    await settle();
    expect(ours()).toEqual(['app-note-3']);
  });

  it('a tap opens the note; the tap that cold-started the app too, after the first screen', async () => {
    expoFake.state.lastResponse = expoFake.response('/note/7', 'app-note-7', undefined, 1);
    await render(<NotificationsRoot />);
    expect(nav.push).not.toHaveBeenCalled();
    await settle(450);
    expect(nav.push).toHaveBeenLastCalledWith('/note/7');
    await act(async () => expoFake.tap(expoFake.response('/note/8', 'app-note-8', undefined, 2)));
    await settle(10);
    expect(nav.push).toHaveBeenLastCalledWith('/note/8');
  });

  it('unmounted: no more taps, no foreground sync', async () => {
    await render(<NotificationsRoot />);
    await unmount();
    expect(expoFake.state.listeners.size).toBe(0);
    expect(appStateHandlers.size).toBe(0);
  });

  it('a background (non-active) app state change does nothing', async () => {
    expoFake.grant();
    addNote('Lunch', inMinutes(30));
    await render(<NotificationsRoot />);
    await act(async () => appStateHandlers.forEach((h) => h('background')));
    await settle();
    expect(ours()).toEqual([]);
  });
});

describe('helpers', () => {
  it('refreshNotifications schedules now (granted)', async () => {
    expoFake.grant();
    const a = addNote('Lunch', inMinutes(30));
    await refreshNotifications();
    expect(ours()).toEqual([`app-note-${a}`]);
  });

  it('before the prompt the Android channel exists (Android wants it first), with its translated name', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      await ensureNotificationPermission();
      expect(expoFake.state.channels.get('reminders')?.name).toBe('Reminders');
    } finally {
      Platform.OS = os;
    }
  });

  it('ensureNotificationPermission: the prompt, then a sync; a failure answers undetermined', async () => {
    const a = addNote('Lunch', inMinutes(30));
    expect(await ensureNotificationPermission()).toBe('granted');
    expect(expoFake.state.requests).toBe(1);
    await settle();
    expect(ours()).toEqual([`app-note-${a}`]);
    expoFake.reset();
    expoFake.state.failNext.add('getPermissionsAsync');
    expect(await ensureNotificationPermission()).toBe('undetermined');
  });

  it('turnOnNotifications: blocked → phone Settings; undetermined → prompt; a failure keeps the state', async () => {
    expect(await turnOnNotifications('denied')).toBe('denied');
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(expoFake.state.requests).toBe(0);
    expect(await turnOnNotifications('undetermined')).toBe('granted');
    expect(expoFake.state.requests).toBe(1);
    expoFake.reset();
    expoFake.state.failNext.add('requestPermissionsAsync');
    expect(await turnOnNotifications('undetermined')).toBe('undetermined');
  });

  it('notificationPermission answers undetermined when the module fails; openNotificationSettings swallows a failure', async () => {
    expoFake.state.failNext.add('getPermissionsAsync');
    expect(await notificationPermission()).toBe('undetermined');
    openSettings.mockRejectedValueOnce(new Error('no settings app') as never);
    openNotificationSettings();
    await settle(5);
    expect(openSettings).toHaveBeenCalled();
  });
});

describe('Settings › Notifications', () => {
  const row = (c: Awaited<ReturnType<typeof render>>) => byId(c, 'row-notifications');

  it('not on yet: "Off" — tap → the prompt → "On" (read again)', async () => {
    const c = await render(<NotificationsSettings />);
    await settle();
    expect(texts(c)).toEqual(expect.arrayContaining(['Notifications', 'Off', 'Tap to turn on reminders']));
    await tap(row(c));
    await settle();
    expect(expoFake.state.requests).toBe(1);
    expect(texts(c)).toEqual(expect.arrayContaining(['On', 'Reminders from your notes can show']));
    // On: a tap opens the phone's Settings (to turn them off there).
    await tap(row(c));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('blocked: "Off in phone settings" — tap → the phone\'s Settings; turned on there → "On" when the app comes back', async () => {
    expoFake.setPermission({ status: 'denied', granted: false, canAskAgain: false });
    const c = await render(<NotificationsSettings />);
    await settle();
    expect(texts(c)).toEqual(expect.arrayContaining(['Off in phone settings', 'Tap to open phone settings']));
    await tap(row(c));
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(expoFake.state.requests).toBe(0);
    expoFake.grant();
    await act(async () => appStateHandlers.forEach((h) => h('background'))); // leaving reads nothing
    await settle();
    expect(texts(c)).toContain('Off in phone settings');
    await foreground();
    await settle();
    expect(texts(c)).toContain('On');
  });

  it('closed before the permission was read: the late answer is dropped (no state set after unmount)', async () => {
    let answer!: (p: 'granted') => void;
    const read = jest.fn(() => new Promise<'granted'>((r) => (answer = r)));
    const seen: unknown[] = [];
    const Probe = () => {
      seen.push(usePermissionState(read).permission);
      return null;
    };
    await render(<Probe />);
    await unmount();
    await act(async () => answer('granted'));
    expect(seen.every((p) => p === null)).toBe(true);
  });

  it('before the first read the row waits (…, disabled)', async () => {
    const c = await render(<NotificationsSettingsView permission={null} onTurnOn={() => {}} onOpenSettings={() => {}} />);
    expect(texts(c)).toContain('…');
    expect(row(c).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('exactAlarms (switch option, off by default)', () => {
  const schedules = () => (require('expo-notifications') as { scheduleNotificationAsync: jest.Mock }).scheduleNotificationAsync.mock.calls.length;

  it('"Alarms & reminders" allowed later → every reminder is armed again (an alarm keeps the way it was armed)', async () => {
    mockConfig.exact = true;
    expoFake.grant();
    addNote('Lunch', inMinutes(30));
    addNote('Call', inMinutes(60));
    await refreshNotifications();
    const before = schedules();
    await refreshNotifications();
    expect(schedules()).toBe(before); // nothing changed: nothing armed again
    expoFake.state.exact = true;
    await refreshNotifications();
    expect(schedules()).toBe(before + 2);
  });

  it('the option off: the phone\'s exact-alarm state is never read for scheduling', async () => {
    expoFake.grant();
    addNote('Lunch', inMinutes(30));
    const exactRead = (require('expo-notifications') as { getExactAlarmPermissionsAsync: jest.Mock }).getExactAlarmPermissionsAsync;
    exactRead.mockClear();
    await refreshNotifications();
    expect(exactRead).not.toHaveBeenCalled();
  });

  it('Settings: "Reminders on time · May be late" → tap opens "Alarms & reminders" → "On"; only with notifications on and the option', async () => {
    mockConfig.exact = true;
    expoFake.grant();
    const c = await render(<NotificationsSettings />);
    await settle();
    expect(texts(c)).toEqual(expect.arrayContaining(['Reminders on time', 'May be late', 'Tap to allow alarms & reminders']));
    await tap(byId(c, 'row-on-time'));
    await settle();
    expect(expoFake.state.exactRequests).toBe(1);
    expect(texts(c)).toEqual(expect.arrayContaining(['Reminders show at the exact time']));
    // A failing page (no permission declared in this build) is swallowed.
    expoFake.state.failNext.add('requestExactAlarmPermissionsAsync');
    await tap(byId(c, 'row-on-time'));
    await settle();
    await unmount();
    expoFake.reset();
    const off = await render(<NotificationsSettings />);
    await settle();
    expect(allById(off, 'row-on-time')).toHaveLength(0); // notifications not on yet
    mockConfig.exact = false;
    expoFake.grant();
    const noOption = await render(<NotificationsSettings />);
    await settle();
    expect(allById(noOption, 'row-on-time')).toHaveLength(0);
  });

  it('the on-time row waits before its first read; a failing read counts as "may be late"', async () => {
    const c = await render(<NotificationsSettingsView permission="granted" onTurnOn={() => {}} onOpenSettings={() => {}} onTime={{ allowed: null, onPress: () => {} }} />);
    expect(byId(c, 'row-on-time').props.accessibilityState).toMatchObject({ disabled: true });
    mockConfig.exact = true;
    expoFake.grant();
    expoFake.state.failNext.add('getExactAlarmPermissionsAsync');
    const d = await render(<NotificationsSettings />);
    await settle();
    expect(texts(d)).toContain('May be late');
    // Notifications read, exact not yet: the on-time row waits.
    (require('expo-notifications') as { getExactAlarmPermissionsAsync: jest.Mock }).getExactAlarmPermissionsAsync.mockImplementationOnce(() => new Promise(() => {}));
    const e = await render(<NotificationsSettings />);
    await settle();
    expect(byId(e, 'row-on-time').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a failing exact read while scheduling counts as inexact (the sync still runs)', async () => {
    mockConfig.exact = true;
    expoFake.grant();
    addNote('Lunch', inMinutes(30));
    expoFake.state.failNext.add('getExactAlarmPermissionsAsync');
    await refreshNotifications();
    expect(ours()).toHaveLength(1);
  });
});

describe('app.json switch off (plugins/withNotifications enabled: false)', () => {
  it('no row, no sync, no tap listener, refresh is a no-op', async () => {
    mockConfig.notifications = false;
    expoFake.grant();
    addNote('Lunch', inMinutes(30));
    const c = await render(
      <>
        <NotificationsRoot />
        <NotificationsSettings />
      </>,
    );
    await settle(FIRST_SYNC_MS + 100);
    expect(texts(c)).not.toContain('Notifications');
    expect(expoFake.state.listeners.size).toBe(0);
    await refreshNotifications();
    expect(ours()).toEqual([]);
  });
});
