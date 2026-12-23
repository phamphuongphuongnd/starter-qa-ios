/** @jest-environment node */
/**
 * Branch coverage of S-20 BackupScreen (white-box, TESTCASES §10f): the "one thing at a time" guards, share refused,
 * folder chosen again cancelled, a weekly backup without password, the password sheet without a file name / cancelled,
 * the where-sheet dismissed, Back during a restore. Same mocks as backup.test.tsx; a held job is a spy on backupActions.
 */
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
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));
const mockAwake = { on: 0 };
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => void mockAwake.on++, deactivateKeepAwake: async () => void mockAwake.on-- }));
const mockDropped: string[] = [];
jest.mock('../cacheNative', () => ({ emptyCache: jest.fn(), dropPickedFile: (uri: string) => void mockDropped.push(uri) }));
jest.mock('../../../../modules/starter-crypto', () => require('../testing/mocks').backupCrypto());
jest.mock('../afterModal', () => ({ modalGone: async () => {} }));
jest.mock('@/diag/devLog', () => ({ devLog: () => {} }));
jest.mock('@/backup/native', () => require('../testing/mocks').backupNative());

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';

import { backupActions } from '@/backup';
import { BackupError } from '@/backup/format';
import { makeFakeFolder } from '@/backup/testing/fakes';
import { appDeps } from '@/db/app';
import { deleteAllRows } from '@/db/repos/data';
import { getSettings, updateSettings } from '@/db/repos/settings';
import type { FakeFiles } from '@/db/services/testing/fakes';
import { loadTestSample } from '@/sample/testing';

import { BackupScreen } from '../BackupScreen';
import { allById, byId, byLabel, render, settle, tap, texts, type as typeInto, unmount } from '../testing/harness';
import { nav, phone } from '../testing/mocks';
/* eslint-enable import/first */

type Container = Awaited<ReturnType<typeof render>>;
const files = appDeps.files as FakeFiles;
const PICKED = 'file:///cache/DocumentPicker/x.starterbackup';
let folder: ReturnType<typeof makeFakeFolder>;

function weeklyFolder() {
  const state = { gone: false, files: new Map<string, Uint8Array>() };
  const port = {
    list: async () => [...state.files.keys()],
    write: async (name: string, uri: string) => {
      if (state.gone) throw new BackupError('folder_gone');
      state.files.set(name, phone.io!.store.get(uri)!);
      return name;
    },
    remove: async (name: string) => void state.files.delete(name),
  };
  return { state, port };
}
const putPicked = (bytes: Uint8Array, name?: string) => {
  phone.io!.store.set(PICKED, bytes);
  phone.file = { uri: PICKED, size: bytes.length, name };
};
async function idle(c: Container, max = 100) {
  await settle(60);
  for (let i = 0; i < max && allById(c, 'backup-progress').length; i++) await settle(30);
  await settle(60);
}
async function toFolder(c: Container) {
  await tap(byId(c, 'back-up-now'));
  await tap(byId(c, 'to-folder'));
  await settle(260);
  await idle(c);
}
/** A promise the test lets go of. */
function held<T>() {
  let release!: (v: T) => void;
  const promise = new Promise<T>((r) => (release = r));
  return { promise, release };
}
/** The system file picker stays open (the restore's first step holds `running`). */
function pickerOpen() {
  const h = held<null>();
  const spy = jest.spyOn(backupActions, 'pickRestoreFile').mockReturnValue(h.promise);
  return { release: () => h.release(null), spy };
}

beforeEach(async () => {
  deleteAllRows(appDeps.db);
  files.files.clear();
  files.free = 10_000_000_000;
  await loadTestSample(appDeps as never);
  updateSettings(appDeps.db, { onboarded: true, lastBackupAt: null });
  nav.reset();
  folder = makeFakeFolder();
  mockDropped.length = 0;
  phone.shared.length = 0;
  Object.assign(phone, { folder, file: null, picks: 0, share: true, autoFolder: null });
  phone.files!.failWrites = false;
});
afterEach(async () => {
  jest.restoreAllMocks();
  await unmount();
  expect(mockAwake.on).toBe(0);
});

