/**
 * "Done" bar over the iOS number keypads (from A010 `DoneBar`, iOS QA iOS-07; in the kit 2026-12-23). The iPhone
 * number-pad / decimal-pad / phone-pad have no Return key, so a field using one could not be closed, and at large text
 * sizes Save stayed under the pad. `TextField` adds the bar by itself to every number field: screens do nothing.
 *
 * - iOS iPhone only. Android keypads have their own Done / Next key; an iPad keypad has a "hide keyboard" key, and with a
 *   floating or hardware keyboard an accessory view would sit on its own at the bottom of the screen.
 * - An `InputAccessoryView` per field, with its own id, mounted with the field (after its TextInput). Fabric looks up the
 *   input by id once, when the bar joins the window: one shared id attaches the bar to the FIRST number field of the
 *   form, and a bar mounted only on focus can come too late for the keyboard that is already opening. Not reused across
 *   forms either (A007 B-73: one id shared by two forms).
 * - A number field may still pass `returnKeyType` (Android's key): with an accessory id set, RN adds no default toolbar
 *   of its own on iOS, which drew over the bar and took its taps (A007 B-76).
 */
import { useId } from 'react';
import { InputAccessoryView, Keyboard, StyleSheet, View, type KeyboardTypeOptions } from 'react-native';

import { t } from '@/i18n';
import { MAX_FONT_SCALE, useTheme } from '@/theme';

import { Button } from './Button';
import { IS_IOS, IS_PAD } from './platform';

/** iOS keyboards without a Return key. */
const PADS: readonly (KeyboardTypeOptions | undefined)[] = ['number-pad', 'decimal-pad', 'numeric', 'phone-pad', 'ascii-capable-number-pad'];

export const needsDoneBar = (keyboardType: KeyboardTypeOptions | undefined, ios: boolean = IS_IOS, pad: boolean = IS_PAD) => ios && !pad && PADS.includes(keyboardType);

/** The `inputAccessoryViewID` for a field with this keyboard, or undefined when it needs no bar. */
export function useDoneBarId(keyboardType: KeyboardTypeOptions | undefined): string | undefined {
  const id = useId();
  return needsDoneBar(keyboardType) ? `done-bar${id}` : undefined;
}

/** The bar itself: "Done" on the right, closes the keyboard. Render it next to the field's TextInput. */
export function KeyboardDoneBar({ nativeID }: { nativeID: string }) {
  const { colors } = useTheme();
  return (
    // `ghost`: the accessory's own native view stays in the field's row (absolute, as wide as the screen). Fabric hides it
    // in updateProps, but the first layout of a NEW view un-hides it (`hidden = displayType == None`): a grey box over the
    // field, past the right edge, on top of the input (STARTER B-DB-01). Opacity 0 hides it for good and lets taps through;
    // the bar itself is mounted in the keyboard's view, not under it. No `backgroundColor` prop: that one paints the same
    // native view; the bar's own View has the colour.
    <InputAccessoryView nativeID={nativeID} style={styles.ghost}>
      <View testID="keyboard-done-bar" style={[styles.bar, { backgroundColor: colors.surfaceSunken, borderTopColor: colors.line }]}>
        <Button
          variant="text"
          size="sm"
          label={t('common:actions.done')}
          accessibilityHint={t('common:field.doneHint')}
          maxScale={MAX_FONT_SCALE}
          testID="keyboard-done"
          onPress={() => Keyboard.dismiss()}
        />
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  ghost: { opacity: 0 },
  bar: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
});
