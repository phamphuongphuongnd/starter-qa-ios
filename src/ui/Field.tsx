import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, Keyboard, Platform, Pressable, StyleSheet, TextInput, useWindowDimensions, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';

import { t } from '@/i18n';
import { font, MAX_FONT_SCALE, useTheme } from '@/theme';

import { IconButton } from './Button';
import { KeyboardDoneBar, useDoneBarId } from './doneBar';
import { useFieldCell } from './FieldRow';
import { haptics } from './haptics';
import { Icon, type IconName } from './icons/Icon';
import { reportFieldFocus } from './keyboard';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';

interface ShellProps {
  label: string;
  /** Helper line under the field ("If you forget it, the backup can't be opened."). */
  help?: string;
  /** Error line (icon + text), shown instead of the helper. */
  error?: string | null;
  /** Right side of the line under the field (counter). */
  under?: ReactNode;
  style?: StyleProp<ViewStyle>;
  shellRef?: Ref<ComponentRef<typeof View>>;
  children: ReactNode;
}

/** Label above, the control, then error or helper. Inside a `FieldRow` the labels share one height (A009 B-49). */
export function FieldShell({ label, help, error, under, style, shellRef, children }: ShellProps) {
  const { colors } = useTheme();
  const cell = useFieldCell();
  return (
    <View ref={shellRef} style={[styles.field, style]}>
      <View style={cell && cell.minLabel > 0 ? { minHeight: cell.minLabel } : undefined}>
        <Txt importantForAccessibility="no" accessibilityElementsHidden color="inkMuted" style={font(700, 13, 18)} onLayout={cell ? (e) => cell.setLabel(e.nativeEvent.layout.height) : undefined}>
          {label}
        </Txt>
      </View>
      {children}
      {error || help || under ? (
        <View style={styles.under}>
          {error ? (
            <View style={styles.msg} accessibilityLiveRegion="polite">
              <Icon name="alert" size={16} color={colors.dangerInk} />
              <Txt variant="caption" color="dangerInk" style={styles.flex}>
                {error}
              </Txt>
            </View>
          ) : (
            <Txt variant="caption" color="inkMuted" style={styles.flex} importantForAccessibility="no" accessibilityElementsHidden>
              {help ?? ''}
            </Txt>
          )}
          {under}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Height of the text input at this text size. Without it Android measures a field with typed text lower than its letters
 * from about 160 % on: the text then scrolls inside the field, and a swipe that starts there never scrolls the page.
 */
export function inputHeight(fontSize: number, fontScale: number): number {
  // Nunito Sans is 1.364 high; 16 = the padding above and below.
  return Math.max(TOUCH_MIN, Math.ceil(fontSize * Math.min(fontScale, MAX_FONT_SCALE) * 1.4) + 16);
}

/** Box of every field: ≥ 52 high, radius-sm, 1.5 px line-strong; 2 px cherry when focused, 2 px red on error. */
export function useBox(focused: boolean, error: boolean, multiline?: boolean): ViewStyle {
  const { colors, radius } = useTheme();
  const thick = error || focused;
  return {
    minHeight: multiline ? 84 : 52,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: thick ? 2 : 1.5,
    borderColor: error ? colors.danger : focused ? colors.primary : colors.lineStrong,
    // The text stays still when the border thickens.
    paddingHorizontal: thick ? 12 : 12.5,
    flexDirection: 'row',
    alignItems: multiline ? 'flex-start' : 'center',
    gap: 8,
  };
}

/**
 * TalkBack reads the label of a field instead of what is typed in it, so on Android the label carries both. Not while typing:
 * TalkBack says each letter, and a label that changes would be read again in full after every one. VoiceOver reads the typed
 * text by itself. Never for a password, hidden or shown.
 */
const spokenLabel = (label: string, value: string | undefined, quiet: boolean) => (Platform.OS === 'android' && value && !quiet ? `${label}, ${value}` : label);

/** From the focus or the first letter until the keyboard closes or the field is left. */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) return;
    // Android's Back closes the keyboard and leaves the field focused.
    const sub = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => sub.remove();
  }, [typing]);
  return [typing, setTyping] as const;
}

