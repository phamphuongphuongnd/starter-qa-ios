/**
 * New / edit note (STARTER demo; the form pattern every app copies — pattern-registry "Form có ô bắt buộc"): real services
 * on an in-memory database, fake files, the system photo picker faked.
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
const mockBuzz = jest.fn(async () => {});
jest.mock('expo-haptics', () => ({ ...require('../../settings/testing/mocks').haptics(), notificationAsync: (...a: unknown[]) => mockBuzz(...(a as [])) }));
/** The system photo picker: a uri, cancelled (null) or failing (an Error). */
const mockPicker = { answer: null as string | null | Error, opened: 0, mimeType: 'image/jpeg', hold: null as null | Promise<void>, options: [] as unknown[] };
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async (o: unknown) => {
    mockPicker.opened++;
    mockPicker.options.push(o);
    if (mockPicker.hold) await mockPicker.hold; // a big photo being prepared
    const a = mockPicker.answer;
    if (a instanceof Error) throw a;
    return a ? { canceled: false, assets: [{ uri: a, width: 1200, height: 900, mimeType: mockPicker.mimeType }] } : { canceled: true, assets: null };
  },
}));
/** The services, real, with a switch to make them fail or answer with the service's own field errors. */
const mockService = { failDelete: false, refuse: null as null | { field: string; code: string }[], saves: 0 };
jest.mock('@/db/services/notes', () => {
  const real = jest.requireActual<typeof import('@/db/services/notes')>('@/db/services/notes');
  return {
    ...real,
    saveNote: (...a: Parameters<typeof real.saveNote>) => {
      mockService.saves++;
      if (mockService.refuse) return Promise.resolve({ ok: false, errors: mockService.refuse });
      return real.saveNote(...a);
    },
    deleteNote: (...a: Parameters<typeof real.deleteNote>) => {
      if (mockService.failDelete) throw new Error('disk');
      return real.deleteNote(...a);
    },
  };
});

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { AccessibilityInfo } from 'react-native';

import { appDeps } from '@/db/app';
import { getNote, insertNote, listNotes } from '@/db/repos/notes';
import { updateSettings } from '@/db/repos/settings';
import type { FakeFiles } from '@/db/services/testing/fakes';
import { addDays, localDate } from '@/domain/dates';
import { dayLabel } from '@/i18n/dates';
import { dateToDay } from '@/ui/pickerValues';

import { allByLabel, allById, byId, byLabel, doubleTap, flat, render, settle, silentButtons, tap, texts, type as typeInto, unmount, written } from '../../settings/testing/harness';
import { nav } from '../../settings/testing/mocks';
import { NoteEditScreen } from '../NoteEditScreen';
/* eslint-enable import/first */

type Container = Parameters<typeof texts>[0];
/** Light / dark × 320 / 411 / 1024 dp × text 1.0 / 1.3 / 2.0. */
const LOOKS_ALL = (['light', 'dark'] as const).flatMap((scheme) => [320, 411, 1024].flatMap((width) => [1, 1.3, 2].map((fontScale) => ({ scheme, width, fontScale }))));
/** Texts that are an i18n key, not words. */
const rawKeys = (c: Container) => texts(c).filter((s) => /\b(notes|common|settings):[\w.]+/.test(s) || /^[a-z]\w*(\.\w+)+$/.test(s));
/** Pressables with their own minimum under 48 dp (hitSlop does not count for TalkBack). */
const smallTargets = (c: Container) =>
  c
    .queryAll((n) => typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false && n.type !== 'TextInput')
    .filter((n) => {
      const st = flat(n.props.style);
      const h = Math.max(Number(st.minHeight) || 0, Number(st.height) || 0);
      return h > 0 && h < 48;
    })
    .map((n) => n.props.accessibilityLabel);

