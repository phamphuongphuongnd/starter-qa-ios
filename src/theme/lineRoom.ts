import { Platform } from 'react-native';

/**
 * Android 14+ grows big text less than small text ("non-linear font scaling"), and it treats a line height as if it were
 * a font size: at 200 % a 24 sp title becomes 36 but its 30 sp line only 38, so the tails of g, y, p are cut off (seen on
 * API 37). `roomyLineHeight` gives the line height to ask for, so that the drawn line keeps its room.
 */

/** AOSP FontScaleConverterFactory: sizes in sp and what they become (dp) at each text size. */
const SP = [8, 10, 12, 14, 18, 20, 24, 30, 100];
const TABLES: [scale: number, dp: number[]][] = [
  [1, SP],
  [1.15, [9.2, 11.5, 13.8, 16.4, 19.8, 21.8, 25.2, 30, 100]],
  [1.3, [10.4, 13, 15.6, 18.8, 21.6, 23.6, 26.4, 30, 100]],
  [1.5, [12, 15, 18, 22, 24, 26, 28, 30, 100]],
  [1.8, [14.4, 18, 21.6, 24.4, 27.6, 30.8, 32.8, 34.8, 100]],
  [2, [16, 20, 24, 26, 30, 34, 36, 38, 100]],
];

const between = (x: number, x0: number, x1: number, y0: number, y1: number) => y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);

/** y at x on the line through the points (xs, ys); in proportion below the first point, unchanged slope above the last. */
function along(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]!) return (x * ys[0]!) / xs[0]!;
  const i = Math.min(xs.length - 1, Math.max(1, xs.findIndex((v) => v >= x) === -1 ? xs.length - 1 : xs.findIndex((v) => v >= x)));
  return between(x, xs[i - 1]!, xs[i]!, ys[i - 1]!, ys[i]!);
}

function tableFor(fontScale: number): number[] {
  const s = Math.min(2, Math.max(1, fontScale));
  const i = Math.max(1, TABLES.findIndex(([k]) => k >= s - 0.001));
  const [s0, a] = TABLES[i - 1]!;
  const [s1, b] = TABLES[i]!;
  return a.map((v, k) => between(s, s0, s1, v, b[k]!));
}

/** What Android 14+ draws for `sp` at this text size. */
export const androidDp = (sp: number, fontScale: number) => along(sp, SP, tableFor(fontScale));

/** M PLUS Rounded needs 1.22 for its tails; 1.3 is what the titles have in the mockup. */
const ROOM = 1.3;

/** How the phone turns a line height into dp: as is (iOS), times the text size (Android up to 13), or by the table (14+). */
export type LineScaling = 'own' | 'linear' | 'table';
const PHONE: LineScaling = Platform.OS !== 'android' ? 'own' : Number(Platform.Version) >= 34 ? 'table' : 'linear';

/**
 * The `lineHeight` to give React Native so that the line drawn fits the text drawn:
 * - more than the design's when Android 14+ would draw it tighter than the design's ratio (at most 1.3);
 * - less when the text is capped by `maxScale` (maxFontSizeMultiplier): on Android React Native caps the size of the
 *   letters but not the line (TextAttributeProps.kt, 0.88), which leaves capped text with wide gaps.
 */
export function roomyLineHeight(fontSize: number, lineHeight: number, fontScale: number, maxScale = 2, phone = PHONE): number {
  if (phone === 'own' || fontScale <= 1.03) return lineHeight;
  const table = phone === 'table' ? tableFor(fontScale) : SP.map((v) => v * fontScale);
  const letters = along(fontSize, SP, table);
  const cap = fontSize * maxScale;
  const ratio = lineHeight / fontSize;
  if (letters > cap + 0.01) return Math.ceil(along(cap * ratio, table, SP) * 10) / 10;
  const want = letters * Math.min(ROOM, ratio);
  return along(lineHeight, SP, table) >= want ? lineHeight : Math.ceil(along(want, table, SP) * 10) / 10;
}
