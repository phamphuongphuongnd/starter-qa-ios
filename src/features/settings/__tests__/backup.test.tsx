/** @jest-environment node */
/** Backup & restore through the real backup code (src/backup/index.ts) on an in-memory database, fake files and pickers. */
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
import { createHash } from 'node:crypto';

import { BackupError } from '@/backup/format';
import { makeFakeFolder } from '@/backup/testing/fakes';
import { DEVICE_KEYS, getDeviceValue } from '@/backup/deviceStore';
import { appDeps } from '@/db/app';
import { deleteAllRows, dumpAll } from '@/db/repos/data';
import { getSettings, updateSettings } from '@/db/repos/settings';
import type { FakeFiles } from '@/db/services/testing/fakes';
import { loadTestSample } from '@/sample/testing';

import { BackupScreen } from '../BackupScreen';
import { allById, byId, byLabel, doubleTap, LOOKS, render, settle, silentButtons, tap, texts, type as typeInto, unmount } from '../testing/harness';
import { nav, phone } from '../testing/mocks';
/* eslint-enable import/first */

const files = appDeps.files as FakeFiles;
const NAME = /^Starter-backup-\d{4}-\d\d-\d\d-\d{4}\.starterbackup$/;
const WEEKLY_NAME = /^Starter-backup-weekly-\d{4}-\d\d-\d\d-\d{4}\.starterbackup$/;
const PICKED = 'file:///cache/DocumentPicker/x.starterbackup';
let folder: ReturnType<typeof makeFakeFolder>;

const data = () => {
  const { settings, ...rest } = dumpAll(appDeps.db);
  return rest;
};
const media = () => new Map([...files.files].filter(([p]) => /^photos\//.test(p)));
/** The weekly backup's folder (Android tree / iOS bookmark): keeps what is written; `gone` = its permission was lost. */
function weeklyFolder() {
  const state = { gone: false, files: new Map<string, Uint8Array>() };
  const port = {
    list: async () => [...state.files.keys()],
    write: async (name: string, uri: string) => {
      if (state.gone) throw new BackupError('folder_gone');
      let n = name;
      for (let i = 2; state.files.has(n); i++) n = name.replace(/(\.\w+)$/, ` (${i})$1`);
      state.files.set(n, phone.io!.store.get(uri)!);
      return n;
    },
    remove: async (name: string) => void state.files.delete(name),
  };
  return { state, port };
}
const putPicked = (bytes: Uint8Array, name?: string) => {
  phone.io!.store.set(PICKED, bytes);
  phone.file = { uri: PICKED, size: bytes.length, name };
};
/** Waits until no job is on screen. */
async function idle(c: Awaited<ReturnType<typeof render>>, max = 100) {
  await settle(60);
  for (let i = 0; i < max && allById(c, 'backup-progress').length; i++) await settle(30);
  await settle(60);
}
const toFolder = async (c: Awaited<ReturnType<typeof render>>) => {
  await tap(byId(c, 'back-up-now'));
  await doubleTap(byId(c, 'to-folder'));
  await settle(260);
  await idle(c);
};
const madeFile = () => [...folder.files.values()][0]!;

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
  await unmount();
  expect(mockAwake.on).toBe(0);
});