const files = appDeps.files as FakeFiles;
const today = () => localDate(new Date());
/** Which field the last focus() went to (the TextInput mock shares one jest.fn; `this` is the input). */
const focusMock = jest.requireActual<{ default: { focus: jest.Mock } }>('@react-native/jest-preset/jest/MockNativeMethods').default.focus;
const lastFocused = () => (focusMock.mock.contexts.at(-1) as { props?: { testID?: string } } | undefined)?.props?.testID;
const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
/** Where the last TalkBack focus went (a picker field has no keyboard focus: `form.check` moves TalkBack to it). */
const a11yEvent = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');
const a11yFocused = () => (a11yEvent.mock.calls.at(-1)?.[0] as { props?: { testID?: string } } | undefined)?.props?.testID;
const pictures = (c: Container) => c.queryAll((n) => n.type === 'ExpoImage').map((n) => (n.props.source as { uri: string }).uri);
const saveButton = (c: Container) => byLabel(c, 'Save');

const addNote = (n: Partial<{ title: string; body: string; amountCents: number | null; date: string; photoPath: string | null }> = {}) => {
  const at = '2026-12-14T09:00:00.000Z';
  const photoPath = n.photoPath === undefined ? null : n.photoPath;
  if (photoPath) {
    files.files.set(photoPath, new Uint8Array([1]));
    files.files.set(photoPath.replace(/\.[a-z]+$/, '.thumb.jpg'), new Uint8Array([2]));
  }
  return insertNote(appDeps.db, { title: 'Lunch', body: 'With Mai', amountCents: 1250, date: '2026-12-14', createdAt: at, updatedAt: at, ...n, photoPath });
};

async function fill(c: Container, v: Partial<Record<'title' | 'amount' | 'date' | 'body', string>>) {
  for (const [k, text] of Object.entries(v)) await (k === 'date' ? pickDate(c, text) : typeInto(byId(c, `field-${k}`), text));
}
/** The date field's picker (the iOS sheet in Jest): open, turn to `day`, Done. The real calendar offers nothing after `max`; this one does. */
async function pickDate(c: Container, day: string) {
  await tap(byId(c, 'field-date'));
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  await act(async () => byId(c, 'picker-native').props.onChange({ type: 'set' }, new Date(y, m - 1, d, 12)));
  await tap(byId(c, 'picker-done'));
  await settle(250);
}
/** What the date field says ("Date, Dec 14, 2026" → "Dec 14, 2026"). */
const dateShown = (c: Container) => String(byId(c, 'field-date').props.accessibilityLabel).replace(/^Date, /, '');
/** Save, then let the save (file copies with their small delay) finish. */
async function save(c: Container) {
  await tap(byId(c, 'save'));
  await settle(30);
}

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  updateSettings(appDeps.db, { onboarded: true });
  files.files.clear();
  files.outside.clear();
  files.failImports = 0;
  nav.reset();
  Object.assign(mockPicker, { answer: null, opened: 0, mimeType: 'image/jpeg', hold: null, options: [] });
  Object.assign(mockService, { failDelete: false, refuse: null, saves: 0 });
  mockBuzz.mockClear();
  announce.mockClear();
  focusMock.mockClear();
  a11yEvent.mockClear();
});
afterEach(unmount);

