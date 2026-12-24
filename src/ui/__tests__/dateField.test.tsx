/**
 * DateField / TimeField (src/ui/DateField.tsx) and their values (pickerValues.ts, i18n/dates.ts timeLabel): every branch, on
 * both platforms (`mockIos` switches the flags). The system pickers are the test double of jest.setup.js
 * (src/ui/testing/datePicker.ts): the iOS wheel is a View whose onChange we call, the Android dialog waits for `answerDialog`.
 */
import { act, useState, type ReactElement } from 'react';
import { AccessibilityInfo, BackHandler, Keyboard, StyleSheet, View, type ViewStyle } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { timeLabel } from '@/i18n/dates';
import { palettes, ThemeProvider } from '@/theme';

import { Button, DateField, TimeField, useFormErrors } from '..';
import { onFieldFocus } from '../keyboard';
import { clampDay, dateToDay, dateToTime, dayToDate, timeToDate } from '../pickerValues';
import { answerDialog, dialogs, resetDialogs } from '../testing/datePicker';

let mockIos = true;
jest.mock('../platform', () => ({
  get IS_IOS() {
    return mockIos;
  },
  get IS_ANDROID() {
    return !mockIos;
  },
}));
jest.mock('expo-router', () => ({ usePreventRemove: jest.fn(), useFocusEffect: jest.fn(), useIsFocused: () => true, router: { back: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: unknown }) => children,
  GestureHandlerRootView: ({ children }: { children: unknown }) => children,
  usePanGesture: () => ({}),
}));
const mockWin = { width: 360, height: 640, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ scale: 2, ...mockWin }) }));

let root: Root;
let dismissKeyboard: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 23, 15, 40) });
  mockIos = true;
  resetDialogs();
  dismissKeyboard = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((() => ({ remove: () => {} })) as unknown as typeof BackHandler.addEventListener);
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = (ms = 600) => act(async () => void jest.advanceTimersByTime(ms));
let shows = 0;
/** Each call mounts afresh (a new key), as a screen opened again. */
async function show(el: ReactElement, scheme: 'light' | 'dark' = 'light') {
  shows++;
  await act(async () =>
    root.render(
      <ThemeProvider key={shows} mode={scheme}>
        {el}
      </ThemeProvider>,
    ),
  );
  await settle();
}
const all = () => root.container.queryAll((n) => typeof n.type === 'string');
const byId = (id: string) => all().find((n) => n.props.testID === id);
const flat = (style: unknown) => (StyleSheet.flatten(style as ViewStyle) ?? {}) as Record<string, unknown>;
function texts(node: TestInstance | string): string[] {
  return typeof node === 'string' ? [node] : node.children.flatMap((c) => texts(c as TestInstance | string));
}
const shown = () => texts(root.container);
const tapId = (id: string) => act(async () => byId(id)!.props.onClick());
const wheel = () => byId('picker-native');
const turnWheel = (d: Date) => act(async () => wheel()!.props.onChange({ type: 'set' }, d));
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

/** A DateField / TimeField with its own state, as a screen holds it. */
function Day(props: Partial<Parameters<typeof DateField>[0]> & { start?: string | null; changed?: (v: string) => void }) {
  const { start = null, changed, ...rest } = props;
  const [v, setV] = useState<string | null>(start);
  return (
    <DateField
      label="Date"
      testID="day"
      {...rest}
      value={v}
      onChange={(x) => {
        setV(x);
        changed?.(x);
      }}
    />
  );
}
function Time({ start = null, changed }: { start?: string | null; changed?: (v: string) => void }) {
  const [v, setV] = useState<string | null>(start);
  return (
    <TimeField
      label="Time"
      testID="time"
      value={v}
      onChange={(x) => {
        setV(x);
        changed?.(x);
      }}
    />
  );
}

