import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import { fixed, palettes, radius, shadows, size, space, type, type Palette, type Scheme, type Shadows } from './tokens';

export interface Theme {
  scheme: Scheme;
  dark: boolean;
  /** Colours of this theme (follow the phone). */
  colors: Palette;
  /** Trace / Lightbox colours — the same in both themes. */
  fixed: typeof fixed;
  shadows: Shadows;
  type: typeof type;
  space: typeof space;
  radius: typeof radius;
  size: typeof size;
}

const themeFor = (scheme: Scheme): Theme => ({ scheme, dark: scheme === 'dark', colors: palettes[scheme], fixed, shadows: shadows[scheme], type, space, radius, size });
export const THEMES: Record<Scheme, Theme> = { light: themeFor('light'), dark: themeFor('dark') };

/** 'system' follows the phone; Settings › Appearance can force one (src/theme/preference.ts). */
export type ThemeMode = 'system' | Scheme;

export function resolveScheme(mode: ThemeMode, system: string | null | undefined): Scheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return system === 'dark' ? 'dark' : 'light';
}

const ThemeCtx = createContext<Theme | null>(null);

/**
 * Light / dark from the phone. Nest one with `mode` to force a subtree: S-08 Practice is always `light`; the step list,
 * the "⋯" menu and the dialogs of S-06 Trace are `dark` (they sit on the camera).
 */
export function ThemeProvider({ mode = 'system', children }: { mode?: ThemeMode; children: ReactNode }) {
  const scheme = resolveScheme(mode, useColorScheme());
  const value = useMemo(() => THEMES[scheme], [scheme]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

/** Current theme. Only the context — no `useColorScheme()` per component (A010 perf3). */
export function useTheme(): Theme {
  return useContext(ThemeCtx) ?? THEMES[Appearance.getColorScheme() === 'dark' ? 'dark' : 'light'];
}

/** '#FF4F9A' + 0.12 → 'rgba(255,79,154,0.12)'. Anything not #rrggbb comes back unchanged. */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return hex;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
