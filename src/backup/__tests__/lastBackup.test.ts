/** @jest-environment node */
import { clampToNow, lastBackupDay, usableLastBackup } from '../lastBackup';

/**
 * "Last backup" as shown and as used for "is a backup due" (from A010 lastBackup.test.ts, A010 B-02: a time in the
 * future — clock set forward, a backup made, clock set back — must never show a future day nor postpone the backup).
 * Every branch of src/backup/lastBackup.ts runs both ways.
 */
const now = new Date(2026, 11, 20, 15, 0, 0); // 20 Dec 2026 15:00, phone's local time
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0, 0).toISOString();

describe('clampToNow', () => {
  it('nothing stored → null (null, undefined, empty)', () => {
    expect(clampToNow(null, now)).toBeNull();
    expect(clampToNow(undefined, now)).toBeNull();
    expect(clampToNow('', now)).toBeNull();
  });

  it('not a time → null', () => {
    expect(clampToNow('garbage', now)).toBeNull();
    expect(clampToNow('2026-13-45T99:00:00Z', now)).toBeNull();
  });

  it('a past time stays exactly as stored (also with its own offset)', () => {
    expect(clampToNow(at(18), now)).toBe(at(18));
    expect(clampToNow('2026-12-01T09:00:00.000+07:00', now)).toBe('2026-12-01T09:00:00.000+07:00');
  });

  it('exactly now stays; a future time becomes now', () => {
    expect(clampToNow(now.toISOString(), now)).toBe(now.toISOString());
    expect(clampToNow(at(25), now)).toBe(now.toISOString());
  });
});

describe('lastBackupDay ("Last backup: …" / "Never")', () => {
  it('never → null', () => {
    expect(lastBackupDay(null, now)).toBeNull();
    expect(lastBackupDay(undefined, now)).toBeNull();
    expect(lastBackupDay('not a date', now)).toBeNull();
  });

  it('a past backup → its local day', () => {
    expect(lastBackupDay(at(3), now)).toBe('2026-12-03');
    // Late in the evening local time is still that day (not the next UTC day).
    expect(lastBackupDay(new Date(2026, 11, 3, 23, 30).toISOString(), now)).toBe('2026-12-03');
  });

  it('B-02: a backup in the future shows today, never a future day', () => {
    expect(lastBackupDay(new Date(2027, 1, 3, 9).toISOString(), now)).toBe('2026-12-20');
  });
});

describe('usableLastBackup (for "is a backup due")', () => {
  it('nothing stored → null', () => {
    expect(usableLastBackup(null, now)).toBeNull();
    expect(usableLastBackup(undefined, now)).toBeNull();
    expect(usableLastBackup('', now)).toBeNull();
  });

  it('not a time → null (counts as never backed up)', () => {
    expect(usableLastBackup('garbage', now)).toBeNull();
  });

  it('a past time is used as is', () => {
    expect(usableLastBackup(at(1), now)).toBe(at(1));
  });

  it('up to one day ahead is kept (a time-zone change); later than that → null', () => {
    const day = 24 * 60 * 60 * 1000;
    const edge = new Date(now.getTime() + day).toISOString();
    const over = new Date(now.getTime() + day + 1).toISOString();
    expect(usableLastBackup(edge, now)).toBe(edge);
    expect(usableLastBackup(over, now)).toBeNull();
    expect(usableLastBackup(new Date(2027, 1, 3).toISOString(), now)).toBeNull();
  });
});
