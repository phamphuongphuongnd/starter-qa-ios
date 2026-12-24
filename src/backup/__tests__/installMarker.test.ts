/** @jest-environment node */
import { BACKUP_ROOTS, APP_ROOTS } from '@/db/services/paths';
import { makeFakeFiles } from '@/db/services/testing/fakes';
import { getSettings, updateSettings } from '@/db/repos/settings';
import { makeTestDb } from '@/db/testing/testDb';

import { DEVICE_KEYS, deviceRows, getDeviceValue, setDeviceValue } from '../deviceStore';
import { INSTALL_ID_FILE, checkInstall, installState } from '../installMarker';

/**
 * Android Auto Backup brings the database back (plugins/withBackupRules.js) but never files/install-id: the old
 * install's backup key, "Automatic backup: Weekly" and its SAF folder (whose permission did not come along) must go,
 * the user's data and settings stay. An old database (no id yet) is never taken for a restore.
 */
let n = 0;
const ids = () => `id-${++n}`;

function phone() {
  const db = makeTestDb();
  const files = makeFakeFiles();
  return { db, files, newId: ids };
}

function weeklyOn(db: ReturnType<typeof makeTestDb>) {
  updateSettings(db, { onboarded: true, themeMode: 'dark', backupFolderUri: 'content://tree/primary%3ADocuments', lastBackupAt: '2026-12-20T10:00:00' });
  setDeviceValue(db, DEVICE_KEYS.autoBackup, 'weekly');
  setDeviceValue(db, DEVICE_KEYS.backupKey, '{"k":"secret"}');
  setDeviceValue(db, DEVICE_KEYS.backupFolderLabel, 'Documents');
  setDeviceValue(db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-21T00:00:00.000Z');
}

describe('installState (pure)', () => {
  it('no id in the database = fresh (new or older database), same id = same, anything else = restored', () => {
    expect(installState(null, null)).toBe('fresh');
    expect(installState(null, 'a')).toBe('fresh');
    expect(installState('a', 'a')).toBe('same');
    expect(installState('a', null)).toBe('restored');
    expect(installState('a', 'b')).toBe('restored');
  });
});

describe('checkInstall', () => {
  it('first start: writes the same new id to the file and the database; next start = same, nothing written', () => {
    const p = phone();
    expect(checkInstall(p)).toBe('fresh');
    const id = getDeviceValue(p.db, DEVICE_KEYS.installId);
    expect(id).toMatch(/^id-/);
    expect(p.files.readText(INSTALL_ID_FILE)).toBe(id);
    const writes = jest.spyOn(p.files, 'writeText');
    expect(checkInstall(p)).toBe('same');
    expect(writes).not.toHaveBeenCalled();
  });

  it('an older database (weekly on, no id): fresh — nothing is cleared on an app update', () => {
    const p = phone();
    weeklyOn(p.db);
    expect(checkInstall(p)).toBe('fresh');
    expect(getDeviceValue(p.db, DEVICE_KEYS.autoBackup)).toBe('weekly');
    expect(getSettings(p.db).backupFolderUri).toBe('content://tree/primary%3ADocuments');
  });

  it('after "Delete everything" (rows gone, file stays): the file id is kept, not a new one', () => {
    const p = phone();
    p.files.writeText(INSTALL_ID_FILE, 'kept\n');
    expect(checkInstall(p)).toBe('fresh');
    expect(getDeviceValue(p.db, DEVICE_KEYS.installId)).toBe('kept');
  });

  it('restored by Auto Backup (database back, file not): device.* and the folder go, the data and settings stay', () => {
    const old = phone();
    checkInstall(old);
    weeklyOn(old.db);
    const db = old.db; // the database came back…
    const files = makeFakeFiles(); // …onto an install without install-id
    expect(checkInstall({ db, files, newId: () => 'new-phone' })).toBe('restored');
    expect(deviceRows(db)).toEqual([{ key: DEVICE_KEYS.installId, value: 'new-phone' }]);
    expect(files.readText(INSTALL_ID_FILE)).toBe('new-phone');
    const s = getSettings(db);
    expect(s.backupFolderUri).toBeNull();
    expect(s).toMatchObject({ onboarded: true, themeMode: 'dark', lastBackupAt: '2026-12-20T10:00:00' });
    // Next start on the new phone: same — a folder picked again stays.
    updateSettings(db, { backupFolderUri: 'content://tree/new' });
    expect(checkInstall({ db, files, newId: () => 'x' })).toBe('same');
    expect(getSettings(db).backupFolderUri).toBe('content://tree/new');
  });

  it('another install id in the file (data moved between installs) = restored', () => {
    const p = phone();
    checkInstall(p);
    weeklyOn(p.db);
    p.files.writeText(INSTALL_ID_FILE, 'other');
    expect(checkInstall(p)).toBe('restored');
    expect(getDeviceValue(p.db, DEVICE_KEYS.autoBackup)).toBeNull();
  });

  it('phone full (the file cannot be written): nothing changes now, the check runs again next start', () => {
    const p = phone();
    checkInstall(p);
    weeklyOn(p.db);
    p.files.deleteFile(INSTALL_ID_FILE);
    const write = p.files.writeText;
    p.files.writeText = () => {
      throw new Error('SQLITE_FULL / ENOSPC');
    };
    expect(checkInstall(p)).toBe('same');
    expect(getDeviceValue(p.db, DEVICE_KEYS.autoBackup)).toBe('weekly');
    p.files.writeText = write;
    expect(checkInstall(p)).toBe('restored');
    expect(getDeviceValue(p.db, DEVICE_KEYS.autoBackup)).toBeNull();
  });

  it('an empty file reads as missing (restored)', () => {
    const p = phone();
    checkInstall(p);
    p.files.writeText(INSTALL_ID_FILE, '  ');
    expect(checkInstall(p)).toBe('restored');
  });

  it('an unreadable file reads as missing; a database error never throws', () => {
    const p = phone();
    checkInstall(p);
    p.files.readText = () => {
      throw new Error('EIO');
    };
    expect(checkInstall(p)).toBe('restored');
    const broken = { db: { transaction: () => undefined } as never, files: makeFakeFiles(), newId: ids };
    expect(checkInstall(broken)).toBe('same');
  });

  it('the file is outside every folder a backup carries or Delete all empties', () => {
    expect((BACKUP_ROOTS as readonly string[]).some((r) => INSTALL_ID_FILE.startsWith(r))).toBe(false);
    expect((APP_ROOTS as readonly string[]).includes(INSTALL_ID_FILE)).toBe(false);
    expect(INSTALL_ID_FILE).not.toContain('/');
  });
});