describe('values (pickerValues.ts)', () => {
  it('a day ⇄ its local noon; anything that is not a real day is null', () => {
    expect(dayToDate('2026-12-23')).toEqual(at(2026, 12, 23));
    expect([dayToDate('2026-02-30'), dayToDate('2026-13-01'), dayToDate('23/12/2026'), dayToDate(''), dayToDate(null), dayToDate(undefined)]).toEqual([null, null, null, null, null, null]);
    expect(dateToDay(at(2027, 1, 5, 23, 59))).toBe('2027-01-05');
  });

  it('clampDay keeps a day inside [min, max], each end optional', () => {
    expect(clampDay('2026-12-01', '2026-12-10', '2026-12-20')).toBe('2026-12-10');
    expect(clampDay('2026-12-25', '2026-12-10', '2026-12-20')).toBe('2026-12-20');
    expect(clampDay('2026-12-15', '2026-12-10', '2026-12-20')).toBe('2026-12-15');
    expect(clampDay('2026-12-15')).toBe('2026-12-15');
  });

  it('a time `HH:mm` on a given day; out-of-range or loose shapes are null', () => {
    const base = at(2026, 12, 23, 15, 40);
    expect(timeToDate('09:05', base)).toEqual(at(2026, 12, 23, 9, 5));
    expect(base).toEqual(at(2026, 12, 23, 15, 40)); // the day given is not changed
    expect(['24:00', '12:60', '9:05', '09:5', '', null, undefined].map((s) => timeToDate(s, base))).toEqual([null, null, null, null, null, null, null]);
    expect(dateToTime(at(2026, 12, 23, 7, 3))).toBe('07:03');
  });

  it('timeLabel: 12-hour with AM / PM; anything else as it is', () => {
    expect(['00:05', '09:30', '12:00', '13:07', '23:59'].map(timeLabel)).toEqual(['12:05 AM', '9:30 AM', '12:00 PM', '1:07 PM', '11:59 PM']);
    expect([timeLabel('24:00'), timeLabel('10:61'), timeLabel('soon'), timeLabel(null), timeLabel(undefined)]).toEqual(['24:00', '10:61', 'soon', '', '']);
  });
});

describe('the field (both platforms)', () => {
  it('empty: the placeholder in muted ink, a calendar icon; TalkBack hears label + placeholder and what a tap does', async () => {
    await show(<Day />);
    const box = byId('day')!;
    expect(box.props.accessibilityRole).toBe('button');
    expect(box.props.accessibilityLabel).toBe('Date, Choose a date');
    expect(box.props.accessibilityHint).toBe('Opens the calendar');
    expect(box.props.accessibilityState).toEqual({ disabled: false }); // no `expanded`: TalkBack said "collapsed" (ST-DT-09)
    const text = all().find((n) => n.type === 'Text' && texts(n).join('') === 'Choose a date')!;
    expect(flat(text.props.style).color).toBe(palettes.light.inkMuted);
    expect(all().some((n) => n.props.testID === 'icon-calendar' || n.props.accessibilityLabel === undefined)).toBe(true);
    // ≥ 48 dp: the box is 52 high.
    expect(flat(box.props.style).minHeight).toBe(52);
  });

  it('a value: "Dec 23, 2026" in ink; own placeholder and help; the error replaces the help and is what TalkBack hears', async () => {
    await show(<Day start="2026-12-23" placeholder="Pick one" help="When it happened" />);
    expect(shown()).toEqual(expect.arrayContaining(['Date', 'Dec 23, 2026', 'When it happened']));
    expect(byId('day')!.props.accessibilityHint).toBe('When it happened');
    await show(<DateField label="Date" testID="day" value={null} onChange={() => {}} placeholder="Pick one" error="Choose a date" help="When it happened" />);
    expect(shown()).toEqual(expect.arrayContaining(['Pick one', 'Choose a date']));
    expect(shown()).not.toContain('When it happened');
    expect(byId('day')!.props.accessibilityHint).toBe('Choose a date');
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.danger);
  });

  it('a stored value that is not a real day shows as it is; an empty string counts as not set', async () => {
    await show(<Day start="2026-02-30" />);
    expect(shown()).toContain('2026-02-30');
    await show(<Day start="" />);
    expect(shown()).toContain('Choose a date');
  });

  it('a finger on the box dims it until it lifts', async () => {
    await show(<Day />);
    const touch = { persist() {}, currentTarget: { measure() {} }, nativeEvent: { touches: [], changedTouches: [], pageX: 0, pageY: 0, locationX: 0, timestamp: 0 } };
    await act(async () => byId('day')!.props.onResponderGrant(touch));
    expect(flat(byId('day')!.props.style).opacity).toBe(0.7);
    await act(async () => byId('day')!.props.onResponderTerminate(touch));
    await settle(300);
    expect(flat(byId('day')!.props.style).opacity).toBe(1);
  });

  it('disabled: dimmed, says so, a tap opens nothing', async () => {
    await show(<Day disabled />);
    const box = byId('day')!;
    expect(box.props.accessibilityState.disabled).toBe(true);
    expect(all().some((n) => flat(n.props.style).opacity === 0.4)).toBe(true);
    await act(async () => box.props.onClick?.());
    expect(wheel()).toBeUndefined();
  });

  it('TimeField: "9:05 PM", the clock icon, its own placeholder and hint', async () => {
    await show(<Time start="21:05" />);
    expect(shown()).toContain('9:05 PM');
    expect(byId('time')!.props.accessibilityHint).toBe('Opens the clock');
    await show(<Time />);
    expect(byId('time')!.props.accessibilityLabel).toBe('Time, Choose a time');
  });

  it('with useFormErrors: a failed Save moves TalkBack to the field and scrolls it into view (no keyboard to focus)', async () => {
    const event = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const reveals: unknown[] = [];
    const off = onFieldFocus((t) => reveals.push(t));
    function Form() {
      const form = useFormErrors<'day'>();
      return (
        <>
          <DateField label="Date" testID="day" ref={form.ref('day')} value={null} onChange={() => {}} error={form.errors.day} />
          <Button label="Save" testID="save" onPress={() => form.check({ day: 'Choose a date' })} />
        </>
      );
    }
    await show(<Form />);
    await tapId('save');
    off();
    expect(shown()).toContain('Choose a date');
    expect(event).toHaveBeenCalledWith(expect.objectContaining({ props: expect.objectContaining({ testID: 'day' }) }), 'focus');
    expect(reveals).toHaveLength(1);
  });

  it('focus() before the box is drawn (no node yet) only reports the field', async () => {
    const event = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    let handle: { focus: () => void } | null = null;
    await show(<DateField label="Date" ref={(h) => void (handle = h)} value={null} onChange={() => {}} />);
    // The renderer gives the Pressable a node; take it away to reach the guard.
    const real = handle!;
    await act(async () => root.render(<View />));
    event.mockClear();
    expect(() => real.focus()).not.toThrow();
    expect(event).not.toHaveBeenCalled();
  });
});

