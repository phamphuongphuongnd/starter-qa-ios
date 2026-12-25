/**
 * The whole kit (the /dev/ui gallery) renders in both themes at 100 % / 200 % text and on 320 dp / tablet widths; the
 * behaviour the screens rely on: toggles, errors on Save, sliders, dialogs, sheets, menus, toasts.
 */
import { act, useState, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { act as liveAct, endTest } from '@/navigation/testing/liveAct';
import { palettes, ThemeProvider, type Scheme } from '@/theme';

import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Icon,
  ListRow,
  Menu,
  OpacitySlider,
  SearchField,
  Segmented,
  Slider,
  StepBar,
  Switch,
  TabBar,
  TabRail,
  TextField,
  ToastHost,
  Txt,
  hideToast,
  liftToast,
  showToast,
  useFormErrors,
} from '..';
import { GalleryPart, PARTS } from '../dev/Gallery';
import { stepAt } from '../Feedback';
import { loadedIconGroups } from '../icons/Icon';
import { menuPlace } from '../Menu';
import { dialogStacked } from '../Overlays';
import { valueAt } from '../Slider';
import { estimateWidestAtBase, tabBarHeight, tabLabelFont } from '../tabLabel';

jest.mock('expo-router', () => ({ usePreventRemove: jest.fn(), useFocusEffect: jest.fn(), useIsFocused: () => true, router: { back: jest.fn(), push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: unknown }) => children,
  GestureHandlerRootView: ({ children }: { children: unknown }) => children,
  usePanGesture: () => ({}),
}));
const mockBuzz = jest.fn();
jest.mock('expo-haptics', () => ({
  selectionAsync: () => Promise.resolve(),
  notificationAsync: (x: unknown) => (mockBuzz(x), Promise.resolve()),
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));

const mockWin = { width: 360, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWin.width, height: 800, scale: 2, fontScale: mockWin.fontScale }),
}));

const os = RN.Platform.OS;
/** jest runs as iOS. */
const onAndroid = () => void (RN.Platform.OS = 'android');
afterEach(() => void (RN.Platform.OS = os));

let root: Root | null = null;
async function render(el: ReactElement, scheme: Scheme = 'light'): Promise<TestInstance> {
  root = createRoot();
  await liveAct(async () => root!.render(<ThemeProvider mode={scheme}>{el}</ThemeProvider>));
  return root.container;
}
afterEach(async () => {
  await endTest();
  act(() => root?.unmount());
  root = null;
  mockWin.width = 360;
  mockWin.fontScale = 1;
  mockBuzz.mockClear();
  hideToast();
  jest.restoreAllMocks();
});

const flat = (style: unknown) => (RN.StyleSheet.flatten(style as RN.StyleProp<RN.ViewStyle>) ?? {}) as Record<string, unknown>;
function texts(node: TestInstance | string): string[] {
  return typeof node === 'string' ? [node] : node.children.flatMap((c) => texts(c as TestInstance | string));
}
const byLabel = (node: TestInstance, label: string) => node.queryAll((n) => n.props.accessibilityLabel === label && typeof n.type === 'string');
const withBg = (node: TestInstance, color: string) => node.queryAll((n) => n.type === 'View' && flat(n.props.style).backgroundColor === color);
const press = (n: TestInstance) => act(async () => n.props.onClick());

describe('gallery: every component', () => {
  const cases = (['light', 'dark'] as const).flatMap((scheme) => [
    { scheme, width: 320, fontScale: 1 },
    { scheme, width: 320, fontScale: 2 },
    { scheme, width: 411, fontScale: 1.3 },
    { scheme, width: 1024, fontScale: 1 },
  ]);
  it.each(cases)('renders $scheme $width dp × $fontScale', async ({ scheme, width, fontScale }) => {
    mockWin.width = width;
    mockWin.fontScale = fontScale;
    for (const part of PARTS) {
      const c = await render(<GalleryPart part={part} />, scheme);
      expect([part, c.children.length > 0]).toEqual([part, true]);
      // Every control is at least 48 dp high by its own minimum (hitSlop does not count for TalkBack).
      const small = c
        .queryAll((n) => typeof n.type === 'string' && (typeof n.props.onClick === 'function' || typeof n.props.onResponderGrant === 'function') && n.props.accessible !== false && n.type !== 'TextInput')
        .filter((n) => {
          const s = flat(n.props.style);
          const h = Math.max(Number(s.minHeight) || 0, Number(s.height) || 0);
          // Cards and dock buttons get their height from what is inside (picture, 44 + label).
          return h > 0 && h < 48;
        });
      expect(small.map((n) => n.props.accessibilityLabel)).toEqual([]);
      act(() => root!.unmount());
      root = null;
    }
    // The first case also loads every module (a busy machine took > 5 s).
  }, 30_000);

  it('every pressable has a name for screen readers', async () => {
    for (const part of PARTS) {
      const c = await render(<GalleryPart part={part} />);
      const silent = c.queryAll((n) => typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false && !n.props.accessibilityLabel);
      expect([part, silent.length]).toEqual([part, 0]);
      act(() => root!.unmount());
      root = null;
    }
  });
});

