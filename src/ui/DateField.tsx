import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from 'react';
import { AccessibilityInfo, Keyboard, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { t } from '@/i18n';
import { dayLabel, timeLabel } from '@/i18n/dates';
import { useTheme } from '@/theme';

import { Button, ButtonRow } from './Button';
import { FieldShell, useBox, type FieldFocus } from './Field';
import { Icon } from './icons/Icon';
import { reportFieldFocus } from './keyboard';
import { Sheet } from './Overlays';
import { clampDay, dateToDay, dateToTime, dayToDate, timeToDate } from './pickerValues';
import { IS_ANDROID } from './platform';
import type { SheetHandle } from './sheetGate';
import { Txt } from './Txt';

/**
 * Date and time fields with the system pickers (from A009 DateField + A010 TimeField). They look like the other fields
 * (label, box, error or helper under it — FieldShell) and hold plain strings: `YYYY-MM-DD`, `HH:mm`. Android opens the
 * system dialog (its colours: plugins/withDialogAccent.js); iOS a bottom Sheet with the native calendar / wheel and
 * Cancel · Done. With `useFormErrors`, `ref={form.ref('date')}` makes a failed Save move TalkBack to the field.
 * The picker's own words (month names, OK / Cancel) follow the phone's language (fact native-picker-language-skipped).
 */

interface PickerFieldProps {
  label: string;
  help?: string;
  error?: string | null;
  /** Shown while empty (default "Choose a date" / "Choose a time"). */
  placeholder?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: Ref<FieldFocus>;
}

export interface DateFieldProps extends PickerFieldProps {
  /** `YYYY-MM-DD`; null or '' = not set. */
  value: string | null;
  onChange: (day: string) => void;
  /** Earliest / latest day the picker offers, `YYYY-MM-DD`. */
  min?: string;
  max?: string;
}

export interface TimeFieldProps extends PickerFieldProps {
  /** `HH:mm` (24 h); null or '' = not set. */
  value: string | null;
  onChange: (time: string) => void;
}

type Mode = 'date' | 'time';

/** Android: a second tap before the dialog is up opens nothing more (two dialogs, two answers — as STARTER B-18 for the photo picker). */
export const REOPEN_MS = 700;

function PickerField({
  mode,
  text,
  hint,
  start,
  min,
  max,
  onPick,
  label,
  help,
  error,
  placeholder,
  disabled,
  style,
  testID,
  ref,
}: PickerFieldProps & { mode: Mode; text: string | null; hint: string; start: () => Date; min?: Date; max?: Date; onPick: (d: Date) => void }) {
  const { colors, dark } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => new Date());
  const opened = useRef(0);
  const androidUp = useRef(false);
  const shell = useRef<ComponentRef<typeof View>>(null);
  const box = useRef<ComponentRef<typeof Pressable>>(null);
  const sheet = useRef<SheetHandle>(null);
  const boxStyle = useBox(open, !!error);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        reportFieldFocus(shell.current);
        if (box.current) AccessibilityInfo.sendAccessibilityEvent(box.current, 'focus');
      },
    }),
    [],
  );
  // The screen goes away with the Android dialog up (a link, a restore): close it, its answer has nowhere to go.
  useEffect(
    () => () => {
      if (androidUp.current) void DateTimePickerAndroid.dismiss(mode);
    },
    [mode],
  );

  const show = () => {
    Keyboard.dismiss();
    const value = start();
    if (!IS_ANDROID) {
      // A second tap lands on the sheet's scrim, never here.
      setDraft(value);
      setOpen(true);
      return;
    }
    const now = Date.now();
    if (now - opened.current < REOPEN_MS) return;
    opened.current = now;
    setOpen(true);
    androidUp.current = true;
    DateTimePickerAndroid.open({
      value,
      mode,
      minimumDate: min,
      maximumDate: max,
      // The field says "9:30 AM": the clock asks the same way.
      is24Hour: false,
      onChange: (event, picked) => {
        androidUp.current = false;
        setOpen(false);
        if (event.type === 'set' && picked) onPick(picked);
      },
    });
  };

  return (
    <FieldShell label={label} help={help} error={error} style={[disabled && styles.dim, style]} shellRef={shell}>
      <Pressable
        ref={box}
        testID={testID}
        onPress={show}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${text ?? placeholder}`}
        accessibilityHint={error ?? help ?? hint}
        // No `expanded`: TalkBack then said "collapsed" before every field (ST-DT-09); the open dialog takes the focus anyway.
        accessibilityState={{ disabled: !!disabled }}
        style={({ pressed }) => [boxStyle, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Txt color={text ? 'ink' : 'inkMuted'} style={styles.text}>
          {text ?? placeholder}
        </Txt>
        <Icon name={mode === 'date' ? 'calendar' : 'timer'} size={20} color={colors.inkMuted} />
      </Pressable>
      {IS_ANDROID ? null : (
        <Sheet
          ref={sheet}
          visible={open}
          onClose={() => setOpen(false)}
          title={label}
          testID={testID ? `${testID}-sheet` : undefined}
          footer={
            <ButtonRow>
              <Button variant="secondary" label={t('common:actions.cancel')} onPress={() => sheet.current?.close()} testID="picker-cancel" />
              <Button
                label={t('common:actions.done')}
                onPress={() => {
                  onPick(draft);
                  sheet.current?.close();
                }}
                testID="picker-done"
              />
            </ButtonRow>
          }
        >
          <DateTimePicker
            testID="picker-native"
            value={draft}
            mode={mode}
            display={mode === 'date' ? 'inline' : 'spinner'}
            themeVariant={dark ? 'dark' : 'light'}
            accentColor={colors.primary}
            minimumDate={min}
            maximumDate={max}
            onChange={(_, d) => d && setDraft(d)}
            style={mode === 'time' ? styles.wheel : undefined}
          />
        </Sheet>
      )}
    </FieldShell>
  );
}

/** Date field: "Dec 23, 2026", tap → the system calendar. `max` = today for a day that can't be in the future. */
export function DateField({ value, onChange, min, max, placeholder, ...field }: DateFieldProps) {
  const minDate = dayToDate(min) ?? undefined;
  const maxDate = dayToDate(max) ?? undefined;
  const lo = minDate ? min : undefined;
  const hi = maxDate ? max : undefined;
  return (
    <PickerField
      {...field}
      mode="date"
      // A stored value that is not a real day shows as it is (Save then says so under the field).
      text={value ? (dayToDate(value) ? dayLabel(value) : value) : null}
      placeholder={placeholder ?? t('common:field.pickDate')}
      hint={t('common:field.dateHint')}
      // Opens on the day set (today when none, or one the field can't hold), never outside [min, max] (both real days: a real day).
      start={() => dayToDate(clampDay(dayToDate(value) ? value! : dateToDay(new Date()), lo, hi))!}
      min={minDate}
      max={maxDate}
      onPick={(d) => onChange(dateToDay(d))}
    />
  );
}

/** Time field: "9:30 AM", tap → the system clock (Android) / wheel (iOS). */
export function TimeField({ value, onChange, placeholder, ...field }: TimeFieldProps) {
  return (
    <PickerField
      {...field}
      mode="time"
      text={value ? timeLabel(value) : null}
      placeholder={placeholder ?? t('common:field.pickTime')}
      hint={t('common:field.timeHint')}
      start={() => timeToDate(value, new Date()) ?? new Date()}
      onPick={(d) => onChange(dateToTime(d))}
    />
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.4 },
  text: { flex: 1, minWidth: 0, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  wheel: { alignSelf: 'center' },
});
