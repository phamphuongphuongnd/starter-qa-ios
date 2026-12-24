import type { TextStyle } from 'react-native';

import * as gen from './tokens.gen';

/**
 * Design tokens of the starter (generated from A003's mockup). Values come from `tokens.gen.ts` (generated from the design system's
 * tokens.json, see assets/build/tokens.mjs); this file only types them. Screens read colours through `useTheme()`,
 * never a literal.
 */
export type Scheme = 'light' | 'dark';

export type ColorKey = keyof typeof gen.palettes.light;
/** One theme's colours: `colors.bg` (screen), `colors.surface` (cards, sheets), `colors.paper` (under a design)… */
export type Palette = Record<ColorKey, string>;
export const palettes: Record<Scheme, Palette> = gen.palettes;

/**
 * Colours that never change with the theme: the Trace screen over the camera, the Lightbox (always white) and the four
 * overlay line colours of product.md §3.4.
 */
export const fixed = {
  glass: gen.palettes.light.glass,
  glassStrong: gen.palettes.light.glassStrong,
  onGlass: gen.palettes.light.onGlass,
  /**
   * Glass for a control that lies straight on white paper or the Lightbox, with no CameraScrim under it (opacity slider,
   * padlock): 40 % black there gives white icons only 2.8 : 1 (DOI-CHIEU #2).
   */
  glassOnPaper: 'rgba(0,0,0,0.56)',
  /** glassStrong without its 72 %: the CameraScrim fades it in. */
  cameraShade: 'rgb(10,9,18)',
  /** Ink on a white control over the camera (selected dock button, coach mark). */
  glassInk: gen.palettes.light.ink,
  lightboxBg: '#FFFFFF',
} as const;

/** Ground of a red button with its `onDanger` label: `danger` is too light for white text (3.9 : 1) in the light theme. */
export const dangerGround = (scheme: Scheme): string => (scheme === 'light' ? gen.palettes.light.dangerInk : gen.palettes.dark.danger);

/** product.md §3.4: the four overlay line colours, in palette order. */
export const LINE_COLORS = ['black', 'white', 'pink', 'blue'] as const;
export type LineColor = (typeof LINE_COLORS)[number];
const LINE_HEX: Record<LineColor, string> = {
  black: gen.palettes.light.lineBlack,
  white: gen.palettes.light.lineWhite,
  pink: gen.palettes.light.linePink,
  blue: gen.palettes.light.lineBlue,
};
export const lineColorHex = (c: LineColor): string => LINE_HEX[c];

/** Colour token of a level (1 Doodle … 5 Master): dots, path segments, badges. */
const LEVEL_KEYS = ['level1', 'level2', 'level3', 'level4', 'level5'] as const satisfies readonly ColorKey[];
export const levelColor = (level: 1 | 2 | 3 | 4 | 5): ColorKey => LEVEL_KEYS[level - 1]!;

// ---------------------------------------------------------------- type

/**
 * Static font files in assets/fonts. A file is its own family on both platforms — `fontFamily: 'NunitoSans-Bold'`,
 * never `fontWeight` (Android ignores weights of a custom family).
 */
export const FONT_FAMILY = {
  display: 'MPLUSRounded1c-ExtraBold',
  displayBold: 'MPLUSRounded1c-Bold',
  400: 'NunitoSans-Regular',
  600: 'NunitoSans-SemiBold',
  700: 'NunitoSans-Bold',
  800: 'NunitoSans-ExtraBold',
} as const;
export type FontWeight = 400 | 600 | 700 | 800;

export type TypeKey = keyof typeof gen.type;
export const type: Record<TypeKey, TextStyle & { fontFamily: string; fontSize: number; lineHeight: number }> = gen.type;

/** One-off text style in the body family: `font(700, 13, 18)`. */
export const font = (weight: FontWeight, fontSize: number, lineHeight: number) => ({ fontFamily: FONT_FAMILY[weight], fontSize, lineHeight });

// ---------------------------------------------------------------- space, radius, size, shadow

/** space[1|2|3|4|5|6|8] — 4 · 8 · 12 · 16 (screen edge) · 20 · 24 · 32. */
export const space = gen.space;
/** radius.xs 6 · sm 10 · md 12 · card 16 · lg 24 (dialogs) · sheet 28 · pill 999. */
export const radius = gen.radius;
/** size.tapMin 48 · appBar 56 · tabBar 72 · icon 24 · shutter 76. */
export const size = gen.size;

export type Shadows = Record<keyof typeof gen.shadows.light, string>;
/** CSS strings for React Native's `boxShadow`. */
export const shadows: Record<Scheme, Shadows> = gen.shadows;