describe('icons', () => {
  it('only the group in use is read', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('../icons/Icon') as typeof import('../icons/Icon');
      expect(fresh.loadedIconGroups()).toEqual([]);
      fresh.iconPaths('home');
      fresh.iconPaths('gear');
      expect(fresh.loadedIconGroups()).toEqual(['core']);
      fresh.iconPaths('lock');
      expect(fresh.loadedIconGroups()).toEqual(['core', 'draw']);
    });
    expect(loadedIconGroups().length).toBeGreaterThan(0);
  });

  it('is hidden from screen readers', async () => {
    const c = await render(<Icon name="home" color={palettes.light.ink} />);
    expect(c.queryAll((n) => n.props.importantForAccessibility === 'no-hide-descendants').length).toBeGreaterThan(0);
  });
});

describe('controls', () => {
  it('primary button: cherry with ink label; disabled is announced and does nothing', async () => {
    const go = jest.fn();
    const c = await render(<Button label="Start drawing" onPress={go} />);
    expect(withBg(c, palettes.light.primary)).toHaveLength(1);
    await press(byLabel(c, 'Start drawing')[0]!);
    expect(go).toHaveBeenCalledTimes(1);
    act(() => root!.unmount());
    const d = await render(<Button label="Busy" loading onPress={go} />);
    expect(byLabel(d, 'Busy')[0]!.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  });

  it('B-14: a button label draws in the WHOLE slack box (centred), the measuring copy keeps the pad — "Add photo" never shows as "Add"', async () => {
    const c = await render(<Button label="Add photo" icon="image" variant="secondary" onPress={() => {}} />);
    const copies = c.queryAll((n) => n.type === 'Text' && texts(n).join('') === 'Add photo');
    const [measure, shown] = copies.map((n) => flat(n.props.style));
    expect(measure!.opacity).toBe(0);
    expect(measure!.paddingHorizontal).toBeGreaterThan(0);
    expect(shown!.paddingHorizontal).toBe(0);
    expect(shown!.textAlign).toBe('center');
    // The whole box: a full-width copy in an absolute-fill holder, centred up and down too (A005-B127).
    expect(shown!.width).toBe('100%');
    const holder = c.queryAll((n) => typeof n.type === 'string' && n.type === 'View' && n.children.includes(copies[1]!))[0]!;
    expect(flat(holder.props.style)).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center' });
  });

  it.each([1, 2])('B-30 (A011): an icon keeps room from the button edge at big text (font scale %s)', async (fontScale) => {
    mockWin.fontScale = fontScale;
    const c = await render(<Button label="Turn off the alarm now" icon="trash" variant="danger" block onPress={() => {}} />);
    const box = c.queryAll((n) => typeof n.type === 'string' && n.type === 'View' && flat(n.props.style).minHeight === 52)[0]!;
    const st = flat(box.props.style);
    const pull = c.queryAll((n) => typeof n.type === 'string' && n.type === 'View' && flat(n.props.style).marginRight !== undefined)[0]!;
    if (fontScale === 2) {
      expect(st.paddingLeft).toBeGreaterThanOrEqual(12); // was 6 dp: the icon touched the edge
      expect(Math.abs(flat(pull.props.style).marginRight as number)).toBe(0); // no pull into a label that fills its box
    } else {
      expect(st.paddingLeft).toBe(st.paddingRight); // look at 100 % unchanged
      expect(flat(pull.props.style).marginRight).toBeLessThan(0);
    }
  });

  it('chips: a multi chip is a checkbox, a single one says it is selected', async () => {
    const c = await render(
      <>
        <Chip label="All" selected onPress={() => {}} />
        <Chip label="Animals" kind="multi" selected onPress={() => {}} />
        <Chip label="Filters" badge={2} onPress={() => {}} />
      </>,
    );
    expect(byLabel(c, 'All')[0]!.props.accessibilityState).toMatchObject({ selected: true });
    expect(byLabel(c, 'Animals')[0]!.props).toMatchObject({ accessibilityRole: 'checkbox', accessibilityState: { checked: true } });
    expect(byLabel(c, 'Filters, 2')).toHaveLength(1);
  });

  it('segmented: side by side at 100 %, stacked when the labels need the width', async () => {
    const seg = (
      <Segmented
        options={[
          { value: 'a', label: 'All' },
          { value: 'b', label: 'Favorites' },
        ]}
        value="a"
        onChange={() => {}}
      />
    );
    const dir = (c: TestInstance) => flat(c.queryAll((n) => n.props.accessibilityRole === 'radiogroup' && n.type === 'View')[0]!.props.style).flexDirection;
    expect(dir(await render(seg))).toBe('row');
    act(() => root!.unmount());
    mockWin.width = 320;
    mockWin.fontScale = 2;
    expect(dir(await render(seg))).toBeUndefined();
  });

  it('Txt stops growing at 200 %', async () => {
    const c = await render(<Txt>Hello</Txt>);
    expect(c.queryAll((n) => n.type === 'Text')[0]!.props.maxFontSizeMultiplier).toBe(2);
  });
});

describe('sliders', () => {
  it('valueAt: on the step grid, inside the range', () => {
    expect(valueAt(50, 100, 0, 10, 1)).toBe(5);
    expect(valueAt(-20, 100, 10, 100, 1)).toBe(10);
    expect(valueAt(999, 100, 10, 100, 1)).toBe(100);
    expect(valueAt(33, 100, 0, 1, 0.1)).toBe(0.3);
    expect(valueAt(10, 0, 5, 9, 1)).toBe(5);
  });

  it('stepAt: equal shares of the bar', () => {
    expect([0, 19, 20, 99, 140].map((x) => stepAt(x, 100, 5))).toEqual([0, 0, 1, 4, 4]);
  });

  it('screen readers move it by the a11y step and hear the formatted value', async () => {
    const change = jest.fn();
    const done = jest.fn();
    const c = await render(<OpacitySlider value={70} min={10} max={100} a11yStep={10} onChange={change} onCommit={done} accessibilityLabel="Opacity" format={(v) => `${v} %`} />);
    const s = byLabel(c, 'Opacity')[0]!;
    expect(s.props).toMatchObject({ accessibilityRole: 'adjustable', accessibilityValue: { min: 10, max: 100, now: 70, text: '70 %' } });
    await act(async () => s.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(change).toHaveBeenCalledWith(60);
    expect(done).toHaveBeenCalledWith(60);
  });

  const swipeOn = (c: TestInstance, label: string) => (actionName: string) => act(async () => byLabel(c, label)[0]!.props.onAccessibilityAction({ nativeEvent: { actionName } }));

  it('TalkBack: the slider says the value itself, once, the last one of swipes in a row, also when its screen is slow', async () => {
    onAndroid();
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    say.mockClear();
    const done = jest.fn();
    // `value` stays at 70: the screen has not rendered the new one yet.
    const c = await render(<OpacitySlider value={70} min={10} max={100} a11yStep={10} onChange={() => {}} onCommit={done} accessibilityLabel="Opacity" format={(v) => `${v} %`} />);
    // The empty text keeps React Native from telling TalkBack the value by itself, 200 ms after the swipe, ready or not.
    expect(byLabel(c, 'Opacity')[0]!.props.accessibilityValue).toEqual({ min: 10, max: 100, now: 70, text: '' });
    const swipe = swipeOn(c, 'Opacity');
    jest.useFakeTimers();
    try {
      await swipe('decrement');
      await swipe('decrement');
      await swipe('decrement');
      expect(done.mock.calls).toEqual([[60], [50], [40]]);
      expect(say).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1000);
      expect(say.mock.calls).toEqual([['40 %']]);
      await swipe('increment');
      act(() => root!.unmount());
      root = null;
      jest.advanceTimersByTime(1000);
      expect(say).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('VoiceOver reads the value by itself: nothing is announced', async () => {
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    say.mockClear();
    const c = await render(<Slider value={5} min={1} max={10} onChange={() => {}} accessibilityLabel="Detail" />);
    expect(byLabel(c, 'Detail')[0]!.props.accessibilityValue).toEqual({ min: 1, max: 10, now: 5, text: '5' });
    jest.useFakeTimers();
    try {
      await swipeOn(c, 'Detail')('increment');
      jest.advanceTimersByTime(1000);
      expect(say).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('slider and step bar keep the touch from the page under them', async () => {
    const c = await render(
      <>
        <Slider value={1} min={0} max={10} onChange={() => {}} accessibilityLabel="Detail" />
        <StepBar count={5} index={1} onChange={() => {}} accessibilityLabel="Step 2 of 5" />
      </>,
    );
    expect(byLabel(c, 'Detail')[0]!.props.onResponderTerminationRequest()).toBe(false);
    expect(byLabel(c, 'Step 2 of 5')[0]!.props.accessibilityRole).toBe('adjustable');
  });
});

describe('text inside text', () => {
  const isText = (n: TestInstance) => typeof n.type === 'string' && /Text$/.test(n.type) && n.type !== 'TextInput';
  const size = (n: TestInstance) => ({ max: n.props.maxFontSizeMultiplier, fontSize: flat(n.props.style).fontSize, lineHeight: flat(n.props.style).lineHeight });

  it('nowhere in the kit does text inside text have another limit than the text around it', async () => {
    let nested = 0;
    for (const part of PARTS) {
      const c = await render(<GalleryPart part={part} />);
      for (const outer of c.queryAll(isText)) {
        for (const inner of outer.queryAll((n) => n !== outer && isText(n))) {
          nested++;
          expect([texts(inner).join(''), size(inner).max]).toEqual([texts(inner).join(''), size(outer).max]);
        }
      }
      act(() => root!.unmount());
      root = null;
    }
    expect(nested).toBeGreaterThan(0);
  });
});

describe('text inputs', () => {
  it.each([
    [1, 48],
    [1.5, 48],
    [2, 58],
    [3, 58],
  ])('at text size %s the input is high enough for its letters (a swipe on it scrolls the page)', async (fontScale, minHeight) => {
    mockWin.fontScale = fontScale;
    const c = await render(
      <>
        <TextField label="Name" />
        <SearchField value="cat" onChangeText={() => {}} placeholder="Search" />
      </>,
    );
    for (const label of ['Name', 'Search']) {
      const style = RN.StyleSheet.flatten(byLabel(c, label)[0]!.props.style);
      expect(style.minHeight).toBe(minHeight);
      expect(style.lineHeight).toBeUndefined();
    }
  });
});

describe('switches with a screen reader', () => {
  const toggles: [string, (on: boolean, set: (v: boolean) => void) => ReactElement][] = [
    ['Switch', (on, set) => <Switch value={on} onValueChange={set} accessibilityLabel="It" />],
    ['ListRow (Settings)', (on, set) => <ListRow title="It" switchValue={on} onSwitch={set} />],
  ];

  it.each(toggles)('%s: TalkBack hears the new state after a press, and only then', async (_, toggle) => {
    onAndroid();
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    say.mockClear();
    let set = (_v: boolean) => {};
    let locked = false;
    function Screen() {
      const [on, setOn] = useState(false);
      set = setOn;
      return toggle(on, (v) => void (locked || setOn(v)));
    }
    const c = await render(<Screen />);
    const it = () => byLabel(c, 'It')[0]!;
    // Changed by something else.
    await act(async () => set(true));
    await act(async () => set(false));
    expect(say).not.toHaveBeenCalled();
    await press(it());
    expect(it().props.accessibilityState.checked).toBe(true);
    await press(it());
    expect(say.mock.calls).toEqual([['On'], ['Off']]);
    // A press that changes nothing.
    locked = true;
    await press(it());
    expect(say).toHaveBeenCalledTimes(2);
  });

  it('VoiceOver reads it by itself', async () => {
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    say.mockClear();
    function Screen() {
      const [on, setOn] = useState(false);
      return <Switch value={on} onValueChange={setOn} accessibilityLabel="It" />;
    }
    await press(byLabel(await render(<Screen />), 'It')[0]!);
    expect(say).not.toHaveBeenCalled();
  });
});

describe('what a screen reader says for a text input', () => {
  const inputs = (c: TestInstance) => c.queryAll((n) => n.type === 'TextInput');
  const labels = (c: TestInstance) => inputs(c).map((n) => n.props.accessibilityLabel);
  const fields = (
    <>
      <TextField label="Name" value="My cat" error="Already used" />
      <TextField label="Note" value="" placeholder="Optional" help="Up to 200 letters" />
      <TextField label="Password" value="hunter2" password />
      <SearchField value="cat" onChangeText={() => {}} placeholder="Search" />
      <SearchField value="" onChangeText={() => {}} placeholder="Find" />
    </>
  );

  it('Android: the label and what is in it, the error as the hint; an empty one by its label; never a password, hidden or shown', async () => {
    onAndroid();
    const c = await render(fields);
    expect(labels(c)).toEqual(['Name, My cat', 'Note', 'Password', 'Search, cat', 'Find']);
    expect(inputs(c).map((n) => n.props.accessibilityHint)).toEqual(['Already used', 'Up to 200 letters', undefined, undefined, undefined]);
    await press(byLabel(c, 'Show password')[0]!);
    expect(inputs(c)[2]!.props.secureTextEntry).toBe(false);
    expect(labels(c)[2]).toBe('Password');
  });

  it('iOS: the label alone, VoiceOver adds the text by itself', async () => {
    expect(labels(await render(fields))).toEqual(['Name', 'Note', 'Password', 'Search', 'Find']);
  });

  it('Android: the label keeps still while typing, and has the new text once the keyboard is closed or the field is left', async () => {
    onAndroid();
    let closed = () => {};
    jest.spyOn(RN.Keyboard, 'addListener').mockImplementation(((name: string, f: () => void) => {
      if (name === 'keyboardDidHide') closed = f;
      return { remove: () => {} };
    }) as never);
    const typed = jest.fn();
    function Form() {
      const [name, setName] = useState('My cat');
      const [find, setFind] = useState('cat');
      return (
        <>
          <TextField label="Name" value={name} onChangeText={(v) => (typed(v), setName(v))} />
          <SearchField value={find} onChangeText={setFind} placeholder="Search" />
        </>
      );
    }
    const c = await render(<Form />);
    const on = async (i: number, event: string, arg: unknown = {}) => act(async () => inputs(c)[i]!.props[event](arg));
    for (const [i, label] of [[0, 'Name'], [1, 'Search']] as const) {
      await on(i, 'onFocus');
      expect(labels(c)[i]).toBe(label);
      await on(i, 'onChangeText', 'A');
      expect(labels(c)[i]).toBe(label);
      // Back closes the keyboard, the field stays focused.
      await act(async () => closed());
      expect(labels(c)[i]).toBe(`${label}, A`);
      await on(i, 'onChangeText', 'AB');
      expect(labels(c)[i]).toBe(label);
      await on(i, 'onBlur');
      expect(labels(c)[i]).toBe(`${label}, AB`);
    }
    expect(typed.mock.calls).toEqual([['A'], ['AB']]);
  });
});

describe('errors on Save (A001 B-176)', () => {
  function Form({ save }: { save: () => void }) {
    const form = useFormErrors<'title' | 'note'>();
    return (
      <>
        <TextField label="Title" ref={form.ref('title')} error={form.errors.title} onChangeText={() => form.clear('title')} />
        <TextField label="Note" ref={form.ref('note')} error={form.errors.note} />
        <Button label="Save" testID="save" onPress={() => form.check({ title: 'Add a title', note: null }) && save()} />
      </>
    );
  }
  it('stays tappable; shows the error, focuses the field, buzzes and reads it out; typing clears it', async () => {
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const focus = jest.spyOn(RN.TextInput.prototype as unknown as { focus: () => void }, 'focus').mockImplementation(() => {});
    const save = jest.fn();
    const c = await render(<Form save={save} />);
    const button = byLabel(c, 'Save')[0]!;
    expect(button.props.accessibilityState).toMatchObject({ disabled: false });
    await press(button);
    expect(save).not.toHaveBeenCalled();
    expect(texts(c)).toContain('Add a title');
    expect(focus).toHaveBeenCalled();
    expect(say).toHaveBeenCalledWith('Add a title');
    expect(mockBuzz).toHaveBeenCalledWith('error');
    await act(async () => c.queryAll((n) => n.type === 'TextInput')[0]!.props.onChangeText('x'));
    expect(texts(c)).not.toContain('Add a title');
  });
});

describe('empty state', () => {
  it('its button is in the middle: no column, where the button would go to the left edge by itself', async () => {
    const c = await render(
      <EmptyState title="Nothing here yet">
        <Button label="Show all" onPress={() => {}} />
      </EmptyState>,
    );
    const box = flat(byLabel(c, 'Show all')[0]!.parent!.props.style);
    expect([box.flexDirection, box.justifyContent, box.alignSelf]).toEqual(['row', 'center', 'stretch']);
  });
});

describe('overlays', () => {
  it('dialog: safe action first, red action last; stacked from 130 % text', async () => {
    const yes = jest.fn();
    const c = await render(<ConfirmDialog visible title="Delete this drawing?" confirmLabel="Delete" destructive onCancel={() => {}} onConfirm={yes} />);
    const buttons = c.queryAll((n) => n.props.accessibilityRole === 'button' && !!n.props.accessibilityLabel && typeof n.type === 'string');
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual(['Cancel', 'Delete']);
    expect(withBg(c, palettes.light.dangerInk)).toHaveLength(1);
    await press(buttons[1]!);
    expect(yes).toHaveBeenCalled();
    expect([dialogStacked(1, 360), dialogStacked(1.2999999, 411)]).toEqual([false, true]);
  });

  it('menu opens under its trigger, above it near the bottom, never off the side', () => {
    const win = { width: 360, height: 800 };
    const insets = { top: 24, bottom: 16 };
    expect(menuPlace({ x: 310, y: 60, width: 48, height: 48 }, win, insets, 'right', 210)).toMatchObject({ left: 142, top: 108 });
    expect(menuPlace({ x: 300, y: 60, width: 48, height: 48 }, win, insets, 'left', 210)).toMatchObject({ left: 142 });
    expect(menuPlace({ x: 10, y: 700, width: 48, height: 48 }, win, insets, 'left', 210)).toMatchObject({ bottom: 100 });
  });

  it('menu is closed until the trigger opens it', async () => {
    const c = await render(<Menu items={[{ key: 'a', label: 'Design info', onPress: () => {} }]} trigger={(open) => <Button label="More" onPress={open} />} />);
    expect(texts(c)).not.toContain('Design info');
  });
});

describe('toast', () => {
  it('sits above what the screen asks for, and leaves after 2 s', async () => {
    jest.useFakeTimers();
    try {
      jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
      const c = await render(<ToastHost />);
      let off = () => {};
      await act(async () => {
        off = liftToast(84);
        showToast({ message: 'Saved to My art' });
      });
      expect(texts(c)).toContain('Saved to My art');
      const bottom = () => c.queryAll((n) => n.type === 'View' && flat(n.props.style).marginBottom != null).map((n) => flat(n.props.style).marginBottom);
      expect(bottom()).toEqual([84 + 16]);
      await act(async () => off());
      expect(bottom()).toEqual([16 + 16]);
      await act(async () => {
        await Promise.resolve();
        jest.advanceTimersByTime(2100);
      });
      expect(texts(c)).not.toContain('Saved to My art');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('tab bar', () => {
  it('labels follow the text size as far as a quarter of the width allows, never under 9', () => {
    expect(tabLabelFont(90, 1, 40).fontSize).toBe(11);
    expect(tabLabelFont(97, 2, 40).fontSize).toBe(19.8);
    expect(tabLabelFont(80, 2, 40).fontSize).toBe(19.8);
    expect(tabLabelFont(80, 2, 60).fontSize).toBe(13.3);
    expect(tabLabelFont(40, 1, 60).fontSize).toBe(9);
    expect(estimateWidestAtBase(['Home', 'Library'])).toBeCloseTo(55.44);
    expect(tabBarHeight(25, 72)).toBe(83);
  });

  it('every tab, Settings last, the open one selected; the same in the rail', async () => {
    const pick = jest.fn();
    const c = await render(<TabBar active="index" onSelect={pick} />);
    const tabs = c.queryAll((n) => n.props.accessibilityRole === 'tab' && typeof n.type === 'string');
    expect(tabs.map((n) => [n.props.accessibilityLabel, n.props.accessibilityState.selected])).toEqual([
      ['Home', true],
      ['Settings', false],
    ]);
    await press(tabs[1]!);
    expect(pick).toHaveBeenCalledWith('settings');
    act(() => root!.unmount());
    const r = await render(<TabRail active="settings" onSelect={pick} />);
    const rail = r.queryAll((n) => n.props.accessibilityRole === 'tab' && typeof n.type === 'string');
    expect(rail.map((n) => n.props.accessibilityLabel)).toEqual(['Home', 'Settings']);
    expect(rail[1]!.props.accessibilityState.selected).toBe(true);
  });
});

