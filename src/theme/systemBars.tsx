import { requireOptionalNativeModule } from 'expo';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import type { Scheme } from './tokens';
import { useTheme, type ThemeMode } from './ThemeProvider';

/**
 * Android status-bar icons + navigation-bar buttons. expo-navigation-bar's setStyle only flips the legacy flag on
 * Android 11–14, which the system ignores once the window's appearance is "controlled" (A006 B-12), so the local module
 * `modules/system-bars` sets the platform appearance on the activity window and on every <Modal> window (Sheet,
 * Dialog). Re-applied on every change and when the app comes back to the foreground. No-op on iOS and in Jest.
 */
const native = requireOptionalNativeModule<{ setBarsLight(light: boolean): Promise<void>; setAppNightMode?(mode: ThemeMode): Promise<void> }>('StarterSystemBars');

/**
 * Settings › Appearance handed to Android 12+ as the app's own night mode: the system remembers it and draws the next
 * launch's splash in it (STARTER B-09: Dark app on a light phone opened on a light splash). `mode` null = the database is
 * not open yet — the stored choice is not known, so nothing is sent (sending "system" first would flip it twice).
 * iOS: the launch screen always follows the phone (no API) — the app's own screens follow the setting.
 */
export function useAppNightMode(mode: ThemeMode | null) {
  useEffect(() => {
    if (Platform.OS !== 'android' || !mode || !native?.setAppNightMode) return;
    native.setAppNightMode(mode).catch((e: unknown) => console.warn('[system-bars] night mode failed', e));
  }, [mode]);
}

export function useSystemBarsStyle(dark: boolean) {
  useEffect(() => {
    if (Platform.OS !== 'android' || !native) return;
    const apply = () => {
      native.setBarsLight(!dark).catch((e: unknown) => console.warn('[system-bars] set failed', e));
    };
    apply();
    // Activity recreation / returning from another app can reset the window's appearance.
    const id = setTimeout(apply, 300);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') apply();
    });
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [dark]);
}

// ---------------------------------------------------------------- forced bars (Trace, Lightbox)

/**
 * What a full-screen surface needs from the bars: 'dark' = a dark surface (light icons — Trace over the camera),
 * 'light' = a light surface (dark icons — the white Lightbox). The newest focused request wins.
 */
type Forced = { id: number; surface: Scheme };
let stack: Forced[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const top = (): Scheme | null => stack[stack.length - 1]?.surface ?? null;

/** Pushes a forced surface; returns the function that removes it. */
export function forceBars(surface: Scheme): () => void {
  const entry = { id: ++nextId, surface };
  stack = [...stack, entry];
  emit();
  return () => {
    stack = stack.filter((e) => e.id !== entry.id);
    emit();
  };
}

/** The forced surface now on top, or null (bars follow the theme). */
export function useForcedBars(): Scheme | null {
  return useSyncExternalStore(subscribe, top);
}

/**
 * While the screen that renders this is focused, the system bars suit a `surface` that ignores the theme:
 * `<ForcedSystemBars surface="dark" />` on S-06 Trace (camera, always dark), `surface="light"` on S-07 Lightbox (white).
 */
export function ForcedSystemBars({ surface }: { surface: Scheme }) {
  useFocusEffect(useCallback(() => forceBars(surface), [surface]));
  return null;
}

/**
 * Mounted once under the root ThemeProvider: status bar, Android navigation bar buttons (activity + Sheet / Dialog
 * windows) and the window colour follow the theme — or the forced surface of a focused Trace / Lightbox. The window
 * colour stops a white flash behind screen transitions and the keyboard.
 */
export function SystemBars() {
  const { dark, colors } = useTheme();
  const forced = useForcedBars();
  const darkBars = forced ? forced === 'dark' : dark;
  useSystemBarsStyle(darkBars);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, [colors.bg]);
  return <StatusBar style={darkBars ? 'light' : 'dark'} />;
}

/** Tests only. */
export function resetForcedBars(): void {
  stack = [];
  emit();
}