describe('new note — required fields (Save is never disabled)', () => {
  it('empty Save: the error floats under Title, Title gets the focus, the phone buzzes and reads it; nothing is written', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    expect(nav.options.title).toBe('New note');
    expect(saveButton(c).props.accessibilityState.disabled).toBe(false);
    expect(texts(c)).not.toContain('Enter a title');
    await save(c);
    expect(texts(c)).toContain('Enter a title');
    expect(lastFocused()).toBe('field-title');
    expect(mockBuzz).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Enter a title');
    expect(saveButton(c).props.accessibilityState.disabled).toBe(false);
    expect(listNotes(appDeps.db)).toEqual([]);
    expect(nav.back).not.toHaveBeenCalled();
  });

  it('typing in a field with an error clears that error only', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { amount: '.' });
    await save(c);
    expect(texts(c)).toEqual(expect.arrayContaining(['Enter a title', 'Enter an amount like 12.50']));
    await fill(c, { title: 'L' });
    expect(texts(c)).not.toContain('Enter a title');
    expect(texts(c)).toEqual(expect.arrayContaining(['Enter an amount like 12.50']));
  });

  it('several errors: every one under its field; the focus goes to the first in form order', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'Ok', amount: '100000000', date: addDays(today(), 1) });
    await save(c);
    expect(texts(c)).toEqual(expect.arrayContaining(['That amount is too large', "The date can't be after today"]));
    expect(lastFocused()).toBe('field-amount');
    expect(announce).toHaveBeenLastCalledWith('That amount is too large');
  });

  it('the amount field keeps only what a price can be (letters, "$" and a third decimal dropped; commas kept and read on Save — BB-17)', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { amount: '$1,650.509' });
    expect(byId(c, 'field-amount').props.value).toBe('1,650.50');
    await fill(c, { amount: 'abc' });
    expect(byId(c, 'field-amount').props.value).toBe('');
  });

  it('BB-17: "1,234" saves $1,234.00 and "12,50" saves $12.50; "1,2345" is refused under the field', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'A', amount: '1,234' });
    await save(c);
    const bad = await render(<NoteEditScreen id={null} />);
    await fill(bad, { title: 'B', amount: '1,2345' });
    await save(bad);
    expect(texts(bad)).toContain('Enter an amount like 12.50');
    const d = await render(<NoteEditScreen id={null} />);
    await fill(d, { title: 'C', amount: '12,50' });
    await save(d);
    expect(listNotes(appDeps.db).map((n) => n.amountCents).sort((x, y) => x! - y!)).toEqual([1250, 123400]);
  });

  it('the date is chosen in the system picker: starts on today, offers nothing after today; a later day is still refused', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    expect(dateShown(c)).toBe(dayLabel(today()));
    await tap(byId(c, 'field-date'));
    const picker = byId(c, 'picker-native');
    expect(dateToDay(picker.props.value)).toBe(today());
    expect(dateToDay(picker.props.maximumDate)).toBe(today());
    expect(picker.props.minimumDate).toBeUndefined();
    await tap(byId(c, 'picker-cancel'));
    await settle(250);
    await fill(c, { title: 'Ahead', date: addDays(today(), 1) });
    await save(c);
    expect(texts(c)).toContain("The date can't be after today");
    expect(a11yFocused()).toBe('field-date');
    await fill(c, { date: addDays(today(), -3) });
    expect(texts(c)).not.toContain("The date can't be after today");
    await save(c);
    expect(listNotes(appDeps.db).map((n) => n.date)).toEqual([addDays(today(), -3)]);
  });

  it('Cancel in the picker keeps the day; a stored day that is not a real one says so on Save and the picker opens on today', async () => {
    const id = addNote({ date: '2026-02-30' });
    const c = await render(<NoteEditScreen id={id} />);
    expect(dateShown(c)).toBe('2026-02-30');
    await save(c);
    expect(texts(c)).toContain('Choose a date');
    await tap(byId(c, 'field-date'));
    expect(dateToDay(byId(c, 'picker-native').props.value)).toBe(today());
    await tap(byId(c, 'picker-cancel'));
    await settle(250);
    expect(allById(c, 'picker-native')).toHaveLength(0);
    expect(dateShown(c)).toBe('2026-02-30');
    await fill(c, { date: '2026-12-01' });
    expect(texts(c)).not.toContain('Choose a date');
    await save(c);
    expect(getNote(appDeps.db, id)!.date).toBe('2026-12-01');
  });

  it('too long: the counter shows the REAL limit from near it (BB-05: said "81 / 100"); 81 / 2001 characters are refused', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'x'.repeat(69) });
    expect(texts(c).some((s) => s.endsWith('/ 80'))).toBe(false);
    await fill(c, { title: 'x'.repeat(81), body: 'y'.repeat(2001) });
    expect(texts(c)).toEqual(expect.arrayContaining(['81 / 80', '2001 / 2000']));
    expect(allByLabel(c, '81 of 80 characters')).toHaveLength(1);
    await save(c);
    expect(texts(c)).toEqual(expect.arrayContaining(['Use 80 characters or fewer', 'Use 2000 characters or fewer']));
    expect(lastFocused()).toBe('field-title');
    await fill(c, { title: 'x'.repeat(80), body: 'y'.repeat(2000) });
    await save(c);
    expect(listNotes(appDeps.db)).toHaveLength(1);
  });

  it('BB-08: an emoji is ONE character — 79 letters + 1 emoji is 80: counted "80 / 80" and saved', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    const title = 'x'.repeat(79) + '\u{1F600}';
    await fill(c, { title });
    expect(texts(c)).toContain('80 / 80');
    await save(c);
    expect(listNotes(appDeps.db).map((n) => n.title)).toEqual([title]);
  });

  it("the service's own refusal (clock moved since the screen opened) shows under its field too", async () => {
    mockService.refuse = [{ field: 'date', code: 'future' }];
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'Late' });
    await save(c);
    expect(texts(c)).toContain("The date can't be after today");
    expect(saveButton(c).props.accessibilityState.disabled).toBe(false);
    expect(nav.back).not.toHaveBeenCalled();
  });
});

