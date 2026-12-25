import { useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font, useTheme } from '@/theme';

import { haptics } from './haptics';
import { Icon, type IconName } from './icons/Icon';
import { overlayShown } from './overlayEvents';
import { OverlayTop } from './overlayTop';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';

export interface MenuItem {
  key: string;
  label: string;
  icon?: IconName;
  /** The current choice (sort order): check mark, cherry text, read as selected. Give every item of a choice menu a value. */
  selected?: boolean;
  danger?: boolean;
  onPress: () => void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the menu goes: under the trigger, or above it when there is more room there; never off the sides. Pure, tested. */
export function menuPlace(anchor: Box, win: { width: number; height: number }, insets: { top: number; bottom: number }, align: 'left' | 'right', width: number) {
  const below = win.height - insets.bottom - 8 - (anchor.y + anchor.height);
  const above = anchor.y - insets.top - 8;
  const down = below >= 220 || below >= above;
  const left = Math.min(win.width - width - 8, Math.max(8, align === 'right' ? anchor.x + anchor.width - width : anchor.x));
  return { left, maxHeight: Math.max(TOUCH_MIN * 2, down ? below : above), ...(down ? { top: anchor.y + anchor.height } : { bottom: win.height - anchor.y }) };
}

/**
 * Drop-down menu hung on its trigger ("⋯" on S-05 / S-06 / S-17, "Featured ▾" on S-04):
 * `<Menu align="right" items={[…]} trigger={(open) => <IconButton icon="more" accessibilityLabel={…} onPress={open} />} />`.
 * Tap outside / Back closes it. Over Trace wrap it in `<ThemeProvider mode="dark">`.
 */
export function Menu({ items, trigger, align = 'left', testID }: { items: readonly MenuItem[]; trigger: (open: () => void) => ReactNode; align?: 'left' | 'right'; testID?: string }) {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // State, not a ref: the trigger is rendered with a function that reads it.
  const [host, setHost] = useState<ComponentRef<typeof View> | null>(null);
  const [anchor, setAnchor] = useState<Box | null>(null);
  const close = () => setAnchor(null);
  const width = Math.min(win.width - 16, Math.round(210 * Math.min(1.5, Math.max(1, win.fontScale))));
  return (
    <View ref={setHost} collapsable={false}>
      {trigger(() => host?.measureInWindow((x, y, w, h) => setAnchor({ x, y, width: w, height: h })))}
      {anchor ? (
        <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close} onShow={overlayShown}>
          <OverlayTop />
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} importantForAccessibility="no" />
          <View
            testID={testID}
            accessibilityRole="menu"
            accessibilityViewIsModal
            style={[styles.menu, { width, backgroundColor: colors.surface, borderColor: colors.line }, menuPlace(anchor, win, insets, align, width)]}
          >
            <ScrollView bounces={false}>
              {items.map((it) => {
                const fg = it.danger ? colors.dangerInk : it.selected ? colors.primaryInk : colors.ink;
                const icon = it.selected ? 'check' : it.icon;
                return (
                  <Pressable
                    key={it.key}
                    onPress={() => {
                      haptics.tick();
                      close();
                      it.onPress();
                    }}
                    accessibilityRole="menuitem"
                    accessibilityLabel={it.label}
                    accessibilityState={it.selected != null ? { selected: it.selected } : undefined}
                    style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceSunken }]}
                  >
                    {icon ? <Icon name={icon} size={20} color={fg} /> : it.selected === false ? <View style={styles.gap} /> : null}
                    <Txt style={[font(it.selected ? 800 : 600, 15, 20), styles.label, { color: fg }]}>{it.label}</Txt>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { position: 'absolute', borderRadius: 16, borderWidth: 1, paddingVertical: 6, overflow: 'hidden', boxShadow: '0 12px 32px -8px rgba(20,16,40,0.35)' },
  item: { minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  label: { flex: 1 },
  gap: { width: 20 },
});
