/**
 * "Remind me" on the note form (the notifications block's demo): picked day + time, errors under the fields (Save never
 * disabled), the permission asked on Save (never before), a refusal still saves and points to the phone's Settings, the
 * reminder scheduled / cleared, the app.json switch off. Real services + database, the fake expo-notifications (jest.setup.js).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../../settings/testing/mocks').windowDimensions());
jest.mock('expo-router', () => require('../../settings/testing/mocks').expoRouter());
jest.mock('react-native-safe-area-context', () => require('../../settings/testing/mocks').safeArea());
jest.mock('react-native-screens', () => require('../../settings/testing/mocks').screens());
jest.mock('react-native-gesture-handler', () => require('../../settings/testing/mocks').gestures());
jest.mock('expo-sqlite', () => require('../../settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../../settings/testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('../../settings/testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('../../settings/testing/mocks').crypto());
jest.mock('expo-localization', () => require('../../settings/testing/mocks').localization());
jest.mock('expo-image', () => require('../../settings/testing/mocks').expoImage());
jest.mock('expo-haptics', () => require('../../settings/testing/mocks').haptics());
const mockConfig = { notifications: true as unknown, exact: false };
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { version: '1.0.0', extra: { notifications: mockConfig.notifications, notificationsExact: mockConfig.exact } };
    },
  },
}));

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { AccessibilityInfo, Linking } from 'react-native';

import { appDeps } from '@/db/app';
import { deleteAllRows } from '@/db/repos/data';
import { getNote, insertNote } from '@/db/repos/notes';
import { updateSettings } from '@/db/repos/settings';
import { localDate } from '@/domain/dates';
import { localDateTime } from '@/domain/reminders';
import { resetExactPrompt } from '@/notifications/exact';
import { expoFake } from '@/notifications/testing/fakeExpo';

import { allById, byId, byLabel, render, settle, tap, texts, unmount } from '../../settings/testing/harness';
import { nav } from '../../settings/testing/mocks';
import { NoteEditScreen } from '../NoteEditScreen';
/* eslint-enable import/first */

type Container = Awaited<ReturnType<typeof render>>;
const db = appDeps.db;
const a11yEvent = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
const a11yFocused = () => (a11yEvent.mock.calls.at(-1)?.[0] as { props?: { testID?: string } } | undefined)?.props?.testID;
const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const addNote = (remindAt: string | null = null) =>
  insertNote(db, { title: 'Lunch', body: 'With Mai', amountCents: null, date: '2026-12-14', photoPath: null, remindAt, createdAt: '2026-12-14T09:00:00Z', updatedAt: '2026-12-14T09:00:00Z' });

/** Opens a picker field (the iOS sheet in Jest), turns it to `d`, Done. */
async function pick(c: Container, id: 'field-remind-date' | 'field-remind-time', d: Date) {
  await tap(byId(c, id));
  await act(async () => byId(c, 'picker-native').props.onChange({ type: 'set' }, d));
  await tap(byId(c, 'picker-done'));
  await settle(250);
}
async function save(c: Container) {
  await tap(byId(c, 'save'));
  await settle(60);
}
const remindSwitch = (c: Container) => byId(c, 'remind-switch');

beforeEach(() => {
  deleteAllRows(db);
  updateSettings(db, { onboarded: true });
  expoFake.reset();
  nav.reset();
  openSettings.mockClear();
  a11yEvent.mockClear();
  mockConfig.notifications = true;
  mockConfig.exact = false;
  resetExactPrompt();
});
afterEach(unmount);