export type TextInputRef = ComponentRef<typeof TextInput>;
/** What `useFormErrors` focuses: a text input, or a picker field (DateField / TimeField: TalkBack focus, scrolled into view). */
export type FieldFocus = { focus: () => void };

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'editable' | 'secureTextEntry'> {
  label: string;
  help?: string;
  error?: string | null;
  icon?: IconName;
  /** Password: hidden, with an eye button to show it. */
  password?: boolean;
  /** With `maxLength`: "23 / 60" under the field. A number = only from that many characters on. */
  showCount?: boolean | number;
  /**
   * The real limit when `maxLength` is set higher on purpose (a paste over the limit is not cut silently): the counter
   * says "81 / 80" in red, not "81 / 100" (STARTER BB-05). Characters are counted as people see them (an emoji is one —
   * BB-08), the same way as `textLength` for the form's own check.
   */
  limit?: number;
  disabled?: boolean;
  ref?: Ref<TextInputRef>;
  style?: StyleProp<ViewStyle>;
}

/**
 * Text field. Errors float in under the box; Save is never disabled for a missing value — pair it with `useFormErrors`.
 * Inside `KeyboardAvoid` + `KeyboardScrollView` (or a `Sheet` / `SheetScreen`) the focused field stays above the keyboard.
 */
/** Length as people count it: code points, so an emoji is one character, not two (BB-08). */
export const textLength = (s: string): number => Array.from(s).length;

