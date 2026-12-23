import type { ComponentRef, ReactNode, Ref } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid, KeyboardScrollView } from '@/ui';

/** Reading width on tablets: one column, centred (A010 B-10…B-13). */
export const COLUMN = 600;

/**
 * Body of a pushed screen under the stack's bar: scrolls, 16 dp edges, centred column on tablets, clear of the system
 * bar. `form` = has text fields (the focused one stays above the keyboard). `tab` = on a tab screen: the bar or the rail
 * already keeps clear of the system bar and the left edge. `ref` = the scroll view (not with `form`).
 */
export function PageScroll({ children, form, tab, style, testID, ref }: { children: ReactNode; form?: boolean; tab?: boolean; style?: StyleProp<ViewStyle>; testID?: string; ref?: Ref<ComponentRef<typeof ScrollView>> }) {
  const insets = useSafeAreaInsets();
  const content = [styles.body, { paddingBottom: (tab ? 0 : insets.bottom) + 24, paddingLeft: (tab ? 0 : insets.left) + 16, paddingRight: insets.right + 16 }, style];
  if (!form)
    return (
      <ScrollView ref={ref} testID={testID} contentContainerStyle={content}>
        {children}
      </ScrollView>
    );
  return (
    <KeyboardAvoid style={styles.flex}>
      <KeyboardScrollView testID={testID} keyboardShouldPersistTaps="handled" contentContainerStyle={content}>
        {children}
      </KeyboardScrollView>
    </KeyboardAvoid>
  );
}

/** `children` in the reading column, for lists that bring their own scroll view. */
export function Column({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.column, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { width: '100%', maxWidth: COLUMN + 32, alignSelf: 'center' },
  column: { width: '100%', maxWidth: COLUMN, alignSelf: 'center' },
});
