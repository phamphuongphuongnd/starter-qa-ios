/**
 * Text size rules (product.md §5.0: text up to 200 % without breaking). Layout decisions use (width, fontScale) — or,
 * for the Segmented control, the labels' measured widths. Pure, for tests.
 */

/** Text grows with the phone's setting up to 200 %, never past it (Txt sets `maxFontSizeMultiplier`). */
export const MAX_FONT_SCALE = 2;

/** Android reports 1.3 as 1.2999999 (A008 B-69): compare scales with a small tolerance. */
export const atLeastScale = (fontScale: number, min: number) => fontScale >= min - 0.005;

/** A window this wide is a tablet: side rail instead of the tab bar, 3–4 column grids, tool column on Trace. */
export const TABLET_WIDTH = 600;
export const isTabletWidth = (width: number) => width >= TABLET_WIDTH;

/** Design grids: 2 columns on a phone, 3 from 600 dp, 4 from 840 dp; one column on a phone from 160 % text. */
export const ONE_COLUMN_SCALE = 1.6;
export function gridColumns(width: number, fontScale: number): number {
  const big = atLeastScale(fontScale, ONE_COLUMN_SCALE);
  if (width >= 840) return big ? 3 : 4;
  if (width >= TABLET_WIDTH) return big ? 2 : 3;
  return big ? 1 : 2;
}

/** Two cells side by side (dialog buttons): the width a cell asks for before wrapping grows with the text size. */
export function cellBasis(fontScale: number, base = 120): number {
  return Math.round(base * Math.max(1, fontScale));
}

/** Rows with a value or a button on the right: from 150 % it goes under the texts, which then get the whole width. */
export function valueRowStacked(fontScale: number): boolean {
  return atLeastScale(fontScale, 1.5);
}

/**
 * Segmented control, first guess: 'row' when every option has room for its label, else 'stack' (one option per row).
 * `width` is the control's own room; `longest` the number of letters of the longest label (≈ 0.58 em each at 14 px, +
 * 20 dp padding). Only until the labels are measured (`segmentedLayoutMeasured`): letters differ too much in width —
 * "Photos & videos 4,984" is ~165 dp at 100 %, the guess said 190 (A005-B119).
 */
export type SegmentedLayout = 'row' | 'stack';
export function segmentedLayout(width: number, fontScale: number, count: number, longest = 8): SegmentedLayout {
  if (count < 2) return 'row';
  const scale = Math.min(MAX_FONT_SCALE, Math.max(1, fontScale));
  const need = longest * 14 * 0.58 * scale + 20;
  return (width - 4 * (count + 1)) / count < need ? 'stack' : 'row';
}

/** Around a segment's label: the pill's padding (2 × 8 dp) + 2 dp so a label that just fits is not cut by rounding. */
export const SEGMENT_PAD = 18;
/** An icon before a segment's label: 18 dp + the 6 dp gap. */
export const SEGMENT_ICON = 24;

/**
 * Segmented control from what the labels really take (A005-B119): `needs` = each label's drawn one-line width at the
 * current text size (+ SEGMENT_ICON with an icon). 'row' when the widest fits its equal share of `width` (less the
 * track's 2 × 4 dp padding), else 'stack' — at 200 % too, when it really does not fit.
 */
export function segmentedLayoutMeasured(width: number, needs: readonly number[]): SegmentedLayout {
  if (needs.length < 2) return 'row';
  const share = (width - 8) / needs.length;
  return Math.max(...needs) + SEGMENT_PAD > share ? 'stack' : 'row';
}
