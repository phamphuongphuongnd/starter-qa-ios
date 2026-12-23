/** Settings, About, Delete all data: real services on an in-memory database. */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../testing/mocks').windowDimensions());
jest.mock('expo-router', () => require('../testing/mocks').expoRouter());
jest.mock('react-native-safe-area-context', () => require('../testing/mocks').safeArea());
jest.mock('react-native-screens', () => require('../testing/mocks').screens());
jest.mock('react-native-gesture-handler', () => require('../testing/mocks').gestures());
jest.mock('expo-haptics', () => require('../testing/mocks').haptics());
jest.mock('expo-sqlite', () => require('../testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('../testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('../testing/mocks').crypto());
jest.mock('expo-localization', () => require('../testing/mocks').localization());
const mockEmptyCache = jest.fn();
jest.mock('../cacheNative', () => ({ emptyCache: () => mockEmptyCache(), dropPickedFile: jest.fn() }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '7' }));

/* eslint-disable import/first -- after the mocks */
import { DEVICE_KEYS, setDeviceValue } from '@/backup/deviceStore';
import { appDeps } from '@/db/app';
import { dumpAll } from '@/db/repos/data';
import { insertNote } from '@/db/repos/notes';
import { getSettings, updateSettings } from '@/db/repos/settings';
import type { FakeFiles } from '@/db/services/testing/fakes';

import { AboutScreen } from '../AboutScreen';
import { DeleteAllScreen } from '../DeleteAllScreen';
import { SettingsScreen } from '../SettingsScreen';
import { StyleSheet } from 'react-native';

import { allById, allByLabel, byId, doubleTap, LOOKS, render, settle, silentButtons, tap, tapLink, texts, type as typeInto, unmount, written } from '../testing/harness';
import { nav } from '../testing/mocks';
/* eslint-enable import/first */

const files = appDeps.files as FakeFiles;
const settings = () => getSettings(appDeps.db);

const addNote = (file = 'photos/n1.jpg') => {
  const at = '2026-12-14T09:00:00.000Z';
  files.files.set(file, new Uint8Array(2_000_000));
  return insertNote(appDeps.db, { title: 'One', body: '', amountCents: null, date: '2026-12-14', photoPath: file, createdAt: at, updatedAt: at });
};

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  updateSettings(appDeps.db, { onboarded: true });
  files.files.clear();
  nav.reset();
  mockEmptyCache.mockClear();
});
afterEach(unmount);

describe('Settings', () => {
  it('shows the defaults', async () => {
    const c = await render(<SettingsScreen />);
    for (const s of ['Same as phone', 'Last backup: Never', 'Starter 1.0.0 (7)']) expect(texts(c)).toContain(s);
  });

  it('Appearance: the sheet writes the mode and the row follows; the chosen one is selected', async () => {
    const c = await render(<SettingsScreen />);
    for (const mode of ['dark', 'light', 'system'] as const) {
      await tap(byId(c, 'row-theme'));
      await tap(byId(c, `theme-${mode}`));
      await written(['settings']);
      expect(settings().themeMode).toBe(mode);
    }
    await tap(byId(c, 'row-theme'));
    expect(byId(c, 'theme-system').props.accessibilityState.checked ?? byId(c, 'theme-system').props.accessibilityState.selected).toBe(true);
  });

  it('"Show tips again" clears the tips seen and says so', async () => {
    updateSettings(appDeps.db, { seenTips: ['home.intro'] });
    const c = await render(<SettingsScreen />);
    await tap(byId(c, 'show-tips'));
    expect(settings().seenTips).toEqual([]);
    expect(texts(c)).toContain('Tips will show again');
  });

  it('shows the space used, read after opening', async () => {
    addNote();
    const c = await render(<SettingsScreen />);
    expect(texts(c)).toContain('Using …');
    await settle(350);
    expect(texts(c)).toContain('Using 2 MB');
  });

  it('opens its sub-screens', async () => {
    const c = await render(<SettingsScreen />);
    for (const id of ['row-backup', 'row-delete-all', 'row-about']) await tapLink(byId(c, id));
    expect(nav.push.mock.calls.map((x) => x[0])).toEqual(['/settings/backup', '/settings/delete-all', '/settings/about']);
  });

  it('a backup date from the future (clock set back) is not shown as a future day', async () => {
    updateSettings(appDeps.db, { lastBackupAt: '2099-01-01T10:00:00.000Z' });
    const c = await render(<SettingsScreen />);
    expect(texts(c).find((s) => s.startsWith('Last backup'))).not.toMatch(/2099|Never/);
  });
});