describe('Back up now', () => {
  it('to a folder: one file, "Backup saved", "Last backup" moves', async () => {
    const c = await render(<BackupScreen />);
    expect(texts(c)).toContain('Last backup: Never');
    await toFolder(c);
    expect([...folder.files.keys()]).toEqual([expect.stringMatching(NAME)]);
    expect(phone.picks).toBe(1);
    expect(texts(c)).toContain('Backup saved');
    expect(getSettings(appDeps.db).lastBackupAt).not.toBeNull();
    expect(texts(byId(c, 'last-backup'))[0]).toMatch(/^Last backup: [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
  });

  it('folder picker cancelled: nothing made, nothing said', async () => {
    phone.folder = null;
    const c = await render(<BackupScreen />);
    await toFolder(c);
    expect(getSettings(appDeps.db).lastBackupAt).toBeNull();
    expect(texts(c).join()).not.toMatch(/Backup saved|Couldn't/);
    expect(byId(c, 'back-up-now').props.accessibilityState.disabled).toBeFalsy();
  });

  it('shared: counts only after "Yes, it\'s saved"', async () => {
    const c = await render(<BackupScreen />);
    const share = async () => {
      await tap(byId(c, 'back-up-now'));
      await tap(byId(c, 'to-share'));
      await settle(260);
      await idle(c);
    };
    await share();
    expect(texts(c)).toContain('Did you save the backup?');
    await tap(byLabel(c, 'No'));
    expect(getSettings(appDeps.db).lastBackupAt).toBeNull();
    await share();
    await tap(byLabel(c, "Yes, it's saved"));
    expect(getSettings(appDeps.db).lastBackupAt).not.toBeNull();
    expect(phone.shared).toHaveLength(2);
  });

  it('while it runs: Back is held with "Backup in progress", the buttons are off', async () => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    phone.folder = { write: async (n, from) => (await held, folder.write(n, from)) };
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'back-up-now'));
    await tap(byId(c, 'to-folder'));
    await settle(400);
    expect(allById(c, 'backup-progress').length).toBeGreaterThan(0);
    expect(byId(c, 'restore').props.accessibilityState.disabled).toBe(true);
    const { act } = require('react') as typeof import('react');
    await act(async () => nav.leave());
    expect(nav.left).toBe(0);
    expect(texts(c)).toContain('Backup in progress');
    expect(mockAwake.on).toBe(1);
    release();
    await idle(c);
    nav.leave();
    expect(nav.left).toBe(1);
  });

  it('phone full: the dialog of the mockup, nothing recorded', async () => {
    files.free = 1000;
    const c = await render(<BackupScreen />);
    await toFolder(c);
    expect(texts(c)).toEqual(expect.arrayContaining(['Not enough storage to create the backup', 'Nothing on this phone was changed.']));
    await tap(byLabel(c, 'OK'));
    expect(getSettings(appDeps.db).lastBackupAt).toBeNull();
  });

  it('shows the size of a backup, read after opening', async () => {
    const c = await render(<BackupScreen />);
    await settle(350);
    expect(String(byId(c, 'weekly').props.accessibilityLabel)).toMatch(/About \d+ KB/);
  });
});

describe('Automatic backup (weekly, A010)', () => {
  it('picker cancelled: stays off, nothing made', async () => {
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'weekly'));
    await idle(c);
    expect(byId(c, 'weekly').props.accessibilityState.checked).toBe(false);
    expect(getDeviceValue(appDeps.db, DEVICE_KEYS.autoBackup)).toBeNull();
  });

  it('on: the folder is kept, one backup right away, the row says where; with a password the key stays on this phone only', async () => {
    const w = weeklyFolder();
    Object.assign(phone, { autoFolder: { uri: 'content://tree/backups', label: 'Drive / Backups' }, weekly: w.port });
    const c = await render(<BackupScreen />);
    await typeInto(byId(c, 'backup-password'), 'cat ears');
    await tap(byId(c, 'weekly'));
    await idle(c);
    await settle(120);
    expect([...w.state.files.keys()]).toEqual([expect.stringMatching(WEEKLY_NAME)]);
    expect(texts(c)).toContain('Weekly backup is on');
    expect(String(byId(c, 'weekly').props.accessibilityLabel)).toMatch(/To: Drive \/ Backups/);
    expect(String(byId(c, 'weekly').props.accessibilityLabel)).toContain('Locked with the password set when you turned it on');
    expect(getSettings(appDeps.db).lastBackupAt).not.toBeNull();
    expect(getDeviceValue(appDeps.db, DEVICE_KEYS.backupKey)).not.toBeNull();

    await tap(byId(c, 'weekly'));
    await idle(c);
    expect(getDeviceValue(appDeps.db, DEVICE_KEYS.autoBackup)).toBeNull();
    expect(getDeviceValue(appDeps.db, DEVICE_KEYS.backupKey)).toBeNull();
  });

  it('the folder was lost: the row says "Choose it again"; choosing it again clears the warning', async () => {
    const w = weeklyFolder();
    w.state.gone = true;
    Object.assign(phone, { autoFolder: { uri: 'content://tree/old', label: 'Old' }, weekly: w.port });
    const c = await render(<BackupScreen />);
    await tap(byId(c, 'weekly'));
    await idle(c);
    await settle(120);
    expect(allById(c, 'weekly-choose-again').length).toBeGreaterThan(0);
    w.state.gone = false;
    phone.autoFolder = { uri: 'content://tree/new', label: 'New' };
    await tap(byId(c, 'weekly-choose-again'));
    await idle(c);
    await settle(120);
    expect(allById(c, 'weekly-choose-again')).toHaveLength(0);
    expect(getSettings(appDeps.db).backupFolderUri).toBe('content://tree/new');
  });
});

