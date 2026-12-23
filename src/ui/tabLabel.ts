/**
 * Tab label size (A009 B-08, B-30). Pure, unit-tested — no React Native imports.
 *
 * Labels follow the phone's text size up to ×1.8 (the mockup's 200 % frames draw 11 → 20 px) and are never cut. The
 * size is chosen from the REAL room a label has and the REAL width of the widest label, measured on the device by a
 * hidden Text (TabBar.tsx `TabLabelProbe`); until then the estimate below. All labels use one size, drawn with
 * allowFontScaling off (the size already includes the phone's scale); each tab keeps its full name as its
 * accessibility label.
 */
export const TAB_LABEL_BASE = 11;
export const TAB_LABEL_MAX_SCALE = 1.8;
/** Room lost around a label inside one tab: padding 2 + 2, rounding 3. */
export const TAB_LABEL_SIDE = 7;
/** Never smaller than this (the icons + accessibility labels still carry the tab). */
export const TAB_LABEL_MIN = 9;
/** Estimate before the device measured: 0.72 em per character (Nunito Sans ExtraBold ≤ 0.62 + 0.04 letter spacing). */
const CHAR_EM = 0.72;

export interface TabLabelFont {
  fontSize: number;
  lineHeight: number;
}

/** Widest label at 11 px before the device measured it. */
export function estimateWidestAtBase(labels: readonly string[]): number {
  return Math.max(1, ...labels.map((l) => l.length)) * CHAR_EM * TAB_LABEL_BASE;
}

/** Font of the tab labels for tabs `tabWidth` wide. `widestAtBase` = width of the widest label drawn at 11 px. */
export function tabLabelFont(tabWidth: number, fontScale: number, widestAtBase: number): TabLabelFont {
  const wanted = TAB_LABEL_BASE * Math.min(Math.max(fontScale, 1), TAB_LABEL_MAX_SCALE);
  const room = Math.max(0, tabWidth - TAB_LABEL_SIDE);
  const fits = (TAB_LABEL_BASE * room) / Math.max(widestAtBase, 1);
  const fontSize = Math.max(TAB_LABEL_MIN, Math.floor(Math.min(wanted, fits) * 10) / 10);
  return { fontSize, lineHeight: Math.round(fontSize * 1.27) };
}

/** Bar height without the bottom inset: `base` with the 14 px label line, taller with a taller label line. */
export function tabBarHeight(lineHeight: number, base: number): number {
  return base + Math.max(0, lineHeight - 14);
}
