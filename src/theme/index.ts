/**
 * Starter theme: generated tokens (tokens.gen.ts — the look came from A003's mockup, src/ui/README.md), light / dark from
 * the phone, static fonts, text-size rules, system bars, splash. A screen that must ignore the theme (a camera view, a
 * full-screen photo) uses `fixed`, `ForcedSystemBars` and `<ThemeProvider mode>`.
 */
export { THEMES, ThemeProvider, resolveScheme, useTheme, withAlpha } from './ThemeProvider';
export type { Theme, ThemeMode } from './ThemeProvider';
export { FONT_FAMILY, LINE_COLORS, dangerGround, fixed, font, levelColor, lineColorHex, palettes, radius, shadows, size, space, type } from './tokens';
export type { ColorKey, FontWeight, LineColor, Palette, Scheme, Shadows, TypeKey } from './tokens';
export { contrastRatio, luminance } from './contrast';
export { roomyLineHeight } from './lineRoom';
export { MAX_FONT_SCALE, ONE_COLUMN_SCALE, TABLET_WIDTH, atLeastScale, cellBasis, gridColumns, isTabletWidth, SEGMENT_ICON, SEGMENT_PAD, segmentedLayout, segmentedLayoutMeasured, valueRowStacked } from './textScale';
export type { SegmentedLayout } from './textScale';
export { ForcedSystemBars, SystemBars, forceBars, useAppNightMode, useForcedBars, useSystemBarsStyle } from './systemBars';
export { FONT_ASSETS, useAppFonts } from './fonts';
export { RELAYOUT_DELAYS_MS, relayoutStyle, requestRelayout, useFontScaleRelayout, useRelayoutEpoch } from './fontScaleRelayout';
export { FIRST_CONTENT_FALLBACK_MS, SPLASH_MAX_MS, firstContentShown, hideSplash, keepSplash } from './splash';