describe('Settings — the weekly backup lost its folder (BB-73)', () => {
  it('a red row says so and opens Backup; it goes once the failure is cleared', async () => {
    const c = await render(<SettingsScreen />);
    expect(allById(c, 'row-weekly-failed')).toHaveLength(0);
    setDeviceValue(appDeps.db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-20T00:00:00.000Z');
    await written(['settings']);
    expect(texts(c)).toContain("Couldn't reach the backup folder. Choose it again.");
    await tapLink(byId(c, 'row-weekly-failed'));
    expect(nav.push.mock.calls.at(-1)?.[0]).toBe('/settings/backup');
    setDeviceValue(appDeps.db, DEVICE_KEYS.autoBackupFailedAt, null);
    await written(['settings']);
    expect(allById(c, 'row-weekly-failed')).toHaveLength(0);
  });
});

describe('Delete all data', () => {
  it('the word is missing: the tap says so and deletes nothing', async () => {
    addNote();
    const c = await render(<DeleteAllScreen />);
    await tap(byId(c, 'delete-everything'));
    expect(texts(c)).toContain('Type DELETE in capital letters first');
    await typeInto(byId(c, 'delete-confirm'), 'delete');
    expect(texts(c)).not.toContain('Type DELETE in capital letters first');
    await tap(byId(c, 'delete-everything'));
    await settle(80);
    expect(dumpAll(appDeps.db).notes).toHaveLength(1);
    expect(files.files.size).toBe(1);
  });

  it('B-12: before DELETE the button is a plain outline one at full strength (never a dimmed red one); with DELETE it turns red', async () => {
    const c = await render(<DeleteAllScreen />);
    const look = () => {
      const frame = StyleSheet.flatten(byId(c, 'delete-everything').props.style) as { opacity?: number };
      const fills = c.queryAll((n) => n.type === 'View' && typeof (StyleSheet.flatten(n.props.style) as { borderWidth?: number })?.borderWidth === 'number' && n.parent?.props.testID === 'delete-everything');
      return { opacity: frame.opacity ?? 1, outline: fills.some((n) => (StyleSheet.flatten(n.props.style) as { borderWidth: number }).borderWidth > 0) };
    };
    expect(look()).toEqual({ opacity: 1, outline: true });
    await typeInto(byId(c, 'delete-confirm'), 'DELETE');
    expect(look()).toEqual({ opacity: 1, outline: false });
  });

  it('DELETE → every row, every file and the cached copies go, once; the app is back to its first open', async () => {
    addNote();
    updateSettings(appDeps.db, { themeMode: 'dark' });
    const c = await render(<DeleteAllScreen />);
    await typeInto(byId(c, 'delete-confirm'), 'DELETE ');
    await doubleTap(byId(c, 'delete-everything'));
    await settle(120);
    expect(Object.values(dumpAll(appDeps.db)).flat()).toEqual([]);
    expect(files.files.size).toBe(0);
    expect(mockEmptyCache).toHaveBeenCalledTimes(1);
    expect(settings().onboarded).toBe(false);
  });

  it('the cached copies go BEFORE the rows: killed in between, the data (and the ask) is still there', async () => {
    addNote();
    let rowsWhenCacheWentOut = -1;
    mockEmptyCache.mockImplementationOnce(() => void (rowsWhenCacheWentOut = dumpAll(appDeps.db).notes.length));
    const c = await render(<DeleteAllScreen />);
    await typeInto(byId(c, 'delete-confirm'), 'DELETE');
    await tap(byId(c, 'delete-everything'));
    await settle(120);
    expect(rowsWhenCacheWentOut).toBe(1);
    expect(dumpAll(appDeps.db).notes).toHaveLength(0);
  });
});

describe('Privacy & about', () => {
  it('version and the promise', async () => {
    const c = await render(<AboutScreen />);
    expect(texts(c)).toEqual(expect.arrayContaining(['Version 1.0.0 (7)', 'No account. No ads. No internet.', 'Never used.']));
  });
});

describe('looks', () => {
  it.each(LOOKS)('$scheme $width dp × $fontScale: renders, every button has a name', async (look) => {
    for (const el of [<SettingsScreen key="s" />, <AboutScreen key="a" />, <DeleteAllScreen key="d" />]) {
      const c = await render(el, look);
      expect(texts(c).length).toBeGreaterThan(3);
      expect(silentButtons(c)).toHaveLength(0);
      expect(allByLabel(c, /undefined|settings:/)).toHaveLength(0);
    }
  });
});