describe('Remind me — new note', () => {
  it('off by default (no fields, nothing asked); on → day + next full hour ready; Save asks, stores and schedules it', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    expect(remindSwitch(c).props.accessibilityState).toMatchObject({ checked: false });
    expect(allById(c, 'field-remind-date')).toHaveLength(0);
    await tap(remindSwitch(c));
    expect(remindSwitch(c).props.accessibilityState).toMatchObject({ checked: true });
    const next = new Date();
    next.setHours(next.getHours() + 1, 0, 0, 0);
    expect(byId(c, 'field-remind-time').props.accessibilityLabel).toMatch(/^At, \d{1,2}:00 (AM|PM)$/);
    expect(expoFake.state.requests).toBe(0); // never before Save
    await act(async () => byId(c, 'field-title').props.onChangeText('Call the bank'));
    await save(c);
    expect(expoFake.state.requests).toBe(1);
    const [row] = require('@/db/repos/notes').listNotes(db);
    expect(row.remindAt).toBe(localDateTime(next));
    await settle(60);
    expect(expoFake.ids()).toEqual([`app-note-${row.id}`]);
    expect(nav.back).toHaveBeenCalled();
  });

  it('a time already past today → the error floats under the time field, TalkBack goes there; nothing saved or asked', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await act(async () => byId(c, 'field-title').props.onChangeText('Call'));
    await tap(remindSwitch(c));
    await pick(c, 'field-remind-date', new Date());
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    await pick(c, 'field-remind-time', midnight);
    await save(c);
    expect(texts(c)).toContain('Pick a time later than now');
    expect(a11yFocused()).toBe('field-remind-time');
    expect(byId(c, 'save').props.accessibilityState.disabled).toBe(false);
    expect(require('@/db/repos/notes').countNotes(db)).toBe(0);
    expect(expoFake.state.requests).toBe(0);
    // Picking another time clears the error.
    await pick(c, 'field-remind-time', later(120));
    expect(texts(c)).not.toContain('Pick a time later than now');
  });

  it('note errors come first: an empty title with a past reminder focuses the title', async () => {
    const focus = jest.requireActual<{ default: { focus: jest.Mock } }>('@react-native/jest-preset/jest/MockNativeMethods').default.focus;
    focus.mockClear();
    const c = await render(<NoteEditScreen id={null} />);
    await tap(remindSwitch(c));
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    await pick(c, 'field-remind-date', new Date());
    await pick(c, 'field-remind-time', midnight);
    await save(c);
    expect(texts(c)).toEqual(expect.arrayContaining(['Enter a title', 'Pick a time later than now']));
    expect((focus.mock.contexts.at(-1) as { props: { testID: string } }).props.testID).toBe('field-title');
  });

  it('notifications refused → the note is saved with its reminder; a toast says so, its Settings opens the phone\'s Settings', async () => {
    expoFake.state.answer = { granted: false, canAskAgain: false, status: 'denied' };
    const c = await render(<NoteEditScreen id={null} />);
    await act(async () => byId(c, 'field-title').props.onChangeText('Call'));
    await tap(remindSwitch(c));
    await save(c);
    const [row] = require('@/db/repos/notes').listNotes(db);
    expect(row.remindAt).not.toBeNull();
    expect(texts(c)).toContain("Reminder saved. Notifications are off, so it won't show.");
    await tap(byLabel(c, /Settings/));
    expect(openSettings).toHaveBeenCalled();
    expect(expoFake.ids()).toEqual([]);
  });
});

describe('Remind me — editing', () => {
  it('a reminder ahead shows on with its day and time; switching it off and saving clears it (and its notification)', async () => {
    expoFake.grant();
    const at = later(180);
    const id = addNote(localDateTime(at));
    const c = await render(<NoteEditScreen id={id} />);
    expect(remindSwitch(c).props.accessibilityState).toMatchObject({ checked: true });
    expect(byId(c, 'field-remind-date').props.accessibilityLabel).toContain(String(at.getFullYear()));
    await tap(remindSwitch(c));
    await save(c);
    expect(getNote(db, id)!.remindAt).toBeNull();
    expect(expoFake.state.requests).toBe(0);
  });

  it('a reminder that already rang shows off; opening and leaving asks nothing (not a change)', async () => {
    const id = addNote(`${localDate(new Date(Date.now() - 2 * 86_400_000))}T09:00`);
    const c = await render(<NoteEditScreen id={id} />);
    expect(remindSwitch(c).props.accessibilityState).toMatchObject({ checked: false });
    nav.leave();
    expect(nav.left).toBe(1);
  });

  it('only switching the reminder on is a change: leaving asks first', async () => {
    const id = addNote();
    const c = await render(<NoteEditScreen id={id} />);
    await tap(remindSwitch(c));
    nav.leave();
    expect(nav.left).toBe(0);
    await settle();
    expect(texts(c)).toContain('Discard changes?');
  });

  it('a changed day clears its error and the time\'s', async () => {
    const id = addNote();
    const c = await render(<NoteEditScreen id={id} />);
    await tap(remindSwitch(c));
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    await pick(c, 'field-remind-date', new Date());
    await pick(c, 'field-remind-time', midnight);
    await save(c);
    expect(texts(c)).toContain('Pick a time later than now');
    await pick(c, 'field-remind-date', later(48 * 60));
    expect(texts(c)).not.toContain('Pick a time later than now');
    await save(c);
    expect(getNote(db, id)!.remindAt).not.toBeNull();
  });
});