describe('new note — saving', () => {
  it('stores the trimmed values and the amount in cents, then goes back', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: '  Lunch  ', amount: '12.5', body: '  with Mai \n' });
    await save(c);
    const [n] = listNotes(appDeps.db);
    expect(n).toMatchObject({ title: 'Lunch', body: 'with Mai', amountCents: 1250, date: today(), photoPath: null });
    expect(nav.back).toHaveBeenCalledTimes(1);
  });

  // BUG (23/12): two taps before the screen re-renders save twice — two notes. `save` has no once-guard (a ref), unlike
  // Onboarding (`left`) and DeleteAllScreen (`once`); `busy` only disables the button after the next render.
  it('Save pressed twice quickly makes one note (B-NE-1)', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'Once' });
    await doubleTap(byId(c, 'save'));
    await settle(30);
    expect(listNotes(appDeps.db)).toHaveLength(1);
  });

  it('a failing save says so, keeps the form and the picked photo; Save again works (A003 B-08)', async () => {
    mockPicker.answer = files.temp('pick-1.jpg');
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'With photo' });
    await tap(byId(c, 'pick-photo'));
    files.failImports = 1;
    await save(c);
    expect(texts(c)).toContain("Couldn't save the note. Try again.");
    expect(listNotes(appDeps.db)).toEqual([]);
    expect(byId(c, 'field-title').props.value).toBe('With photo');
    expect(saveButton(c).props.accessibilityState.disabled).toBe(false);
    await save(c);
    const [n] = listNotes(appDeps.db);
    expect(n!.photoPath).toMatch(/^photos\//);
    expect(files.files.has(n!.photoPath!)).toBe(true);
  });
});

