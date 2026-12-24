import { clockLabel, count, csvDateTime, csvStamp, exportFileName } from '../format';

describe('export format', () => {
  it('csvDateTime: local wall time to the minute', () => {
    expect(csvDateTime(new Date(2026, 0, 5, 7, 3, 59))).toBe('2026-01-05 07:03');
  });

  it('csvStamp: a local wall time as written, a UTC time in the phone’s zone (B-52), junk → empty', () => {
    expect(csvStamp('2026-12-23T09:30')).toBe('2026-12-23 09:30');
    expect(csvStamp('2026-12-23T09:30:15')).toBe('2026-12-23 09:30');
    expect(csvStamp('2026-12-23T09:30:15.123')).toBe('2026-12-23 09:30');
    const utc = '2026-12-23T02:30:00.000Z';
    expect(csvStamp(utc)).toBe(csvDateTime(new Date(utc)));
    expect(csvStamp('2026-12-23T09:30:00+07:00')).toBe(csvDateTime(new Date('2026-12-23T09:30:00+07:00')));
    expect(csvStamp('not a time')).toBe('');
    expect(csvStamp('')).toBe('');
    expect(csvStamp(null)).toBe('');
    expect(csvStamp(undefined)).toBe('');
  });

  it('clockLabel: 12-hour with AM / PM; anything else as it is', () => {
    expect(clockLabel('00:05')).toBe('12:05 AM');
    expect(clockLabel('09:30')).toBe('9:30 AM');
    expect(clockLabel('12:00')).toBe('12:00 PM');
    expect(clockLabel('23:59')).toBe('11:59 PM');
    expect(clockLabel('9h')).toBe('9h');
  });

  it('exportFileName: app + what + local time, never user text (B-49)', () => {
    expect(exportFileName('Starter-notes', 'pdf', new Date(2026, 11, 3, 9, 5))).toBe('Starter-notes-2026-12-03-0905.pdf');
  });

  it('count: thousands commas', () => {
    expect(count(0)).toBe('0');
    expect(count(999)).toBe('999');
    expect(count(2400)).toBe('2,400');
    expect(count(1234567)).toBe('1,234,567');
  });
});
