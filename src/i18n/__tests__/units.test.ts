import { resources } from '../resources';
import { lengthOf, phoneHeight, rangeOf, sizeOf } from '../units';

/** As read: no-break spaces are spaces, word joiners nothing. */
const plain = (s: string) => s.replace(/ /g, ' ').replace(/⁠/g, '');

it('inches first, centimeters in brackets', () => {
  expect(plain(phoneHeight().shown)).toBe('10–14 in (25–35 cm)');
  expect(plain(sizeOf({ width: 421.8, height: 548.8 }).shown)).toBe('17 × 22 in (42 × 55 cm)');
  expect(plain(sizeOf({ width: 410, height: 584 }).shown)).toBe('16 × 23 in (41 × 58 cm)');
  expect(plain(lengthOf(300).shown)).toBe('12 in (30 cm)');
});

it('below one inch: the eighths of a ruler, and millimeters', () => {
  expect([3, 6.4, 10, 12.7, 16, 19].map((mm) => plain(lengthOf(mm).us))).toEqual(['1/8 in', '1/4 in', '3/8 in', '1/2 in', '5/8 in', '3/4 in']);
  expect(plain(lengthOf(10).shown)).toBe('3/8 in (10 mm)');
  expect(plain(lengthOf(25).shown)).toBe('1 in (3 cm)');
});

it('read aloud: whole words, "to" and "by" for the signs', () => {
  expect(phoneHeight().spoken).toBe('10 to 14 inches (25 to 35 centimeters)');
  expect(sizeOf({ width: 421.8, height: 548.8 }).spoken).toBe('17 by 22 inches (42 by 55 centimeters)');
  expect([lengthOf(10).spoken, lengthOf(25).spoken]).toEqual(['3/8 inch (10 millimeters)', '1 inch (3 centimeters)']);
});

it('a line can only break before the bracket', () => {
  for (const m of [phoneHeight(), rangeOf(5, 10), sizeOf({ width: 410, height: 584 }), lengthOf(10)]) {
    expect(m.shown.split(' ')).toEqual([m.us, `(${m.metric})`]);
    expect(m.shown).not.toMatch(/[^⁠]–|–[^⁠]/);
  }
});

it('no text writes a length by hand', () => {
  const texts = (o: unknown, at: string): [string, string][] => (typeof o === 'string' ? [[at, o]] : Object.entries(o as object).flatMap(([k, v]) => texts(v, `${at}.${k}`)));
  const all = Object.entries(resources.en).flatMap(([ns, o]) => texts(o, ns));
  expect(all.filter(([at, s]) => !at.startsWith('common.unit.') && /[\d}]\s?(cm|mm|in|inch(es)?|centimeters?|millimeters?)\b(?! \w)/.test(s)).map(([at]) => at)).toEqual([]);
});