describe('photo', () => {
  it('add: the system picker (no permission asked), the picture shows; Save copies it in with a thumbnail and drops the picked file', async () => {
    const picked = files.temp('pick-2.jpg');
    mockPicker.answer = picked;
    const c = await render(<NoteEditScreen id={null} />);
    expect(allById(c, 'remove-photo')).toHaveLength(0);
    expect(byId(c, 'pick-photo').props.accessibilityLabel).toBe('Add photo');
    await tap(byId(c, 'pick-photo'));
    expect(mockPicker.opened).toBe(1);
    expect(pictures(c)).toEqual([picked]);
    expect(byId(c, 'pick-photo').props.accessibilityLabel).toBe('Change photo');
    await fill(c, { title: 'Pic' });
    await save(c);
    const [n] = listNotes(appDeps.db);
    expect(files.files.has(n!.photoPath!)).toBe(true);
    expect((appDeps.images as unknown as { made: string[] }).made).toContain(n!.photoPath!.replace(/\.[a-z]+$/, '.thumb.jpg'));
    expect(files.outside.has(picked)).toBe(false);
  });

  it('B-02: while a big photo is being prepared, the photo button and Save show it and Save waits — the photo is never lost; no re-compress', async () => {
    let release = () => {};
    mockPicker.hold = new Promise<void>((r) => (release = r));
    mockPicker.answer = files.temp('big-48mp.jpg');
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'Big' });
    await tap(byId(c, 'pick-photo'));
    expect(byId(c, 'pick-photo').props.accessibilityState.busy).toBe(true);
    expect(byId(c, 'save').props.accessibilityState.busy).toBe(true);
    await tap(byId(c, 'save'));
    await tap(byId(c, 'pick-photo'));
    expect([mockService.saves, mockPicker.opened]).toEqual([0, 1]); // nothing saved without the photo, no second picker
    release();
    await settle();
    await save(c);
    const [n] = listNotes(appDeps.db);
    expect(n!.photoPath).toMatch(/\.jpg$/);
    expect(mockPicker.options[0]).toMatchObject({ quality: 1 });
  });

  it('B-03: a PNG stays PNG and so does its thumbnail (transparency kept)', async () => {
    mockPicker.answer = files.temp('logo.png');
    mockPicker.mimeType = 'image/png';
    const c = await render(<NoteEditScreen id={null} />);
    await tap(byId(c, 'pick-photo'));
    await fill(c, { title: 'Logo' });
    await save(c);
    const [n] = listNotes(appDeps.db);
    expect(n!.photoPath).toMatch(/\.png$/);
    expect((appDeps.images as unknown as { made: string[] }).made).toContain(n!.photoPath!.replace(/\.png$/, '.thumb.png'));
  });

  it('cancelled or failing picker: nothing changes, no crash', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await tap(byId(c, 'pick-photo'));
    mockPicker.answer = new Error('picker gone');
    await tap(byId(c, 'pick-photo'));
    expect(mockPicker.opened).toBe(2);
    expect(pictures(c)).toEqual([]);
    expect(byId(c, 'pick-photo').props.accessibilityLabel).toBe('Add photo');
  });

  it('a picked photo can be removed again before saving', async () => {
    mockPicker.answer = files.temp('pick-3.jpg');
    const c = await render(<NoteEditScreen id={null} />);
    await tap(byId(c, 'pick-photo'));
    await tap(byId(c, 'remove-photo'));
    expect(pictures(c)).toEqual([]);
    await fill(c, { title: 'No pic' });
    await save(c);
    expect(listNotes(appDeps.db)[0]!.photoPath).toBeNull();
  });
});

describe('edit a note', () => {
  it('opens filled in; a change is saved to the same note', async () => {
    const id = addNote({ title: 'Lunch', amountCents: 1250, date: '2026-12-14', body: 'With Mai' });
    const c = await render(<NoteEditScreen id={id} />);
    expect(nav.options.title).toBe('Edit note');
    expect(['title', 'amount', 'body'].map((f) => byId(c, `field-${f}`).props.value)).toEqual(['Lunch', '12.50', 'With Mai']);
    expect(dateShown(c)).toBe('Dec 14, 2026');
    await fill(c, { title: 'Dinner', amount: '' });
    await save(c);
    expect(listNotes(appDeps.db)).toHaveLength(1);
    expect(getNote(appDeps.db, id)).toMatchObject({ title: 'Dinner', amountCents: null });
  });

  it('shows the stored photo; replacing it removes the old photo and thumbnail', async () => {
    const id = addNote({ photoPath: 'photos/n-old.jpg' });
    mockPicker.answer = files.temp('pick-4.jpg');
    const c = await render(<NoteEditScreen id={id} />);
    expect(pictures(c)).toEqual([files.uri('photos/n-old.jpg')]);
    await tap(byId(c, 'pick-photo'));
    await save(c);
    const n = getNote(appDeps.db, id)!;
    expect(n.photoPath).not.toBe('photos/n-old.jpg');
    expect(files.files.has(n.photoPath!)).toBe(true);
    expect(files.files.has('photos/n-old.jpg')).toBe(false);
    expect(files.files.has('photos/n-old.thumb.jpg')).toBe(false);
  });

  it('Remove photo: the row has none and its files go', async () => {
    const id = addNote({ photoPath: 'photos/n-rm.jpg' });
    const c = await render(<NoteEditScreen id={id} />);
    await tap(byId(c, 'remove-photo'));
    expect(pictures(c)).toEqual([]);
    await save(c);
    expect(getNote(appDeps.db, id)!.photoPath).toBeNull();
    expect([...files.files.keys()]).toEqual([]);
  });

  // BUG (23/12, ST-24): the screen checks the date against today BEFORE the service (which keeps an unchanged stored day,
  // notes.test.ts): editing anything on a note dated "tomorrow" after the clock was set back is refused with "The date
  // can't be after today" — the note can only be saved by changing its date.
  it('a stored day that became "tomorrow" (clock set back) can be kept (B-NE-2)', async () => {
    const tomorrow = addDays(today(), 1);
    const id = addNote({ date: tomorrow });
    const c = await render(<NoteEditScreen id={id} />);
    await fill(c, { title: 'Kept' });
    await save(c);
    expect(texts(c)).not.toContain("The date can't be after today");
    expect(getNote(appDeps.db, id)).toMatchObject({ title: 'Kept', date: tomorrow });
  });

  it('a note dated "tomorrow" cannot be MOVED to another future day; a new note cannot take a future day either', async () => {
    const tomorrow = addDays(today(), 1);
    const id = addNote({ date: tomorrow });
    const c = await render(<NoteEditScreen id={id} />);
    await fill(c, { date: addDays(today(), 2) });
    await save(c);
    expect(texts(c)).toContain("The date can't be after today");
    expect(getNote(appDeps.db, id)!.date).toBe(tomorrow);
  });

  it('an id that is not there (deleted meanwhile, an old link): "This note is gone" + Back — no form, nothing can be added', async () => {
    const c = await render(<NoteEditScreen id={999} />);
    expect(texts(c)).toEqual(expect.arrayContaining(['This note is gone', 'It was deleted, or a backup was restored.']));
    expect(allById(c, 'field-title')).toHaveLength(0);
    expect(allById(c, 'save')).toHaveLength(0);
    await tap(byId(c, 'gone-back'));
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(listNotes(appDeps.db)).toEqual([]);
  });
});