describe('Restore from file', () => {
  async function backupThenChange(opts: { password?: string } = {}) {
    const c = await render(<BackupScreen />);
    if (opts.password) await typeInto(byId(c, 'backup-password'), opts.password);
    const saved = { data: data(), media: media() };
    await toFolder(c);
    // Something written since.
    files.files.set('photos/later.jpg', new Uint8Array([5]));
    appDeps.db.run("update notes set title = 'changed later'" as never);
    return { c, saved };
  }

  it('Cancel on the question: the phone keeps its own data, staged and picked copies go', async () => {
    const { c } = await backupThenChange();
    const before = { data: data(), media: new Map(files.files) };
    putPicked(madeFile());
    await doubleTap(byId(c, 'restore'));
    await idle(c);
    expect(phone.picks).toBe(2);
    expect(texts(c)).toEqual(expect.arrayContaining(['Replace everything on this phone?', "Everything in Starter on this phone will be replaced by the backup. This can't be undone.", expect.stringMatching(/^Backup from [A-Z][a-z]{2} \d/)]));
    expect({ data: data() }).toEqual({ data: before.data });
    await tap(byLabel(c, 'Cancel'));
    expect({ data: data(), media: new Map(files.files) }).toEqual(before);
    expect(mockDropped).toEqual([PICKED]);
  });

  it('Replace: everything is the backup\'s again', async () => {
    const { c, saved } = await backupThenChange();
    putPicked(madeFile());
    await tap(byId(c, 'restore'));
    await idle(c);
    await doubleTap(byLabel(c, 'Replace'));
    await idle(c);
    expect(texts(c)).toContain('Backup restored');
    expect({ data: data(), media: media() }).toEqual(saved);
    expect(getSettings(appDeps.db).onboarded).toBe(true);
    expect(mockDropped).toEqual([PICKED]);
  });

  it('password: asked under the file\'s name; empty and wrong are told in the field; right opens', async () => {
    const { c, saved } = await backupThenChange({ password: 'cat ears' });
    const before = data();
    putPicked(madeFile(), 'Starter-backup-2026-12-03-0930.starterbackup');
    await tap(byId(c, 'restore'));
    await settle();
    expect(texts(c)).toContain('Starter-backup-2026-12-03-0930\u200b.starterbackup');
    await tap(byId(c, 'unlock'));
    expect(texts(c)).toContain('Enter the password of this backup');

    await typeInto(byId(c, 'restore-password'), 'dog ears');
    await doubleTap(byId(c, 'unlock'));
    await settle(260);
    await idle(c);
    expect(texts(c)).toContain('Wrong password');
    expect(byId(c, 'restore-password').props.value).toBe('dog ears');
    expect(data()).toEqual(before);

    await typeInto(byId(c, 'restore-password'), 'cat ears');
    expect(texts(c)).not.toContain('Wrong password');
    await tap(byId(c, 'unlock'));
    await settle(260);
    await idle(c);
    await tap(byLabel(c, 'Replace'));
    await idle(c);
    expect(data()).toEqual(saved.data);
  }, 30_000);

  it.each([
    ['not a backup', () => new TextEncoder().encode('just a text file '.repeat(20)), "This file isn't a Starter backup"],
    ['cut off', () => madeFile().slice(0, madeFile().length - 200), "This backup is damaged and can't be opened"],
    [
      'from a newer app',
      () => {
        const b = madeFile().slice();
        b[6] = 99;
        b.set(createHash('sha256').update(b.subarray(0, 56)).digest().subarray(0, 8), 56);
        return b;
      },
      'This backup is from a newer version — update the app first',
    ],
  ])('%s: one-button dialog, data untouched, can try again', async (_what, bytes, title) => {
    const { c } = await backupThenChange();
    const before = { data: data(), media: media() };
    putPicked(bytes());
    await tap(byId(c, 'restore'));
    await idle(c);
    expect(texts(c)).toEqual(expect.arrayContaining([title, 'Nothing on this phone was changed.']));
    await tap(byLabel(c, 'OK'));
    expect({ data: data(), media: media() }).toEqual(before);
    putPicked(madeFile());
    await tap(byId(c, 'restore'));
    await idle(c);
    expect(texts(c)).toContain('Replace everything on this phone?');
  });

  it('leaving with the question open counts as Cancel', async () => {
    const { c } = await backupThenChange();
    putPicked(madeFile());
    await tap(byId(c, 'restore'));
    await idle(c);
    expect([...files.files.keys()].some((p) => p.startsWith('restore-staging/'))).toBe(true);
    await unmount();
    expect([...files.files.keys()].some((p) => p.startsWith('restore-staging/'))).toBe(false);
    expect(mockDropped).toEqual([PICKED]);
  });
});

it.each(LOOKS)('$scheme $width dp × $fontScale: renders, every button has a name', async (look) => {
  const c = await render(<BackupScreen />, look);
  expect(silentButtons(c)).toHaveLength(0);
  expect(texts(c)).toContain('Restore from file');
});
