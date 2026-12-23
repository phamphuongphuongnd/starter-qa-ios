/** @jest-environment node */
/** White-box: both sides of every branch in src/domain/*.ts. */
import { addDays, daysBetween, isIsoDate, localDate, localIso, monthOf } from '../dates';
import { firstErrorField, validateNote } from '../notes';
import { withZone } from '../testing/zonedDate';

describe('dates isIsoDate', () => {
  it.each([
    ['not a string', 20261215],
    ['null', null],
    ['no zero padding', '2026-1-5'],
    ['time attached', '2026-12-15T00:00'],
    ['a day that does not exist', '2027-02-29'],
    ['month 13', '2026-13-01'],
  ])('L17 / L20 false: %s', (_why, v) => expect(isIsoDate(v)).toBe(false));

  it.each([['2026-12-15'], ['2028-02-29']])('true: %s', (v) => expect(isIsoDate(v)).toBe(true));
});

describe('dates arithmetic', () => {
  it('daysBetween both signs, across a month and a leap day; addDays back and forth; monthOf', () => {
    expect([daysBetween('2028-02-28', '2028-03-01'), daysBetween('2026-12-15', '2026-12-01')]).toEqual([2, -14]);
    expect([addDays('2028-02-28', 1), addDays('2026-01-01', -1)]).toEqual(['2028-02-29', '2025-12-31']);
    expect(monthOf('2026-12-15')).toBe('2026-12');
  });
});

describe('dates localIso — the offset sign (L44)', () => {
  const at = Date.UTC(2026, 11, 8, 2, 30, 0, 5);

  it('east of UTC (and UTC itself) → "+"', () => {
    expect(withZone('Asia/Ho_Chi_Minh', () => localIso(new Date()), { now: at })).toBe('2026-12-08T09:30:00.005+07:00');
    expect(withZone('UTC', () => localIso(new Date()), { now: at })).toBe('2026-12-08T02:30:00.005+00:00');
  });

  it('west of UTC → "-" (and the local day is the day before)', () => {
    expect(withZone('America/New_York', () => localIso(new Date()), { now: at })).toBe('2026-12-07T21:30:00.005-05:00');
    expect(withZone('America/St_Johns', () => localDate(new Date()), { now: at })).toBe('2026-12-07');
    expect(withZone('America/St_Johns', () => localIso(new Date()), { now: at })).toBe('2026-12-07T23:00:00.005-03:30');
  });
});

describe('notes firstErrorField (L93)', () => {
  it('no error → null', () => expect(firstErrorField([])).toBeNull());

  it('errors → the first in form order', () => {
    const errors = validateNote({ title: '', body: '', amount: 'x', date: '2026-12-15' }, '2026-12-15');
    expect(errors.map((e) => e.field)).toEqual(['title', 'amount']);
    expect(firstErrorField(errors)).toBe('title');
  });
});