describe('leaving with changes', () => {
  it('no change: Back leaves at once', async () => {
    const c = await render(<NoteEditScreen id={addNote()} />);
    nav.leave();
    await settle();
    expect(nav.left).toBe(1);
    expect(texts(c)).not.toContain('Discard changes?');
  });

  it('a change (text or photo): Back asks; Keep editing stays with the text; Discard leaves', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'Draft' });
    nav.leave();
    await settle();
    expect(texts(c)).toContain('Discard changes?');
    expect(nav.left).toBe(0);
    await tap(byLabel(c, 'Keep editing'));
    expect(texts(c)).not.toContain('Discard changes?');
    expect(byId(c, 'field-title').props.value).toBe('Draft');
    nav.leave();
    await settle();
    await tap(byLabel(c, 'Discard'));
    expect(nav.left).toBe(1);
  });

  it('a photo alone counts as a change', async () => {
    mockPicker.answer = files.temp('pick-5.jpg');
    const c = await render(<NoteEditScreen id={addNote()} />);
    await tap(byId(c, 'pick-photo'));
    nav.leave();
    await settle();
    expect(texts(c)).toContain('Discard changes?');
  });

  it('after Save the way back is not asked about', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    await fill(c, { title: 'Saved' });
    await save(c);
    expect(nav.blocked).toBe(false);
  });
});