describe('one thing at a time (while the restore\'s file picker is open)', () => {
  it('BackupScreen.tsx:282 #0: "Back up now" does nothing — no sheet over the picker', async () => {
    const p = pickerOpen();
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'restore'));
    await tap(byId(c, 'back-up-now'));
    expect(allById(c, 'to-folder')).toHaveLength(0);
    p.release();
    await settle();
    await tap(byId(c, 'back-up-now'));
    expect(allById(c, 'to-folder').length).toBeGreaterThan(0);
  });

  it('BackupScreen.tsx:111 true: a where-sheet choice that lands while the picker is open makes no backup', async () => {
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'back-up-now'));
    const p = pickerOpen();
    await tap(byId(c, 'restore'));
    await tap(byId(c, 'to-folder'));
    await settle(260);
    expect(folder.files.size).toBe(0);
    expect(phone.picks).toBe(0);
    expect(allById(c, 'backup-progress')).toHaveLength(0);
    p.release();
    await settle();
  });

  it('BackupScreen.tsx:189 true: the weekly switch does nothing (no folder picker, stays off)', async () => {
    const p = pickerOpen();
    const turnOn = jest.spyOn(backupActions, 'turnOnWeekly');
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'restore'));
    await tap(byId(c, 'weekly'));
    expect(turnOn).not.toHaveBeenCalled();
    expect(byId(c, 'weekly').props.accessibilityState.checked).toBe(false);
    p.release();
    await settle();
  });

  it('BackupScreen.tsx:202 true: "Choose it again" does nothing', async () => {
    const w = weeklyFolder();
    w.state.gone = true;
    Object.assign(phone, { autoFolder: { uri: 'content://tree/old', label: 'Old' }, weekly: w.port });
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'weekly'));
    await idle(c);
    await settle(120);
    const again = jest.spyOn(backupActions, 'chooseFolderAgain');
    const p = pickerOpen();
    await tap(byId(c, 'restore'));
    await tap(byId(c, 'weekly-choose-again'));
    expect(again).not.toHaveBeenCalled();
    p.release();
    await settle();
  });

  it('BackupScreen.tsx:152 true: a password typed while a weekly backup runs opens nothing (the file is asked again later)', async () => {
    const c = await render(<BackupScreen />);
    await typeInto(byId(c, 'backup-password'), 'cat ears');
    await toFolder(c);
    putPicked([...folder.files.values()][0]!, 'Mine.starterbackup');
    await tap(byId(c, 'restore'));
    await settle();
    expect(allById(c, 'restore-password').length).toBeGreaterThan(0);
    const job = held<boolean>();
    jest.spyOn(backupActions, 'turnOnWeekly').mockReturnValue(job.promise);
    const open = jest.spyOn(backupActions, 'open');
    await tap(byId(c, 'weekly'));
    await typeInto(byId(c, 'restore-password'), 'cat ears');
    await tap(byId(c, 'unlock'));
    await settle(260);
    expect(open).not.toHaveBeenCalled();
    await act(async () => job.release(false));
    await idle(c);
    expect(texts(c)).not.toContain('Replace everything on this phone?');
  });
});

describe('back up', () => {
  it('BackupScreen.tsx:127 #1: the phone cannot share → "Sharing isn\'t available on this phone", nothing recorded', async () => {
    phone.share = false;
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'back-up-now'));
    await tap(byId(c, 'to-share'));
    await settle(260);
    await idle(c);
    expect(texts(c)).toEqual(expect.arrayContaining(["Sharing isn't available on this phone", 'Nothing on this phone was changed.']));
    expect(getSettings(appDeps.db).lastBackupAt).toBeNull();
    await tap(byLabel(c, 'OK'));
    expect(texts(c)).not.toContain("Sharing isn't available on this phone");
  });

  it('BackupScreen.tsx:359 #1: the where-sheet closed without a choice — no picker, no backup', async () => {
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'back-up-now'));
    const modal = c.queryAll((n) => typeof n.props.onRequestClose === 'function' && n.props.visible !== false).at(-1)!;
    await act(async () => modal.props.onRequestClose());
    await settle(400);
    expect(allById(c, 'to-folder')).toHaveLength(0);
    expect(phone.picks).toBe(0);
    expect(folder.files.size).toBe(0);
  });
});

