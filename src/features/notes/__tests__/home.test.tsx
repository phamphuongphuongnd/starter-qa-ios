/** Home (STARTER demo list): real notes on an in-memory database. */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../../settings/testing/mocks').windowDimensions());
jest.mock('expo-router', () => require('../../settings/testing/mocks').expoRouter());
jest.mock('react-native-safe-area-context', () => require('../../settings/testing/mocks').safeArea());
jest.mock('react-native-screens', () => require('../../settings/testing/mocks').screens());
jest.mock('react-native-gesture-handler', () => require('../../settings/testing/mocks').gestures());
jest.mock('expo-haptics', () => require('../../settings/testing/mocks').haptics());
jest.mock('expo-sqlite', () => require('../../settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../../settings/testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('../../settings/testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('../../settings/testing/mocks').crypto());
jest.mock('expo-localization', () => require('../../settings/testing/mocks').localization());
jest.mock('expo-image', () => require('../../settings/testing/mocks').expoImage());
jest.mock('@shopify/flash-list', () => require('../../settings/testing/mocks').flashList());

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';

import { appDeps } from '@/db/app';
import { insertNote } from '@/db/repos/notes';
import { updateSettings } from '@/db/repos/settings';
import { showTipsAgain } from '@/db/services/appSettings';
import { routes } from '@/routes';
import { RELAYOUT_DELAYS_MS, requestRelayout } from '@/theme';

import { allByLabel, allById, byId, doubleTap, flat, render, silentButtons, tap, tapLink, texts, unmount, written } from '../../settings/testing/harness';
import { flashListMounts, nav, win } from '../../settings/testing/mocks';
import { HomeScreen } from '../HomeScreen';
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

const add = (n: { title: string; date: string; amountCents?: number | null; photoPath?: string | null; createdAt?: string }) => {
  const at = n.createdAt ?? `${n.date}T09:00:00.000Z`;
  return insertNote(appDeps.db, { title: n.title, body: '', amountCents: n.amountCents ?? null, date: n.date, photoPath: n.photoPath ?? null, createdAt: at, updatedAt: at });
};
const pictures = (c: Container) => c.queryAll((n) => n.type === 'ExpoImage').map((n) => (n.props.source as { uri: string }).uri);

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  updateSettings(appDeps.db, { onboarded: true });
  nav.reset();
});
afterEach(unmount);

describe('Home — empty', () => {
  it('B-19: the empty Home scrolls, so at the largest text "New note" can be scrolled out from under the tab bar', async () => {
    const c = await render(<HomeScreen />, { fontScale: 2 });
    const scroll = byId(c, 'home-empty');
    expect(scroll.queryAll((n) => n.props.testID === 'empty-new-note').length).toBeGreaterThan(0);
    expect(flat(scroll.props.contentContainerStyle)).toMatchObject({ flexGrow: 1 });
  });

  it('says there are no notes and offers New note twice (header and body)', async () => {
    const c = await render(<HomeScreen />);
    expect(texts(c)).toEqual(expect.arrayContaining(['Notes', 'No notes yet', 'Add your first note. It stays on this phone.']));
    expect(allById(c, 'notes')).toHaveLength(0);
    await tap(byId(c, 'empty-new-note'));
    expect(nav.push).toHaveBeenLastCalledWith(routes.newNote());
    await tapLink(byId(c, 'new-note'));
    expect(nav.push).toHaveBeenCalledTimes(2);
  });
});

describe('Home — the tip (BB-41: "Show tips again" had no tip to show)', () => {
  it('shows until "Got it", then never again; "Show tips again" brings it back — empty Home and with notes', async () => {
    updateSettings(appDeps.db, { seenTips: [] });
    const c = await render(<HomeScreen />);
    expect(texts(c)).toContain('Tap a note to change it, add a photo or delete it.');
    await tap(byId(c, 'tip-ok'));
    await written(['settings']);
    expect(texts(c)).not.toContain('Tap a note to change it, add a photo or delete it.');
    add({ title: 'Lunch', date: '2026-12-14' });
    await unmount();
    const again = await render(<HomeScreen />);
    expect(texts(again)).not.toContain('Tap a note to change it, add a photo or delete it.');
    await act(async () => showTipsAgain(appDeps));
    await written(['settings']);
    expect(texts(again)).toContain('Tap a note to change it, add a photo or delete it.');
    expect(texts(again)).toContain('Lunch');
  });
});

