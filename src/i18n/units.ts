/**
 * The one place that writes a length on screen: inches first, centimeters in brackets, for everybody whatever the paper
 * (Phương, 2026-12-16): "10–14 in (25–35 cm)" · "17 × 22 in (42 × 55 cm)" · "3/8 in (10 mm)". Lengths are kept in mm.
 * A number never leaves its unit at the end of a line. Screen readers get `spoken`: "10 to 14 inches (25 to 35 centimeters)".
 */
import { t } from './index';

export interface Measure {
  /** "10–14 in" */
  us: string;
  /** "25–35 cm" */
  metric: string;
  /** "10–14 in (25–35 cm)" */
  shown: string;
  spoken: string;
}

const MM_PER_INCH = 25.4;

/** Whole inches; below one inch the nearest eighth, as on a ruler: 10 mm → "3/8". */
function inches(mm: number): string {
  const eighths = Math.max(1, Math.round((mm / MM_PER_INCH) * 8));
  if (eighths >= 8) return String(Math.round(mm / MM_PER_INCH));
  const by = eighths % 4 === 0 ? 4 : eighths % 2 === 0 ? 2 : 1;
  return `${eighths / by}/${8 / by}`;
}

/** Keeps the line from breaking inside: no-break spaces, word joiners around the dash. */
const whole = (s: string) => s.replace(/ /g, ' ').replace(/–/g, '⁠–⁠');

type Join = 'one' | 'range' | 'size';

function measure(mm: readonly number[], join: Join): Measure {
  const inch = mm.map(inches);
  const small = Math.max(...mm) < 20;
  const metric = mm.map((v) => String(Math.round(small ? v : v / 10)));
  const unit = small ? 'mm' : 'cm';
  const put = ([a, b]: string[], how: 'shown' | 'spoken') => (join === 'one' ? a! : how === 'shown' ? t(`common:unit.shown.${join}`, { a: a!, b: b! }) : t(`common:unit.spoken.${join}`, { a: a!, b: b! }));
  const one = (values: string[]) => join === 'one' && (values[0] === '1' || values[0]!.includes('/'));
  const us = whole(t('common:unit.shown.in', { value: put(inch, 'shown') }));
  const si = whole(t(`common:unit.shown.${unit}`, { value: put(metric, 'shown') }));
  const spokenUs = t(one(inch) ? 'common:unit.spoken.inch' : 'common:unit.spoken.inches', { value: put(inch, 'spoken') });
  const spokenSi = t(`common:unit.spoken.${unit}`, { value: put(metric, 'spoken') });
  return { us, metric: si, shown: t('common:unit.both', { us, metric: si }), spoken: t('common:unit.both', { us: spokenUs, metric: spokenSi }) };
}

export const lengthOf = (mm: number): Measure => measure([mm], 'one');
export const rangeOf = (fromMm: number, toMm: number): Measure => measure([fromMm, toMm], 'range');
export const sizeOf = (mm: { width: number; height: number }): Measure => measure([mm.width, mm.height], 'size');

/** How high the phone stands over the paper (S-01, S-21). */
export const phoneHeight = (): Measure => rangeOf(250, 350);