describe('"Get reminders on time?" (switch exactAlarms: true)', () => {
  async function newReminder(c: Container, title: string) {
    await act(async () => byId(c, 'field-title').props.onChangeText(title));
    await tap(remindSwitch(c));
    await tap(byId(c, 'save'));
    await settle(60);
  }

  it('notifications on, exact not allowed: the app\'s own dialog after the notification prompt; Allow → the settings page, then saved', async () => {
    mockConfig.exact = true;
    const c = await render(<NoteEditScreen id={null} />);
    await newReminder(c, 'Pills');
    expect(expoFake.state.requests).toBe(1);
    expect(texts(c)).toEqual(expect.arrayContaining(['Get reminders on time?', 'Allow', 'Not now']));
    expect(require('@/db/repos/notes').countNotes(db)).toBe(0); // waits for the answer
    await tap(byLabel(c, 'Allow'));
    await settle(80);
    expect(expoFake.state.exactRequests).toBe(1);
    expect(require('@/db/repos/notes').countNotes(db)).toBe(1);
    expect(nav.back).toHaveBeenCalled();
  });

  it('Not now → saved (not exact), and not asked again in this run', async () => {
    mockConfig.exact = true;
    const c = await render(<NoteEditScreen id={null} />);
    await newReminder(c, 'Pills');
    await tap(byLabel(c, 'Not now'));
    await settle(80);
    expect(expoFake.state.exactRequests).toBe(0);
    expect(require('@/db/repos/notes').countNotes(db)).toBe(1);
    await unmount();
    const d = await render(<NoteEditScreen id={null} />);
    await newReminder(d, 'Pills 2');
    expect(texts(d)).not.toContain('Get reminders on time?');
    expect(require('@/db/repos/notes').countNotes(db)).toBe(2);
  });

  it('nothing asked when already allowed, when notifications were refused, or without the option; a failing page still saves', async () => {
    mockConfig.exact = true;
    expoFake.state.exact = true;
    const a = await render(<NoteEditScreen id={null} />);
    await newReminder(a, 'A');
    expect(texts(a)).not.toContain('Get reminders on time?');
    await unmount();
    expoFake.reset();
    expoFake.state.answer = { granted: false, canAskAgain: false, status: 'denied' };
    const b = await render(<NoteEditScreen id={null} />);
    await newReminder(b, 'B');
    expect(texts(b)).not.toContain('Get reminders on time?');
    await unmount();
    expoFake.reset();
    mockConfig.exact = false;
    const c = await render(<NoteEditScreen id={null} />);
    await newReminder(c, 'C');
    expect(texts(c)).not.toContain('Get reminders on time?');
    await unmount();
    expoFake.reset();
    mockConfig.exact = true;
    expoFake.state.failNext.add('requestExactAlarmPermissionsAsync');
    const d = await render(<NoteEditScreen id={null} />);
    await newReminder(d, 'D');
    await tap(byLabel(d, 'Allow'));
    await settle(80);
    expect(require('@/db/repos/notes').countNotes(db)).toBe(4);
  });
});

describe('app.json switch off', () => {
  it('no Remind me; Save leaves a stored reminder as it was and asks nothing', async () => {
    mockConfig.notifications = false;
    const stored = localDateTime(later(300));
    const id = addNote(stored);
    const c = await render(<NoteEditScreen id={id} />);
    expect(allById(c, 'remind-switch')).toHaveLength(0);
    await act(async () => byId(c, 'field-title').props.onChangeText('Lunch 2'));
    await save(c);
    expect(getNote(db, id)).toMatchObject({ title: 'Lunch 2', remindAt: stored });
    expect(expoFake.state.requests).toBe(0);
  });
});
