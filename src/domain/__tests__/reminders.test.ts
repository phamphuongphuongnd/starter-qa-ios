/** "Remind me" rules (STARTER demo of the notifications block): stored local wall time, form start values, errors. */
import { cleanReminder, isLocalDateTime, localDateTime, parseTime, reminderDate, reminderDraftOf, validateReminder } from '../reminders';

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0);

describe('stored value', () => {
  it('localDateTime: the phone\'s wall time to the minute', () => {
    expect(localDateTime(at(2026, 12, 4, 9, 5))).toBe('2026-12-04T09:05');
  });

  it('isLocalDateTime: a real local minute only', () => {
    expect(isLocalDateTime('2026-12-24T09:30')).toBe(true);
    expect(isLocalDateTime('2026-12-24T23:59')).toBe(true);
    for (const bad of ['2026-02-30T09:00', '2026-12-24T24:00', '2026-12-24T09:60', '2026-12-24 09:30', '2026-12-24T9:30', '', null, 5]) expect(isLocalDateTime(bad)).toBe(false);
  });

  it('reminderDate: local Date, null for anything else', () => {
    expect(reminderDate('2026-12-24T18:30')).toEqual(at(2026, 12, 24, 18, 30));
    expect(reminderDate(null)).toBeNull();
    expect(reminderDate(undefined)).toBeNull();
    expect(reminderDate('tomorrow')).toBeNull();
  });

  it('parseTime: H:MM / HH:MM → HH:MM; anything else null', () => {
    expect(parseTime('9:05')).toBe('09:05');
    expect(parseTime(' 18:30 ')).toBe('18:30');
    expect(parseTime('00:00')).toBe('00:00');
    for (const bad of ['9', '24:00', '9:5', '9.05', '12:60', '']) expect(parseTime(bad)).toBeNull();
  });
});

describe('reminderDraftOf', () => {
  const now = at(2026, 12, 23, 14, 20);

  it('a reminder still ahead shows on, as stored', () => {
    expect(reminderDraftOf('2026-12-24T09:30', now)).toEqual({ on: true, date: '2026-12-24', time: '09:30' });
  });

  it('none, unreadable or already past (it rang) → off, the next full hour pre-filled', () => {
    for (const stored of [null, undefined, 'junk', '2026-12-23T14:20', '2026-12-01T09:00']) {
      expect(reminderDraftOf(stored, now)).toEqual({ on: false, date: '2026-12-23', time: '15:00' });
    }
  });

  it('after 23:00 the next full hour is tomorrow', () => {
    expect(reminderDraftOf(null, at(2026, 12, 31, 23, 10))).toEqual({ on: false, date: '2027-01-01', time: '00:00' });
  });
});

describe('validateReminder', () => {
  const now = at(2026, 12, 23, 14, 20);
  const r = (date: string, time: string, on = true) => ({ on, date, time });

  it('off → no error whatever is in the fields', () => {
    expect(validateReminder(r('', '', false), now)).toEqual([]);
  });

  it('later today / another day → no error', () => {
    expect(validateReminder(r('2026-12-23', '14:21'), now)).toEqual([]);
    expect(validateReminder(r('2026-12-24', '08:00'), now)).toEqual([]);
  });

  it('empty fields → required, date before time', () => {
    expect(validateReminder(r('', ''), now)).toEqual([
      { field: 'remindDate', code: 'required' },
      { field: 'remindTime', code: 'required' },
    ]);
  });

  it('unreadable values → invalid', () => {
    expect(validateReminder(r('2026-02-30', '25:00'), now)).toEqual([
      { field: 'remindDate', code: 'invalid' },
      { field: 'remindTime', code: 'invalid' },
    ]);
  });

  it('a day before today → past on the date; this minute or earlier today → past on the time', () => {
    expect(validateReminder(r('2026-12-22', '18:00'), now)).toEqual([{ field: 'remindDate', code: 'past' }]);
    expect(validateReminder(r('2026-12-23', '14:20'), now)).toEqual([{ field: 'remindTime', code: 'past' }]);
    expect(validateReminder(r('2026-12-23', '09:00'), now)).toEqual([{ field: 'remindTime', code: 'past' }]);
  });

  it('cleanReminder: stored form, null when off', () => {
    expect(cleanReminder(r(' 2026-12-24 ', '9:05'))).toBe('2026-12-24T09:05');
    expect(cleanReminder(r('2026-12-24', '09:05', false))).toBeNull();
  });
});
