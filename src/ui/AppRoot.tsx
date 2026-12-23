import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  FIRST_CONTENT_FALLBACK_MS,
  hideSplash,
  relayoutStyle,
  SPLASH_MAX_MS,
  SystemBars,
  ThemeProvider,
  useAppFonts,
  useAppNightMode,
  useFontScaleRelayout,
  useRelayoutEpoch,
  useTheme,
  type ThemeMode,
} from '@/theme';

import { ToastHost } from './Toast';

/**
 * Theme root for app/_layout.tsx: theme (`mode`: Settings › Appearance, the phone's until the database is open), system bars, fonts, splash, toast host. Children render once the
 * fonts are loaded AND `ready` (database migrations done); the native splash hides when the first screen calls `firstContentShown()`, else
 * FIRST_CONTENT_FALLBACK_MS after they mount — and after SPLASH_MAX_MS whatever happens, never a stuck splash.
 */
export function AppRoot({ ready, mode = 'system', children }: { ready: boolean; mode?: ThemeMode; children: ReactNode }) {
  // Only once the stored choice is read (`ready`): before that `mode` is the default "system" (B-09).
  useAppNightMode(ready ? mode : null);
  // The text size changed while the app is open: lay the open screens out again with it (STARTER BB-93).
  useFontScaleRelayout();
  return (
    <ThemeProvider mode={mode}>
      <SystemBars />
      <Gate ready={ready}>{children}</Gate>
    </ThemeProvider>
  );
}

function Gate({ ready, children }: { ready: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  const fonts = useAppFonts();
  const show = ready && fonts;
  const epoch = useRelayoutEpoch();
  useEffect(() => {
    const id = setTimeout(hideSplash, SPLASH_MAX_MS);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!show) return;
    const id = setTimeout(hideSplash, FIRST_CONTENT_FALLBACK_MS);
    return () => clearTimeout(id);
  }, [show]);
  return (
    <View style={[styles.root, { backgroundColor: colors.bg }, relayoutStyle(epoch)]} testID="app-root">
      {show ? children : null}
      {show ? <ToastHost /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