export function TextField({ label, help, error, icon, password, showCount, limit, disabled, multiline, ref, style, onFocus, onBlur, onChangeText, ...input }: TextFieldProps) {
  const { colors, type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useTyping();
  const [shown, setShown] = useState(false);
  // iPhone number keypads have no Return key: a "Done" bar above them (doneBar.tsx).
  const doneBar = useDoneBarId(input.keyboardType);
  const shell = useRef<ComponentRef<typeof View>>(null);
  const box = useBox(focused, !!error, multiline);
  const count = textLength(input.value ?? '');
  const max = limit ?? input.maxLength;
  const counted = !!max && !!showCount && (showCount === true || count >= showCount);
  const over = limit != null ? count > limit : !!max && count >= max;
  return (
    <FieldShell
      label={label}
      help={help}
      error={error}
      style={[disabled && styles.dim, style]}
      shellRef={shell}
      under={
        counted ? (
          <Txt variant="caption" color={over ? 'dangerInk' : 'inkMuted'} accessibilityLabel={t('common:field.countA11y', { count, max })}>
            {t('common:field.count', { count, max })}
          </Txt>
        ) : undefined
      }
    >
      <View style={[box, password && styles.boxTight]}>
        {icon ? (
          <View style={multiline ? styles.topIcon : null}>
            <Icon name={icon} size={20} color={colors.inkMuted} />
          </View>
        ) : null}
        <TextInput
          ref={ref}
          {...input}
          multiline={multiline}
          editable={!disabled}
          secureTextEntry={password && !shown}
          autoCapitalize={password ? 'none' : input.autoCapitalize}
          autoCorrect={password ? false : input.autoCorrect}
          accessibilityLabel={spokenLabel(input.accessibilityLabel ?? label, input.value, typing || !!password)}
          accessibilityHint={error ?? help}
          accessibilityState={{ disabled: !!disabled }}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          inputAccessoryViewID={doneBar ?? input.inputAccessoryViewID}
          placeholderTextColor={colors.inkMuted}
          selectionColor={colors.primary}
          cursorColor={colors.primary}
          onChangeText={(v) => {
            setTyping(true);
            onChangeText?.(v);
          }}
          onFocus={(e) => {
            setFocused(true);
            setTyping(true);
            reportFieldFocus(shell.current);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            setTyping(false);
            onBlur?.(e);
          }}
          style={[type.body, styles.input, { color: colors.ink, minHeight: inputHeight(type.body.fontSize, fontScale) }, multiline && styles.multi]}
        />
        {doneBar ? <KeyboardDoneBar nativeID={doneBar} /> : null}
        {password ? (
          <IconButton icon={shown ? 'eyeoff' : 'eye'} iconSize={20} color={colors.inkMuted} accessibilityLabel={shown ? t('common:field.hidePassword') : t('common:field.showPassword')} onPress={() => setShown((v) => !v)} />
        ) : null}
      </View>
    </FieldShell>
  );
}

/** Looks like a field, opens a picker (S-10 "Date"). */
export function SelectField({ label, value, placeholder, icon, error, help, onPress, style, testID }: { label: string; value?: string | null; placeholder?: string; icon?: IconName; error?: string | null; help?: string; onPress: () => void; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useTheme();
  const box = useBox(false, !!error);
  return (
    <FieldShell label={label} error={error} help={help} style={style}>
      <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${value || placeholder || ''}`} accessibilityHint={error ?? help} style={({ pressed }) => [box, { opacity: pressed ? 0.7 : 1 }]}>
        {icon ? <Icon name={icon} size={20} color={colors.ink} /> : null}
        <Txt color={value ? 'ink' : 'inkMuted'} style={[styles.flex, styles.selectText]}>
          {value || placeholder || ''}
        </Txt>
      </Pressable>
    </FieldShell>
  );
}

/** Search pill (S-04): magnifier, text, ✕ once something is typed. */
export function SearchField({ value, onChangeText, placeholder, style, testID, onFocus, onBlur, ...input }: Omit<TextInputProps, 'style' | 'value' | 'onChangeText'> & { value: string; onChangeText: (v: string) => void; placeholder: string; style?: StyleProp<ViewStyle> }) {
  const { colors, type } = useTheme();
  const [typing, setTyping] = useTyping();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={[styles.search, { backgroundColor: colors.surfaceSunken, paddingRight: value ? 0 : 16 }, style]}>
      <Icon name="search" size={20} color={colors.inkMuted} />
      <TextInput
        testID={testID}
        {...input}
        value={value}
        onChangeText={(v) => {
          setTyping(true);
          onChangeText(v);
        }}
        placeholder={placeholder}
        accessibilityLabel={spokenLabel(placeholder, value, typing)}
        accessibilityRole="search"
        returnKeyType="search"
        autoCorrect={false}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        placeholderTextColor={colors.inkMuted}
        selectionColor={colors.primary}
        cursorColor={colors.primary}
        onFocus={(e) => {
          setTyping(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setTyping(false);
          onBlur?.(e);
        }}
        style={[type.body, styles.input, { color: colors.ink, minHeight: inputHeight(type.body.fontSize, fontScale) }]}
      />
      {value ? <IconButton icon="x" iconSize={20} accessibilityLabel={t('common:field.clear')} onPress={() => onChangeText('')} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- errors on Save

/**
 * Save stays tappable and says what is missing (A001 B-176):
 *
 *     const form = useFormErrors<'title'>();
 *     <TextField label="Title" ref={form.ref('title')} error={form.errors.title} onChangeText={(v) => { setTitle(v); form.clear('title'); }} />
 *     <Button label="Save" onPress={() => { if (form.check({ title: title.trim() ? null : t('…') })) save(); }} />
 *
 * `check` shows every error, focuses the first field that has one, buzzes and reads the error out; true = nothing wrong.
 */
export function useFormErrors<K extends string>() {
  const [errors, setErrors] = useState<Partial<Record<K, string | null>>>({});
  const inputs = useRef<Partial<Record<K, FieldFocus | null>>>({});
  const ref = useCallback((key: K) => (node: FieldFocus | null) => void (inputs.current[key] = node), []);
  const clear = useCallback((key: K) => setErrors((e) => (e[key] ? { ...e, [key]: null } : e)), []);
  const check = useCallback((found: Partial<Record<K, string | null>>): boolean => {
    setErrors(found);
    const first = (Object.keys(found) as K[]).find((k) => found[k]);
    if (!first) return true;
    haptics.error();
    AccessibilityInfo.announceForAccessibility(found[first]!);
    inputs.current[first]?.focus();
    return false;
  }, []);
  return { errors, ref, clear, check };
}

/** Focus a field when a sheet opens, after its slide-in (focusing earlier makes Android drop the keyboard). */
export function useFocusOnOpen(ref: { current: TextInputRef | null }, open: boolean, delay = 350) {
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => ref.current?.focus(), delay);
    return () => clearTimeout(id);
  }, [open, ref, delay]);
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.4 },
  field: { gap: 6 },
  under: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  msg: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  boxTight: { paddingRight: 0 },
  topIcon: { paddingTop: 14 },
  // No line height: iOS centres a single line only without one; on Android it made the text taller than the field at 200 %.
  input: { flex: 1, minWidth: 0, paddingVertical: 8, paddingHorizontal: 0, lineHeight: undefined },
  multi: { minHeight: 80, paddingTop: 13, textAlignVertical: 'top' },
  selectText: { paddingVertical: 8 },
  search: { minHeight: TOUCH_MIN, borderRadius: 24, paddingLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
});