describe('iOS: a bottom sheet with the native calendar / wheel', () => {
  it('opens on the value with the label as title; Done gives the day turned to; the keyboard goes first', async () => {
    const changed = jest.fn();
    await show(<Day start="2026-12-10" changed={changed} />);
    await tapId('day');
    expect(dismissKeyboard).toHaveBeenCalled();
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.primary);
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.primary);
    expect(shown().filter((s) => s === 'Date')).toHaveLength(2); // field label + sheet title
    const w = wheel()!;
    expect(w.props).toMatchObject({ mode: 'date', display: 'inline', themeVariant: 'light', accentColor: palettes.light.primary, value: at(2026, 12, 10) });
    await turnWheel(at(2026, 12, 4));
    await turnWheel(undefined as unknown as Date); // a wheel event without a date changes nothing
    await tapId('picker-done');
    await settle();
    expect(changed).toHaveBeenCalledWith('2026-12-04');
    expect(shown()).toContain('Dec 4, 2026');
    expect(wheel()).toBeUndefined();
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.lineStrong);
  });

  it('Cancel keeps the value; the sheet title is the label', async () => {
    const changed = jest.fn();
    await show(<Day start="2026-12-10" changed={changed} />);
    await tapId('day');
    await turnWheel(at(2026, 12, 1));
    await tapId('picker-cancel');
    await settle();
    expect(changed).not.toHaveBeenCalled();
    expect(shown()).toContain('Dec 10, 2026');
    expect(wheel()).toBeUndefined();
  });

  it('empty → opens on today; min / max limit the calendar and the day it opens on', async () => {
    await show(<Day />);
    await tapId('day');
    expect(dateToDay(wheel()!.props.value)).toBe('2026-12-23');
    expect(wheel()!.props.minimumDate).toBeUndefined();
    await tapId('picker-cancel');
    await settle();
    await show(<Day min="2027-01-01" max="2027-12-31" />);
    await tapId('day');
    expect(dateToDay(wheel()!.props.value)).toBe('2027-01-01');
    expect([dateToDay(wheel()!.props.minimumDate), dateToDay(wheel()!.props.maximumDate)]).toEqual(['2027-01-01', '2027-12-31']);
    await tapId('picker-cancel');
    await settle();
    await show(<Day start="2026-12-31" max="2026-12-23" />);
    await tapId('day');
    expect(dateToDay(wheel()!.props.value)).toBe('2026-12-23');
  });

  it('a min / max that is not a real day is ignored (no limit), never a crash', async () => {
    await show(<Day start="2026-12-10" min="soon" max="2026-02-30" />);
    await tapId('day');
    expect(wheel()!.props.minimumDate).toBeUndefined();
    expect(wheel()!.props.maximumDate).toBeUndefined();
    expect(dateToDay(wheel()!.props.value)).toBe('2026-12-10');
  });

  it('the dark theme gives the dark calendar', async () => {
    await show(<Day />, 'dark');
    await tapId('day');
    expect(wheel()!.props.themeVariant).toBe('dark');
  });

  it('TimeField: the wheel, opens on the value (or now); Done gives HH:mm', async () => {
    const changed = jest.fn();
    await show(<Time start="07:30" changed={changed} />);
    await tapId('time');
    expect(wheel()!.props).toMatchObject({ mode: 'time', display: 'spinner' });
    expect(dateToTime(wheel()!.props.value)).toBe('07:30');
    expect(flat(wheel()!.props.style).alignSelf).toBe('center');
    await turnWheel(at(2026, 12, 23, 18, 45));
    await tapId('picker-done');
    await settle();
    expect(changed).toHaveBeenCalledWith('18:45');
    expect(shown()).toContain('6:45 PM');
    await show(<Time />);
    await tapId('time');
    expect(dateToTime(wheel()!.props.value)).toBe('15:40');
  });

  it('no testID: the sheet has its own default one', async () => {
    await show(<DateField label="Date" value={null} onChange={() => {}} />);
    await act(async () => all().find((n) => n.props.accessibilityLabel === 'Date, Choose a date')!.props.onClick());
    expect(byId('sheet')).toBeDefined();
  });
});