describe('Home — with notes', () => {
  it('BB-93: each relayout after a text-size change starts the list over (new row heights), the notes stay', async () => {
    add({ title: 'Lunch', date: '2026-12-14' });
    const c = await render(<HomeScreen />);
    const before = flashListMounts.count;
    win.fontScale = 2; // the JS value alone does not restart it: the native text size may not be there yet
    add({ title: 'Later', date: '2026-12-15' }); // anything that draws Home again
    await written(['notes']);
    expect(flashListMounts.count).toBe(before);
    await act(async () => {
      requestRelayout(); // what the app root does when the text size changes (theme/fontScaleRelayout.ts)
      await new Promise((r) => setTimeout(r, RELAYOUT_DELAYS_MS[RELAYOUT_DELAYS_MS.length - 1] + 50));
    });
    expect(flashListMounts.count).toBe(before + RELAYOUT_DELAYS_MS.length);
    expect(texts(c)).toEqual(expect.arrayContaining(['Lunch', 'Later']));
  });

  it('newest first; title, day, amount; a photo shows its thumbnail, no photo shows the note icon', async () => {
    add({ title: 'Lunch', date: '2026-12-14', amountCents: 1250, photoPath: 'photos/n-a.jpg' });
    add({ title: 'Plain', date: '2026-12-16' });
    add({ title: 'Free', date: '2026-12-15', amountCents: 0 });
    add({ title: 'Big', date: '2026-12-15', amountCents: 123456789, createdAt: '2026-12-15T10:00:00.000Z' });
    const c = await render(<HomeScreen />);
    expect(texts(c)).not.toContain('No notes yet');
    const shown = texts(c).join(' | ');
    expect(shown.indexOf('Plain')).toBeLessThan(shown.indexOf('Big'));
    expect(shown.indexOf('Big')).toBeLessThan(shown.indexOf('Free')); // same day: the later save first
    expect(shown.indexOf('Free')).toBeLessThan(shown.indexOf('Lunch'));
    expect(texts(c)).toEqual(expect.arrayContaining(['Dec 14, 2026 · $12.50', 'Dec 16, 2026', 'Dec 15, 2026 · $0.00', 'Dec 15, 2026 · $1,234,567.89']));
    // Only the note with a photo has a picture, from its thumbnail file.
    expect(pictures(c)).toEqual([appDeps.files.uri('photos/n-a.thumb.jpg')]);
  });

  it('B-10: one card (surface, rounded ends, hairlines between); the same 44 px box with or without a photo, so titles line up', async () => {
    add({ title: 'Pic', date: '2026-12-14', photoPath: 'photos/n-a.jpg' });
    add({ title: 'Plain', date: '2026-12-15' });
    add({ title: 'Third', date: '2026-12-16' });
    const c = await render(<HomeScreen />);
    const [thumb] = c.queryAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('note-thumb-') && typeof n.type === 'string');
    const icons = c.queryAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('note-icon-') && typeof n.type === 'string');
    expect(icons).toHaveLength(2);
    expect([flat(thumb!.props.style).width, flat(thumb!.props.style).height]).toEqual([44, 44]);
    for (const i of icons) expect([flat(i.props.style).width, flat(i.props.style).height]).toEqual([44, 44]);
    // The photo box must NOT centre its child: in a centred column the picture (flex: 1) gets no width (regression on
    // the phone after the first B-10 fix: every thumbnail an empty box). Jest does no layout, so the style is checked.
    expect(flat(thumb!.props.style).alignItems ?? 'stretch').toBe('stretch');
    const cells = c.queryAll((n) => typeof n.type === 'string' && (flat(n.props.style) as { borderTopLeftRadius?: number }).borderTopLeftRadius !== undefined && (flat(n.props.style) as { backgroundColor?: string }).backgroundColor !== undefined);
    const radii = cells.map((n) => {
      const st = flat(n.props.style) as { borderTopLeftRadius: number; borderBottomLeftRadius: number };
      return [st.borderTopLeftRadius > 0, st.borderBottomLeftRadius > 0];
    });
    expect(radii).toEqual([[true, false], [false, false], [false, true]]);
  });

  it('B-11: a thumbnail that cannot be read shows the note icon, not an empty box', async () => {
    const id = add({ title: 'Lost', date: '2026-12-14', photoPath: 'photos/n-gone.jpg' });
    const c = await render(<HomeScreen />);
    const [img] = c.queryAll((n) => n.type === 'ExpoImage');
    await act(async () => void img!.props.onError());
    expect(pictures(c)).toEqual([]);
    expect(allById(c, `note-icon-${id}`).length).toBeGreaterThan(0);
  });

  it('a tap opens that note; a second tap right after opens nothing more', async () => {
    const a = add({ title: 'A', date: '2026-12-14' });
    const b = add({ title: 'B', date: '2026-12-13' });
    const c = await render(<HomeScreen />);
    await tap(byId(c, `note-${b}`));
    expect(nav.push).toHaveBeenLastCalledWith(routes.note(b));
    await doubleTap(byId(c, `note-${a}`));
    expect(nav.push).toHaveBeenCalledTimes(1); // the double-tap guard (600 ms) also covers the first tap
    await tapLink(byId(c, `note-${a}`));
    expect(nav.push).toHaveBeenLastCalledWith(routes.note(a));
  });

  it('follows the database: a note saved elsewhere appears; deleting the last one shows the empty state', async () => {
    const c = await render(<HomeScreen />);
    const id = add({ title: 'Later', date: '2026-12-14' });
    await written(['notes']);
    expect(texts(c)).toContain('Later');
    const { deleteNoteRow } = require('@/db/repos/notes') as typeof import('@/db/repos/notes');
    deleteNoteRow(appDeps.db, id);
    await written(['notes']);
    expect(texts(c)).toContain('No notes yet');
  });

  it('every row is a named button', async () => {
    const id = add({ title: 'Named', date: '2026-12-14', amountCents: 500 });
    const c = await render(<HomeScreen />);
    expect(byId(c, `note-${id}`).props.accessibilityLabel).toMatch(/Named/);
  });
});

describe('Home — looks', () => {
  it.each(LOOKS_ALL)('$scheme $width dp × $fontScale: empty and full render, buttons named, no raw keys, targets ≥ 48 dp', async (look) => {
    let c = await render(<HomeScreen />, look);
    expect(texts(c).length).toBeGreaterThanOrEqual(3);
    expect(silentButtons(c)).toHaveLength(0);
    expect(rawKeys(c)).toEqual([]);
    expect(smallTargets(c)).toEqual([]);
    add({ title: 'A rather long note title that has to wrap on a small phone with large text', date: '2026-12-14', amountCents: 99999, photoPath: 'photos/n-b.jpg' });
    add({ title: 'Short', date: '2026-12-13' });
    c = await render(<HomeScreen />, look);
    expect(silentButtons(c)).toHaveLength(0);
    expect(allByLabel(c, /undefined|^\w+:\w/)).toHaveLength(0);
    expect(rawKeys(c)).toEqual([]);
    expect(smallTargets(c)).toEqual([]);
  });
});
