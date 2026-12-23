/** @jest-environment node */
import { dumpJson } from '@/db/repos/data';
import { DEVICE_LOCAL_SETTINGS, getSettings, updateSettings } from '@/db/repos/settings';
import { makeTestDb } from '@/db/testing/testDb';

import { DEVICE_KEYS, DEVICE_PREFIX, autoBackupMode, deviceRows, getDeviceValue, isDeviceKey, setDeviceValue } from '../deviceStore';
import { deriveKey, keyFromJson, keyToJson, type BackupKey } from '../format';

/**
 * Phone-only values (from A010 deviceStore): the weekly backup's mode, stored key, failure and folder name. They live in
 * the settings table as `device.*` rows, never reach a backup file, and never confuse getSettings. Every branch of
 * src/backup/deviceStore.ts runs both ways; keyToJson / keyFromJson (format.ts) round-trip and refuse anything odd.
 */
const parse = (json: string | Uint8Array) => JSON.parse(typeof json === 'string' ? json : new TextDecoder().decode(json)) as { settings: { key: string; value: string }[] };

describe('device values', () => {
  it('a missing value reads null', () => {
    const db = makeTestDb();
    expect(getDeviceValue(db, DEVICE_KEYS.backupKey)).toBeNull();
    expect(deviceRows(db)).toEqual([]);
  });

  it('set writes, a second set replaces (one row), null deletes; deleting a missing row is fine', () => {
    const db = makeTestDb();
    setDeviceValue(db, DEVICE_KEYS.backupFolderLabel, 'Starter');
    expect(getDeviceValue(db, DEVICE_KEYS.backupFolderLabel)).toBe('Starter');
    setDeviceValue(db, DEVICE_KEYS.backupFolderLabel, 'Drive');
    expect(getDeviceValue(db, DEVICE_KEYS.backupFolderLabel)).toBe('Drive');
    expect(deviceRows(db)).toEqual([{ key: 'device.backupFolderLabel', value: 'Drive' }]);
    setDeviceValue(db, DEVICE_KEYS.backupFolderLabel, null);
    expect(getDeviceValue(db, DEVICE_KEYS.backupFolderLabel)).toBeNull();
    expect(() => setDeviceValue(db, DEVICE_KEYS.backupFolderLabel, null)).not.toThrow();
    // An empty string is a value, not a delete.
    setDeviceValue(db, DEVICE_KEYS.autoBackupFailedAt, '');
    expect(getDeviceValue(db, DEVICE_KEYS.autoBackupFailedAt)).toBe('');
  });

  it('deviceRows lists only device.* rows, sorted by key', () => {
    const db = makeTestDb();
    updateSettings(db, { themeMode: 'dark', onboarded: true });
    setDeviceValue(db, DEVICE_KEYS.autoBackup, 'weekly');
    setDeviceValue(db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-20T00:00:00.000Z');
    setDeviceValue(db, DEVICE_KEYS.backupKey, '{}');
    expect(deviceRows(db).map((r) => r.key)).toEqual(['device.autoBackup', 'device.autoBackupFailedAt', 'device.backupKey']);
  });

  it('isDeviceKey: only the device. prefix', () => {
    for (const k of Object.values(DEVICE_KEYS)) expect(isDeviceKey(k)).toBe(true);
    expect(DEVICE_PREFIX).toBe('device.');
    expect(isDeviceKey('themeMode')).toBe(false);
    expect(isDeviceKey('mydevice.x')).toBe(false);
  });

  it("autoBackupMode: 'weekly' only when stored so; missing, 'off' or anything else = off", () => {
    const db = makeTestDb();
    expect(autoBackupMode(db)).toBe('off');
    setDeviceValue(db, DEVICE_KEYS.autoBackup, 'weekly');
    expect(autoBackupMode(db)).toBe('weekly');
    setDeviceValue(db, DEVICE_KEYS.autoBackup, 'off');
    expect(autoBackupMode(db)).toBe('off');
    setDeviceValue(db, DEVICE_KEYS.autoBackup, 'WEEKLY');
    expect(autoBackupMode(db)).toBe('off');
  });

  it('getSettings ignores device.* rows (a setting can never break a screen)', () => {
    const db = makeTestDb();
    const before = getSettings(db);
    for (const k of Object.values(DEVICE_KEYS)) setDeviceValue(db, k, 'x');
    expect(getSettings(db)).toEqual(before);
  });
});

describe('a backup file never carries device.* rows', () => {
  it.each([
    ['skipping the phone-only settings too', DEVICE_LOCAL_SETTINGS],
    ['skipping nothing else', [] as const],
  ])('dumpJson %s: no device.* row, the other settings are there', async (_, skip) => {
    const db = makeTestDb();
    updateSettings(db, { themeMode: 'dark', onboarded: true });
    setDeviceValue(db, DEVICE_KEYS.autoBackup, 'weekly');
    setDeviceValue(db, DEVICE_KEYS.backupKey, '{"secret":1}');
    setDeviceValue(db, DEVICE_KEYS.backupFolderLabel, 'Starter');
    for (const as of ['text', 'bytes'] as const) {
      const { json } = await dumpJson(db, { skipSettings: skip }, as);
      const keys = parse(json).settings.map((s) => s.key);
      expect(keys.some(isDeviceKey)).toBe(false);
      expect(keys).toContain('themeMode');
      expect(keys.includes('onboarded')).toBe(skip.length === 0);
    }
  });
});

describe('keyToJson / keyFromJson (the stored weekly backup key)', () => {
  let key: BackupKey;
  beforeAll(async () => {
    key = await deriveKey('weekly password', new Uint8Array(16).fill(7), 1000);
  });

  it('round-trips exactly', () => {
    const back = keyFromJson(keyToJson(key));
    expect(back).not.toBeNull();
    expect(back!.kdf).toBe(key.kdf);
    expect(back!.iterations).toBe(1000);
    expect(Array.from(back!.salt)).toEqual(Array.from(key.salt));
    expect(Array.from(back!.key)).toEqual(Array.from(key.key));
    expect(keyToJson(back!)).toBe(keyToJson(key));
  });

  it('nothing stored → null', () => {
    expect(keyFromJson(null)).toBeNull();
    expect(keyFromJson(undefined)).toBeNull();
    expect(keyFromJson('')).toBeNull();
  });

  it('not JSON, or hex that is not hex → null (never throws)', () => {
    const o = JSON.parse(keyToJson(key)) as Record<string, unknown>;
    expect(keyFromJson('{not json')).toBeNull();
    expect(keyFromJson(JSON.stringify({ ...o, key: 'zz'.repeat(32) }))).toBeNull();
    expect(keyFromJson(JSON.stringify({ ...o, salt: 'abc' }))).toBeNull(); // odd length
    expect(keyFromJson(JSON.stringify({ ...o, key: 42 }))).toBeNull();
    expect(keyFromJson('null')).toBeNull();
  });

  it('wrong key length, empty salt, non-integer iterations or kdf → null', () => {
    const o = JSON.parse(keyToJson(key)) as Record<string, unknown>;
    expect(keyFromJson(JSON.stringify({ ...o, key: 'ab'.repeat(31) }))).toBeNull();
    expect(keyFromJson(JSON.stringify({ ...o, salt: '' }))).toBeNull();
    expect(keyFromJson(JSON.stringify({ ...o, iterations: 1.5 }))).toBeNull();
    expect(keyFromJson(JSON.stringify({ ...o, iterations: '1000' }))).toBeNull();
    expect(keyFromJson(JSON.stringify({ ...o, kdf: null }))).toBeNull();
    // Upper-case hex is still hex.
    expect(keyFromJson(JSON.stringify({ ...o, key: String(o.key).toUpperCase() }))).not.toBeNull();
  });
});