describe('delete', () => {
  it('asks first; Cancel keeps it; Delete removes the row and its photo, then goes back', async () => {
    const id = addNote({ photoPath: 'photos/n-del.jpg' });
    const c = await render(<NoteEditScreen id={id} />);
    await tap(byId(c, 'delete'));
    expect(texts(c)).toEqual(expect.arrayContaining(['Delete this note?', "The note and its photo will be deleted. This can't be undone."]));
    await tap(byLabel(c, 'Cancel'));
    expect(texts(c)).not.toContain('Delete this note?');
    expect(getNote(appDeps.db, id)).not.toBeNull();
    await tap(byId(c, 'delete'));
    await tap(byLabel(c, 'Delete'));
    expect(getNote(appDeps.db, id)).toBeNull();
    expect([...files.files.keys()]).toEqual([]);
    expect(nav.back).toHaveBeenCalledTimes(1);
  });

  // BUG? (23/12, needs the phone: ST-23b) `remove` sets busy and calls router.back() in the same tap, before a re-render
  // turns the leave guard off: with unsaved edits, "Discard changes?" opens over a note that is already deleted ("Keep
  // editing" then leaves a form whose Save inserts a NEW note). Save is not affected on a phone: its await lets React
  // re-render first (this harness cannot show that, so Save is not tested this way).
  it('edited, then Delete: leaving is not asked about (B-NE-3)', async () => {
    const id = addNote();
    nav.back.mockImplementation(() => nav.leave());
    const c = await render(<NoteEditScreen id={id} />);
    await fill(c, { title: 'Changed' });
    await tap(byId(c, 'delete'));
    await tap(byLabel(c, 'Delete'));
    await settle();
    expect(getNote(appDeps.db, id)).toBeNull();
    expect(texts(c)).not.toContain('Discard changes?');
    expect(nav.left).toBe(1);
  });

  it('a new note has no Delete', async () => {
    const c = await render(<NoteEditScreen id={null} />);
    expect(allById(c, 'delete')).toHaveLength(0);
  });

  it('a failing delete says so and stays', async () => {
    const id = addNote();
    mockService.failDelete = true;
    const c = await render(<NoteEditScreen id={id} />);
    await tap(byId(c, 'delete'));
    await tap(byLabel(c, 'Delete'));
    expect(texts(c)).toContain("Couldn't delete the note. Try again.");
    expect(nav.back).not.toHaveBeenCalled();
    expect(saveButton(c).props.accessibilityState.disabled).toBe(false);
  });
});

describe('looks', () => {
  it.each(LOOKS_ALL)('$scheme $width dp × $fontScale: new + edit with photo and errors render, buttons named, no raw keys, targets ≥ 48 dp', async (look) => {
    let c = await render(<NoteEditScreen id={null} />, look);
    await save(c); // with the errors showing
    expect(texts(c)).toContain('Enter a title');
    expect(silentButtons(c)).toHaveLength(0);
    expect(rawKeys(c)).toEqual([]);
    expect(smallTargets(c)).toEqual([]);
    c = await render(<NoteEditScreen id={addNote({ photoPath: 'photos/n-look.jpg' })} />, look);
    expect(pictures(c)).toHaveLength(1);
    expect(silentButtons(c)).toHaveLength(0);
    expect(allByLabel(c, /undefined|^\w+:\w/)).toHaveLength(0);
    expect(rawKeys(c)).toEqual([]);
    expect(smallTargets(c)).toEqual([]);
    await written();
  });
});

describe('branches (white-box, TESTCASES §10f)', () => {
  it('NoteEditScreen.tsx:114 `once.current` true: Delete confirmed while a Save is still copying the photo — the save wins, nothing is deleted, one Back', async () => {
    const id = addNote();
    mockPicker.answer = files.temp('pick-del.jpg');
    const c = await render(<NoteEditScreen id={id} />);
    await tap(byId(c, 'pick-photo'));
    await tap(byId(c, 'save'));
    await tap(byId(c, 'delete'));
    await tap(byLabel(c, 'Delete'));
    expect(texts(c)).not.toContain('Delete this note?');
    await settle();
    const n = getNote(appDeps.db, id);
    expect(n).not.toBeNull();
    expect(n!.photoPath).toMatch(/\.jpg$/);
    expect(nav.back).toHaveBeenCalledTimes(1);
  });

  // STARTER B-18 (23/12, white-box): the guard read the `picking` STATE of the render the tap came from, so two taps before a
  // re-render both asked the system picker; the second one's cancel re-enabled Save during a big photo's preparation (B-02).
  // Now a ref (`pickingNow`), like Save's `once` (B-NE-1).
  it('NoteEditScreen.tsx:78 (B-18): two taps on "Add photo" before a re-render open the system picker once', async () => {
    let release = () => {};
    mockPicker.hold = new Promise<void>((r) => (release = r));
    mockPicker.answer = files.temp('pick-twice.jpg');
    const c = await render(<NoteEditScreen id={null} />);
    await doubleTap(byId(c, 'pick-photo'));
    release();
    await settle();
    expect(mockPicker.opened).toBe(1);
  });
});