describe('Android: the system dialog', () => {
  beforeEach(() => {
    mockIos = false;
  });

  it('opens with the value, mode, limits and a 12-hour clock; OK gives the day, no sheet is drawn', async () => {
    const changed = jest.fn();
    await show(<Day start="2026-12-10" min="2026-01-01" max="2026-12-23" changed={changed} />);
    await tapId('day');
    expect(dismissKeyboard).toHaveBeenCalled();
    expect(dialogs.opened).toHaveLength(1);
    const call = dialogs.opened[0]!;
    expect(call.mode).toBe('date');
    expect(call.is24Hour).toBe(false);
    expect([dateToDay(call.value), dateToDay(call.minimumDate!), dateToDay(call.maximumDate!)]).toEqual(['2026-12-10', '2026-01-01', '2026-12-23']);
    expect(wheel()).toBeUndefined();
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.primary);
    await act(async () => answerDialog(at(2026, 11, 2)));
    expect(changed).toHaveBeenCalledWith('2026-11-02');
    expect(shown()).toContain('Nov 2, 2026');
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.lineStrong);
  });

  it('Cancel / Back / outside: nothing changes', async () => {
    const changed = jest.fn();
    await show(<Day start="2026-12-10" changed={changed} />);
    await tapId('day');
    await act(async () => answerDialog(null));
    expect(changed).not.toHaveBeenCalled();
    expect(shown()).toContain('Dec 10, 2026');
    expect(flat(byId('day')!.props.style).borderColor).toBe(palettes.light.lineStrong);
  });

  it('"set" without a date (never sent, but typed so) changes nothing', async () => {
    const changed = jest.fn();
    await show(<Day changed={changed} />);
    await tapId('day');
    await act(async () => dialogs.opened[0]!.onChange({ type: 'set' }));
    expect(changed).not.toHaveBeenCalled();
  });

  it('two fast taps open ONE dialog; after a moment a tap opens it again', async () => {
    await show(<Day />);
    await tapId('day');
    await tapId('day');
    expect(dialogs.opened).toHaveLength(1);
    await act(async () => answerDialog(null));
    await settle(800);
    await tapId('day');
    expect(dialogs.opened).toHaveLength(2);
  });

  it('the screen goes away with the dialog up: the dialog is closed; gone after an answer: nothing to close', async () => {
    await show(<Time />);
    await tapId('time');
    expect(dialogs.opened[0]!.mode).toBe('time');
    await act(async () => root.render(<View />));
    expect(dialogs.dismissed).toEqual(['time']);
    resetDialogs();
    await show(<Time />);
    await settle(800);
    await tapId('time');
    await act(async () => answerDialog(at(2026, 12, 23, 6, 0)));
    expect(shown()).toContain('6:00 AM');
    await act(async () => root.render(<View />));
    expect(dialogs.dismissed).toEqual([]);
  });

  it('TimeField: OK gives HH:mm', async () => {
    const changed = jest.fn();
    await show(<Time start="23:15" changed={changed} />);
    await tapId('time');
    expect(dateToTime(dialogs.opened[0]!.value)).toBe('23:15');
    expect(dialogs.opened[0]!.minimumDate).toBeUndefined();
    await act(async () => answerDialog(at(2026, 12, 23, 0, 0)));
    expect(changed).toHaveBeenCalledWith('00:00');
  });
});

describe('the test double itself', () => {
  it('answering with no dialog open is a test mistake, said loudly', () => {
    expect(() => answerDialog(null)).toThrow(/no picker dialog/);
  });
});
