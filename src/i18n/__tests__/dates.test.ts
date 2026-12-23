import { calendarTitle, dayLabel, MONTHS, monthLabel } from '../dates';

it('days: month first, no leading zero, the year after a comma', () => {
  expect(dayLabel('2026-12-16')).toBe('Dec 16, 2026');
  expect(dayLabel('2026-09-01')).toBe('Sep 1, 2026');
});

it('an ISO time keeps its own day, whatever the zone of the phone', () => {
  expect(dayLabel('2026-12-03T00:30:00.000+14:00')).toBe('Dec 3, 2026');
  expect(dayLabel('2026-12-03T23:30:00.000-11:00')).toBe('Dec 3, 2026');
});

it('not a day: shown as it is, never a crash', () => {
  expect([dayLabel(null), dayLabel(undefined), dayLabel('soon'), dayLabel('2026-13-01')]).toEqual(['', '', 'soon', '2026-13-01']);
  expect([monthLabel('bad'), monthLabel('2026-00')]).toEqual(['bad', '2026-00']);
});

it('months', () => {
  expect(monthLabel('2026-12')).toBe('December 2026');
  expect(calendarTitle(2027, 9)).toBe('October 2027');
  expect(MONTHS.map((_, i) => calendarTitle(2026, i).split(' ')[0])).toEqual(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
});
