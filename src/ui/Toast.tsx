import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

import { font, THEMES, useForcedBars, useTheme } from '@/theme';

import { Icon, type IconName } from './icons/Icon';
import { IS_IOS } from './platform';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';

export interface ToastOptions {
  message: string;
  /** success = mint ✓ · info = cherry, for hints and "Added to Favorites" (pass `icon`) · error = red. */
  tone?: 'success' | 'info' | 'error';
  icon?: IconName;
  /** One action ("Settings" on "Can't save to Photos…", "Undo"). */
  action?: { label: string; onPress: () => void };
  /** ms; default 2000 (product.md §5.0), 4000 with an action, longer with a screen reader. */
  duration?: number;
}

// ---------------------------------------------------------------- store

type ToastState = (ToastOptions & { id: number }) | null;
let toast: ToastState = null;
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let offsets: { id: number; px: number }[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Short message at the bottom; replaces the one showing. `showToast({ message: t('…'), tone: 'info', icon: 'heartf' })`. */
export function showToast(options: ToastOptions): void {
  const id = ++nextId;
  toast = { ...options, id };
  clearTimeout(timer);
  emit();
  AccessibilityInfo.announceForAccessibility(options.action ? `${options.message}. ${options.action.label}` : options.message);
  const base = options.duration ?? (options.action ? 4000 : 2000);
  const leave = (ms: number) => {
    if (toast?.id === id) timer = setTimeout(() => toast?.id === id && hideToast(), ms);
  };
  AccessibilityInfo.isScreenReaderEnabled().then(
    (on) => leave(on ? Math.max(base * 2, 6000) : base),
    () => leave(base),
  );
}

export function hideToast(): void {
  clearTimeout(timer);
  toast = null;
  emit();
}

/** Keeps toasts `px` above the bottom safe area until the returned function runs; the newest request wins. */
export function liftToast(px: number): () => void {
  const entry = { id: ++nextId, px };
  offsets = [...offsets, entry];
  emit();
  return () => {
    offsets = offsets.filter((o) => o.id !== entry.id);
    emit();
  };
}

/**
 * While this screen is focused, toasts sit `px` above the bottom safe area, so they never cover its buttons: pass the
 * height of the footer / dock / shutter row + 12. The tabs layout does it for the tab bar.
 */
export function useToastOffset(px: number) {
  useFocusEffect(useCallback(() => liftToast(px), [px]));
}

// ---------------------------------------------------------------- view

/** The toast card: the ink of the theme as ground, the other theme's colours on it. Over Trace it is always the light one. */
export function ToastCard({ message, tone = 'success', icon, action, onDismiss, style }: ToastOptions & { onDismiss?: () => void; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const forced = useForcedBars();
  const own = forced ? THEMES[forced] : theme;
  const other = THEMES[own.dark ? 'light' : 'dark'];
  const c = own.colors;
  const [disc, mark, name] = {
    success: [c.accent, c.onPrimary, 'check'],
    info: [c.primary, c.onPrimary, 'info'],
    error: [c.danger, c.onDanger, 'alert'],
  }[tone] as [string, string, IconName];
  return (
    <View style={[styles.card, { backgroundColor: c.ink }, style]}>
      <View style={[styles.disc, { backgroundColor: disc }]}>
        <Icon name={icon ?? name} size={18} color={mark} />
      </View>
      <Pressable onPress={onDismiss} disabled={!onDismiss} accessible={false} style={styles.msg}>
        <Txt maxFontSizeMultiplier={1.6} style={[font(700, 14, 20), { color: other.colors.ink }]}>
          {message}
        </Txt>
      </Pressable>
      {action ? (
        <Pressable
          onPress={() => {
            onDismiss?.();
            action.onPress();
          }}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={({ pressed }) => [styles.act, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Txt maxFontSizeMultiplier={1.6} style={[font(800, 14, 20), { color: other.colors.primaryInk }]}>
            {action.label}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Shows the current toast above everything. One at the app root (AppRoot); a `Sheet` / `ConfirmDialog` brings its own
 * because its window covers the root's. On iOS it sits in an overlay window, above native modal screens too.
 */
export function ToastHost({ inModal }: { inModal?: boolean }) {
  const s = useSyncExternalStore(subscribe, () => toast);
  const lift = useSyncExternalStore(subscribe, () => offsets[offsets.length - 1]?.px ?? 16);
  const insets = useSafeAreaInsets();
  if (!s) return null;
  const body: ReactNode = (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.host]}>
      <ToastCard {...s} onDismiss={hideToast} style={{ marginBottom: insets.bottom + (inModal ? 16 : lift) }} />
    </View>
  );
  return IS_IOS && !inModal ? <FullWindowOverlay>{body}</FullWindowOverlay> : body;
}

/** Tests only. */
export function resetToast(): void {
  offsets = [];
  hideToast();
}

const styles = StyleSheet.create({
  host: { justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 16 },
  card: { width: '100%', maxWidth: 520, minHeight: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 6, gap: 10, boxShadow: '0 10px 24px -10px rgba(0,0,0,0.5)' },
  disc: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  msg: { flex: 1, minWidth: 0, minHeight: TOUCH_MIN, justifyContent: 'center', paddingVertical: 8 },
  act: { minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center' },
});
