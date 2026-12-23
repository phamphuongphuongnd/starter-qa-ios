import { androidDp, roomyLineHeight } from '../lineRoom';
import { type } from '../tokens';

describe('line height on Android 14+ (non-linear text size)', () => {
  it('knows what the phone draws (measured on API 37)', () => {
    // sp, text size, line height in dp read from the screen (to one pixel)
    for (const [sp, scale, dp] of [
      [36, 2, 43.4],
      [30, 2, 38.1],
      [26, 2, 36.9],
      [22, 2, 35],
      [14, 2, 26.3],
      [30, 1.5, 30.1],
      [26, 1.3, 27.8],
    ] as const)
      expect(Math.abs(androidDp(sp, scale) - dp)).toBeLessThan(0.45);
  });

  it('keeps room for g, y, p in every text style at every size', () => {
    for (const s of Object.values(type))
      for (const scale of [1.1, 1.15, 1.3, 1.5, 1.7, 1.8, 2]) {
        const lh = roomyLineHeight(s.fontSize, s.lineHeight, scale, 2, 'table');
        const ratio = androidDp(lh, scale) / androidDp(s.fontSize, scale);
        expect(ratio).toBeGreaterThanOrEqual(Math.min(1.3, s.lineHeight / s.fontSize) - 0.001);
        expect(lh).toBeGreaterThanOrEqual(s.lineHeight);
      }
  });

  it('capped text (maxFontSizeMultiplier) keeps the ratio of the design: the line is not capped by React Native', () => {
    for (const [size, lh, cap] of [[21, 28, 1.5], [13, 16, 1.3], [11, 14, 1]] as const) {
      expect(androidDp(roomyLineHeight(size, lh, 2, cap, 'table'), 2) / (size * cap)).toBeCloseTo(lh / size, 1);
      expect((roomyLineHeight(size, lh, 2, cap, 'linear') * 2) / (size * cap)).toBeCloseTo(lh / size, 1);
    }
  });

  it('changes nothing at 100 %, on iOS, and on older Android when the text is not capped', () => {
    expect(roomyLineHeight(24, 30, 1, 2, 'table')).toBe(30);
    expect(roomyLineHeight(24, 30, 2, 2, 'own')).toBe(30);
    expect(roomyLineHeight(24, 30, 2, 2, 'linear')).toBe(30);
  });
});