describe('weekly', () => {
  it('BackupScreen.tsx:236 #1: on without a password — the row says the folder, no "Locked" line', async () => {
    const w = weeklyFolder();
    Object.assign(phone, { autoFolder: { uri: 'content://tree/b', label: 'Drive / B' }, weekly: w.port });
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'weekly'));
    await idle(c);
    await settle(120);
    const label = String(byId(c, 'weekly').props.accessibilityLabel);
    expect(label).toMatch(/To: Drive \/ B/);
    expect(label).not.toContain('Locked');
  });

  it('BackupScreen.tsx:236 folderLabel empty: a folder the phone gives no name for — no "To:" line, the size still shown', async () => {
    const w = weeklyFolder();
    Object.assign(phone, { autoFolder: { uri: 'content://tree/x', label: '' }, weekly: w.port });
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'weekly'));
    await idle(c);
    await settle(400);
    expect(byId(c, 'weekly').props.accessibilityState.checked).toBe(true);
    const label = String(byId(c, 'weekly').props.accessibilityLabel);
    expect(label).not.toMatch(/To:/);
    expect(label).toMatch(/About \d+ KB/);
  });

  it('BackupScreen.tsx:205 #1: "Choose it again" cancelled — the warning stays, no backup is tried', async () => {
    const w = weeklyFolder();
    w.state.gone = true;
    Object.assign(phone, { autoFolder: { uri: 'content://tree/old', label: 'Old' }, weekly: w.port });
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'weekly'));
    await idle(c);
    await settle(120);
    phone.autoFolder = null;
    const run = jest.spyOn(backupActions, 'runAutoIfDue');
    await tap(byId(c, 'weekly-choose-again'));
    await settle(120);
    expect(run).not.toHaveBeenCalled();
    expect(allById(c, 'weekly-choose-again').length).toBeGreaterThan(0);
  });
});

describe('restore', () => {
  it('BackupScreen.tsx:144 true: the file picker cancelled — nothing asked, nothing dropped, the screen is free again', async () => {
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'restore'));
    await settle();
    expect(phone.picks).toBe(1);
    expect(texts(c)).not.toContain('Replace everything on this phone?');
    expect(mockDropped).toEqual([]);
    await tap(byId(c, 'back-up-now'));
    expect(allById(c, 'to-folder').length).toBeGreaterThan(0);
  });

  it('BackupScreen.tsx:85 #0: Back while a restore is reading the file is held with "Restore in progress"', async () => {
    const c = await render(<BackupScreen />);
    await toFolder(c);
    putPicked([...folder.files.values()][0]!);
    const job = held<never>();
    jest.spyOn(backupActions, 'open').mockReturnValue(job.promise);
    await tap(byId(c, 'restore'));
    await settle();
    await act(async () => nav.leave());
    expect(nav.left).toBe(0);
    expect(texts(c)).toContain('Restore in progress');
  });

  it('BackupScreen.tsx:387 #1, :388 #0: a password file with no name → "This backup has a password"; Cancel drops the picked copy', async () => {
    const c = await render(<BackupScreen />);
    await typeInto(byId(c, 'backup-password'), 'cat ears');
    await toFolder(c);
    putPicked([...folder.files.values()][0]!);
    await tap(byId(c, 'restore'));
    await settle();
    expect(texts(c)).toContain('This backup has a password');
    await tap(byLabel(c, 'Cancel'));
    await settle(400);
    expect(allById(c, 'restore-password')).toHaveLength(0);
    expect(mockDropped).toEqual([PICKED]);
    expect(texts(c)).not.toContain('Replace everything on this phone?');
  });
});
