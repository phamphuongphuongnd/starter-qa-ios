/** @jest-environment node */
/**
 * App lock values are this phone's own (device.* rows): never in a backup file, gone after "Delete all data", and gone
 * after an Android Auto Backup / phone-to-phone restore (installMarker 'restored') — the new phone is never locked out.
 */
import { checkInstall, INSTALL_ID_FILE } from '@/backup/installMarker';
import { deleteAllRows, dumpJson } from '@/db/repos/data';
import { DEVICE_LOCAL_SETTINGS, getSettings, updateSettings } from '@/db/repos/settings';
import { makeFakeFiles } from '@/db/services/testing/fakes';
import { makeTestDb } from '@/db/testing/testDb';
import { rawRows, rawRun } from '@/db/raw';

import { DEFAULT_LOCK, LOCK_KEYS, readLockSettings, writeLockSettings } from '../store';

const rows = (db: ReturnType<typeof makeTestDb>) => rawRows<{ key: string; value: string }>(db, `select "key", "value" from "settings" where "key" like 'device.%' order by "key"`);

it('defaults: off, Immediately; unreadable values read as the defaults', () => {
  const db = makeTestDb();
  expect(readLockSettings(db)).toEqual(DEFAULT_LOCK);
  rawRun(db, 'insert into "settings" ("key", "value") values (?, ?), (?, ?)', [LOCK_KEYS.appLock, 'true', LOCK_KEYS.lockAfter, '10min']);
  expect(readLockSettings(db)).toEqual({ appLock: false, lockAfter: 'immediately' });
});

it('writes only the keys given; off removes the row; stored as device.* rows the settings repo never reads', () => {
  const db = makeTestDb();
  writeLockSettings(db, { appLock: true, lockAfter: '5min' });
  expect(readLockSettings(db)).toEqual({ appLock: true, lockAfter: '5min' });
  expect(rows(db)).toEqual([
    { key: 'device.appLock', value: 'on' },
    { key: 'device.lockAfter', value: '5min' },
  ]);
  writeLockSettings(db, { lockAfter: '1min' });
  expect(readLockSettings(db)).toEqual({ appLock: true, lockAfter: '1min' });
  writeLockSettings(db, { appLock: false });
  writeLockSettings(db, {});
  expect(readLockSettings(db)).toEqual({ appLock: false, lockAfter: '1min' });
  expect(rows(db).map((r) => r.key)).toEqual(['device.lockAfter']);
  expect(Object.keys(getSettings(db))).not.toContain('appLock');
  expect(DEVICE_LOCAL_SETTINGS).not.toContain('appLock' as never);
});

it('never in a backup file', async () => {
  const db = makeTestDb();
  updateSettings(db, { onboarded: true });
  writeLockSettings(db, { appLock: true, lockAfter: '5min' });
  const { json } = await dumpJson(db, { skipSettings: DEVICE_LOCAL_SETTINGS }, 'text');
  expect(json).not.toMatch(/appLock|lockAfter/);
});

it('"Delete all data" removes them', () => {
  const db = makeTestDb();
  writeLockSettings(db, { appLock: true, lockAfter: '5min' });
  deleteAllRows(db);
  expect(readLockSettings(db)).toEqual(DEFAULT_LOCK);
});

it('Auto Backup restore on a new phone (installMarker "restored"): App lock is off, the user data stays', () => {
  const db = makeTestDb();
  const files = makeFakeFiles();
  let n = 0;
  const newId = () => `id-${++n}`;
  expect(checkInstall({ db, files, newId })).toBe('fresh');
  updateSettings(db, { onboarded: true, themeMode: 'dark' });
  writeLockSettings(db, { appLock: true, lockAfter: '5min' });
  expect(checkInstall({ db, files, newId })).toBe('same');
  expect(readLockSettings(db).appLock).toBe(true);
  // The new phone: the database came back, the install-id file did not.
  files.files.delete(INSTALL_ID_FILE);
  expect(checkInstall({ db, files, newId })).toBe('restored');
  expect(readLockSettings(db)).toEqual(DEFAULT_LOCK);
  expect(getSettings(db)).toMatchObject({ onboarded: true, themeMode: 'dark' });
});
