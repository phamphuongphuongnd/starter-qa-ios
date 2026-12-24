/**
 * White-box, branch by branch (2026-12-23, src/ui to 100 % of the branches that can run): each test names the branch it
 * takes (file:line, which side) and checks what a person sees or hears there — the look, what a screen reader says, what
 * a tap does. The overlays and the keyboard have their own files (branchesOverlays / branchesKeyboard), AppRoot too.
 */
import { act, useRef, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import { act as liveAct, endTest } from '@/navigation/testing/liveAct';
import { forceBars, palettes, THEMES, ThemeProvider, type Scheme } from '@/theme';

import {
  ActionCard,
  AppBar,
  Bubble,
  Button,
  ButtonRow,
  Card,
  Chip,
  ColorSwatch,
  EmptyState,
  FieldCell,
  FieldRow,
  IconButton,
  IconText,
  LevelDots,
  LinkText,
  ListGroup,
  ListRow,
  Menu,
  Note,
  OpacitySlider,
  ProgressBar,
  ProgressRing,
  RadioRow,
  SectionHeader,
  Segmented,
  SelectField,
  Slider,
  StackHeader,
  StepBar,
  Switch,
  TabBar,
  TabHeader,
  TabRail,
  Tag,
  TextField,
  ToastHost,
  Txt,
  useFocusOnOpen,
  useFormErrors,
  type TextInputRef,
  hideToast,
  showToast,
  Spinner,
} from '..';
import { installCrashHandler, isCrashed, clearCrash } from '../Crash';
import { FocusOutline } from '../Button';
import { SlackText } from '../wrapSlack';
import { useSheetGate } from '../sheetGate';
import { resetToast, ToastCard } from '../Toast';

jest.mock('expo-router', () => ({ usePreventRemove: jest.fn(), useFocusEffect: jest.fn(), useIsFocused: () => true, router: { back: jest.fn(), push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 8, right: 4 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
const mockTick = jest.fn();
jest.mock('expo-haptics', () => ({
  selectionAsync: () => (mockTick(), Promise.resolve()),
  notificationAsync: () => Promise.resolve(),
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
const mockWin = { width: 360, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWin.width, height: 800, scale: 2, fontScale: mockWin.fontScale }),
}));

/** Views answer where they are (Menu, sliders). */
const native = jest.requireActual<{ default: { measureInWindow: jest.Mock } }>('@react-native/jest-preset/jest/MockNativeMethods').default;

const light = palettes.light;
const fixed = THEMES.light.fixed;

let root: Root | null = null;
async function render(el: ReactElement, scheme: Scheme = 'light'): Promise<TestInstance> {
  if (root) act(() => root!.unmount());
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
  mockTick.mockClear();
  native.measureInWindow.mockReset();
  resetToast();
  jest.restoreAllMocks();
});

const flat = (style: unknown) => (RN.StyleSheet.flatten(style as RN.StyleProp<RN.ViewStyle>) ?? {}) as Record<string, unknown>;
function texts(node: TestInstance | string): string[] {
  return typeof node === 'string' ? [node] : node.children.flatMap((c) => texts(c as TestInstance | string));
}
const hosts = (c: TestInstance, pred: (n: TestInstance) => boolean) => c.queryAll((n) => typeof n.type === 'string' && pred(n));
const byLabel = (c: TestInstance, label: string) => hosts(c, (n) => n.props.accessibilityLabel === label)[0]!;
const byRole = (c: TestInstance, role: string) => hosts(c, (n) => n.props.accessibilityRole === role);
const withBg = (c: TestInstance, color: string) => hosts(c, (n) => n.type === 'View' && flat(n.props.style).backgroundColor === color);
/** Colour of the drawn text `s` (the last copy: SlackText draws an invisible measuring copy first). */
const textColor = (c: TestInstance, s: string) => flat(hosts(c, (n) => n.type === 'Text' && texts(n).join('') === s).at(-1)!.props.style).color;
const press = (n: TestInstance) => act(async () => n.props.onClick());
const touch = (pageX = 0, pageY = 0) => ({ persist() {}, currentTarget: { measure() {} }, nativeEvent: { touches: [], changedTouches: [], pageX, pageY, locationX: pageX, timestamp: 0 } });
/** A finger down on a Pressable (it shows its pressed look) — and up again. */
const fingerDown = (n: TestInstance) => act(async () => n.props.onResponderGrant(touch()));
const fingerUp = (n: TestInstance) => act(async () => n.props.onResponderRelease(touch()));
const focus = (n: TestInstance) => act(async () => n.props.onFocus({}));
const blur = (n: TestInstance) => act(async () => n.props.onBlur({}));
const place = (x: number, y: number, w: number, h: number) => native.measureInWindow.mockImplementation((cb: (...a: number[]) => void) => cb(x, y, w, h));

// ------------------------------------------------------------------------------------------------ Txt, IconText, SlackText

describe('Txt / IconText / SlackText', () => {
  it('Txt:18 lineHeight undefined in the style (cond false): the text keeps no line height, iOS centres it', async () => {
    mockWin.fontScale = 2;
    const c = await render(<Txt style={{ lineHeight: undefined }}>Hello</Txt>);
    expect(flat(hosts(c, (n) => n.type === 'Text')[0]!.props.style).lineHeight).toBeUndefined();
  });

  it('IconText:16/35/36/40 default caption, centred, icon before only: one row centred, one icon, then the text', async () => {
    const c = await render(<IconText icon="flamef" center>3-day streak</IconText>);
    const row = hosts(c, (n) => n.type === 'View' && flat(n.props.style).flexDirection === 'row')[0]!;
    expect(flat(row.props.style).justifyContent).toBe('center');
    expect(c.queryAll((n) => n.props.importantForAccessibility === 'no-hide-descendants' && typeof n.type === 'string')).toHaveLength(1);
    expect(texts(c)).toEqual(['3-day streak']);
  });

  it('wrapSlack:36 grow: a label that wraps on purpose takes the whole room (flexGrow 1)', async () => {
    const c = await render(<SlackText pad={8} grow>{'Two\nlines'}</SlackText>);
    expect(flat(hosts(c, (n) => n.type === 'View')[0]!.props.style)).toMatchObject({ flexGrow: 1, flexShrink: 1 });
  });

  it('A005-B127: the drawn copy is centred up and down in the box (the measuring copy may wrap one line more)', async () => {
    mockWin.fontScale = 2;
    const c = await render(<SlackText pad={60}>Review and restore</SlackText>);
    const drawn = hosts(c, (n) => n.type === 'Text' && texts(n).join('') === 'Review and restore').at(-1)!;
    const holder = hosts(c, (n) => n.type === 'View' && n.children.includes(drawn))[0]!;
    expect(flat(holder.props.style)).toMatchObject({ position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' });
    expect(flat(drawn.props.style)).toMatchObject({ textAlign: 'center', width: '100%' });
    expect(flat(drawn.props.style).position).toBeUndefined();
  });
});

// ------------------------------------------------------------------------------------------------ Buttons

describe('Button / IconButton / LinkText / ButtonRow', () => {
  it.each([
    ['lavender', 'secondarySoft', 'secondaryInk'],
    ['white', 'onGlass', 'glassInk'],
    ['glass', 'glass', 'onGlass'],
  ] as const)('Button:52/59/61 variant %s: its own ground and label colour', async (variant, bg, fg) => {
    const c = await render(<Button label="Go" variant={variant} />);
    const ground = variant === 'lavender' ? light.secondarySoft : fixed[bg as 'onGlass' | 'glass'];
    expect(withBg(c, ground)).toHaveLength(1);
    expect(textColor(c, 'Go')).toBe(variant === 'lavender' ? light.secondaryInk : fixed[fg as 'glassInk' | 'onGlass']);
  });

  it('Button:58 text button, tone danger: red label on no ground', async () => {
    const c = await render(<Button label="Delete" variant="text" tone="danger" />);
    expect(textColor(c, 'Delete')).toBe(light.dangerInk);
    expect(textColor(await render(<Button label="Later" variant="text" tone="muted" />), 'Later')).toBe(light.inkMuted);
  });

  it('Button:131/139 loading with icons on both sides: icons go transparent, the spinner shows, the button is busy', async () => {
    const c = await render(<Button label="Saving" icon="check" iconRight="down" loading />);
    expect(hosts(c, (n) => n.type === 'ActivityIndicator')).toHaveLength(1);
    expect(byLabel(c, 'Saving').props.accessibilityState).toEqual({ disabled: true, busy: true });
    // Both icons are drawn transparent while busy (stroke 0 = fully transparent).
    const strokes = hosts(c, (n) => n.type === 'RNSVGPath').map((n) => n.props.stroke.payload);
    expect(strokes).toEqual([0, 0]);
  });

  it('Button:147/148 finger down shows the press tint; keyboard focus draws the ring, outside the border of an outline button', async () => {
    const go = jest.fn();
    const c = await render(<Button label="Next" variant="secondary" onPress={go} />);
    const b = byLabel(c, 'Next');
    // The press tint: an 8 % ink layer over the pill.
    const tint = () => hosts(c, (n) => n.props.pointerEvents === 'none' && flat(n.props.style).borderRadius === 26 && flat(n.props.style).backgroundColor !== undefined);
    expect(tint()).toHaveLength(0);
    await fingerDown(b);
    expect(tint()).toHaveLength(1);
    await fingerUp(b);
    expect(go).toHaveBeenCalledTimes(1);
    await focus(byLabel(c, 'Next'));
    const ring = () => hosts(c, (n) => flat(n.props.style).borderColor === light.focus);
    expect(flat(ring()[0]!.props.style).top).toBe(-1.5 - 4);
    await blur(byLabel(c, 'Next'));
    expect(ring()).toHaveLength(0);
    // A primary button (no border): the ring sits 4 outside the pill.
    const p = await render(<Button label="Save" />);
    await focus(byLabel(p, 'Save'));
    expect(flat(hosts(p, (n) => flat(n.props.style).borderColor === light.focus)[0]!.props.style).top).toBe(-4);
  });

  it('Button:164/169 ButtonRow with one child, and a row whose second child is false: one cell each time, the button fills it', async () => {
    const c = await render(
      <ButtonRow>
        <Button label="Only" />
      </ButtonRow>,
    );
    expect(hosts(c, (n) => flat(n.props.style).flexBasis != null)).toHaveLength(1);
    const show = false;
    const d = await render(
      <ButtonRow>
        <Button label="Keep" />
        {show ? <Button label="Hidden" /> : null}
      </ButtonRow>,
    );
    expect(hosts(d, (n) => flat(n.props.style).flexBasis != null)).toHaveLength(1);
    expect(texts(d)).not.toContain('Hidden');
  });

  it('FocusOutline:67 default inset: 4 outside its box', async () => {
    const c = await render(<FocusOutline radius={10} />);
    expect(flat(hosts(c, () => true)[0]!.props.style)).toMatchObject({ top: -4, borderRadius: 14 });
  });

  it('IconButton:209/221/224/225 glass, selected: dark disc, white icon, read as selected; focus draws the ring', async () => {
    const c = await render(<IconButton icon="heart" tone="glass" selected={false} accessibilityLabel="Favorite" onPress={() => {}} />);
    const b = byLabel(c, 'Favorite');
    expect(b.props.accessibilityState).toEqual({ disabled: false, selected: false });
    expect(flat(b.props.style).backgroundColor).toBe(fixed.glass);
    // White icon (ARGB ff ff ff ff).
    expect(hosts(c, (n) => n.type === 'RNSVGPath')[0]!.props.stroke.payload).toBe(0xffffffff);
    await focus(b);
    expect(hosts(c, (n) => flat(n.props.style).borderColor === light.focus)).toHaveLength(1);
  });

  it('IconButton:222 pressed: plain gets a tint, tonal / glass dim to 75 %; disabled 40 %', async () => {
    const c = await render(
      <>
        <IconButton icon="more" accessibilityLabel="Plain" onPress={() => {}} />
        <IconButton icon="more" tone="tonal" accessibilityLabel="Tonal" onPress={() => {}} />
        <IconButton icon="more" tone="tonal" disabled accessibilityLabel="Off" onPress={() => {}} />
      </>,
    );
    await fingerDown(byLabel(c, 'Plain'));
    await fingerDown(byLabel(c, 'Tonal'));
    expect(flat(byLabel(c, 'Plain').props.style)).toMatchObject({ opacity: 1 });
    expect(flat(byLabel(c, 'Plain').props.style).backgroundColor).not.toBe('transparent');
    expect(flat(byLabel(c, 'Tonal').props.style)).toMatchObject({ opacity: 0.75, backgroundColor: light.surfaceSunken });
    expect(flat(byLabel(c, 'Off').props.style).opacity).toBe(0.4);
  });

  it('LinkText:233 pressed: the link dims while the finger is on it', async () => {
    const c = await render(<LinkText label="See path" onPress={() => {}} />);
    await fingerDown(byLabel(c, 'See path'));
    expect(flat(byLabel(c, 'See path').props.style).opacity).toBe(0.6);
  });
});

// ------------------------------------------------------------------------------------------------ Cards, chips, tags

describe('Card / ActionCard / Chip / Tag / LevelDots', () => {
  it('Card:42 pressed: the card dims to 85 %', async () => {
    const c = await render(
      <Card onPress={() => {}} accessibilityLabel="Open">
        <Txt>Body</Txt>
      </Card>,
    );
    await fingerDown(byLabel(c, 'Open'));
    expect(flat(byLabel(c, 'Open').props.style).opacity).toBe(0.85);
  });

  it('Card:67/68/81 ActionCard primary without a body: read by its title alone, cherry ground, dims when pressed', async () => {
    const c = await render(<ActionCard title="Start" icon="plus" primary onPress={() => {}} />);
    const card = byLabel(c, 'Start');
    expect(flat(card.props.style)).toMatchObject({ backgroundColor: light.primary, borderColor: light.primary });
    await fingerDown(card);
    expect(flat(byLabel(c, 'Start').props.style).opacity).toBe(0.8);
    expect(texts(c)).toEqual(['Start']);
  });

  it('Chip:54/72 info chip (no onPress) with something before the label: one element read by its name, no button', async () => {
    const c = await render(<Chip label="Level 2" leading={<LevelDots level={2} />} />);
    const chip = byLabel(c, 'Level 2');
    expect(chip.props.accessible).toBe(true);
    expect(chip.props.accessibilityRole).toBeUndefined();
    expect(chip.props.onClick).toBeUndefined();
  });

  it('Chip:88 pressed: the chip dims; a tap ticks and runs onPress', async () => {
    const go = jest.fn();
    const c = await render(<Chip label="Animals" onPress={go} />);
    await fingerDown(byLabel(c, 'Animals'));
    expect(flat(byLabel(c, 'Animals').props.style).opacity).toBe(0.7);
    await fingerUp(byLabel(c, 'Animals'));
    expect([go.mock.calls.length, mockTick.mock.calls.length]).toEqual([1, 1]);
  });

  it('Chip:108 Tag default tone: plain sunken ground, ink text', async () => {
    const c = await render(<Tag label="Draft" />);
    expect(withBg(c, light.surfaceSunken)).toHaveLength(1);
    expect(textColor(c, 'Draft')).toBe(light.ink);
  });

  it('Chip:130/135 LevelDots default size: 7 dp dots, the first `level` in the level colour, the rest line', async () => {
    const c = await render(<LevelDots level={2} />);
    const dots = hosts(c, (n) => flat(n.props.style).width === 7);
    expect(dots).toHaveLength(5);
    expect(dots.map((d) => flat(d.props.style).backgroundColor === light.line)).toEqual([false, false, true, true, true]);
  });
});

// ------------------------------------------------------------------------------------------------ Crash

describe('installCrashHandler', () => {
  const g = globalThis as { ErrorUtils?: unknown };

  it('Crash:59/62 no ErrorUtils in this runtime (default argument): nothing to install, the uninstaller does nothing', () => {
    const saved = g.ErrorUtils;
    delete g.ErrorUtils;
    try {
      const off = installCrashHandler();
      expect(off()).toBeUndefined();
    } finally {
      g.ErrorUtils = saved;
    }
  });

  it('Crash:60 dev default (__DEV__ in jest): the original handler still runs (red box), no crash screen', () => {
    const original = jest.fn();
    let handler: (e: unknown, fatal?: boolean) => void = () => {};
    const off = installCrashHandler({ getGlobalHandler: () => original, setGlobalHandler: (h) => void (handler = h) });
    handler(new Error('x'), true);
    expect(original).toHaveBeenCalled();
    expect(isCrashed()).toBe(false);
    off();
  });

  it('Crash:67 release, something that is not an Error thrown: "unexpected error" logged without details, crash screen shown', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    let handler: (e: unknown, fatal?: boolean) => void = () => {};
    installCrashHandler({ getGlobalHandler: () => jest.fn(), setGlobalHandler: (h) => void (handler = h) }, false);
    handler('a string with user data', true);
    expect(log.mock.calls[0]![0]).toBe('Starter: unexpected error (details not logged)');
    expect(isCrashed()).toBe(true);
    clearCrash();
  });
});

// ------------------------------------------------------------------------------------------------ Feedback

describe('EmptyState / Note / Bubble / ProgressBar / ProgressRing / Spinner / StepBar', () => {
  it('Feedback:27 EmptyState without buttons: no empty button row', async () => {
    const c = await render(<EmptyState title="Nothing yet" />);
    expect(hosts(c, (n) => flat(n.props.style).flexWrap === 'wrap')).toHaveLength(0);
  });

  it('Feedback:35/52 Note with the default info icon and its own children (not a string): drawn as given', async () => {
    const c = await render(
      <Note>
        <Txt testID="own">Own text</Txt>
      </Note>,
    );
    expect(withBg(c, light.secondarySoft)).toHaveLength(1);
    expect(hosts(c, (n) => n.props.testID === 'own')).toHaveLength(1);
  });

  it('Feedback:64 Bubble without a tail: no tail drawn, no room kept for it', async () => {
    const c = await render(<Bubble tail="none">Tip</Bubble>);
    expect(hosts(c, (n) => flat(n.props.style).position === 'absolute')).toHaveLength(0);
    expect(flat(hosts(c, (n) => n.type === 'View')[0]!.props.style).marginBottom).toBeUndefined();
  });

  it('Feedback:78 ProgressBar mint: the filled part is mint', async () => {
    const c = await render(<ProgressBar value={0.5} tone="mint" accessibilityLabel="Backing up" />);
    expect(flat(withBg(c, light.accent)[0]!.props.style).width).toBe('50%');
  });

  it('Feedback:89/97/103 ProgressRing without a label at 0: base size, no arc drawn, says 0', async () => {
    mockWin.fontScale = 2;
    const c = await render(<ProgressRing value={0} size={50} accessibilityLabel="Timelapse" />);
    const ring = byLabel(c, 'Timelapse');
    expect(flat(ring.props.style)).toMatchObject({ width: 50, height: 50 });
    expect(ring.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 0 });
    expect(JSON.stringify(c.toJSON())).not.toContain(light.primary);
  });

  it('Feedback:116 Spinner with a label: the label shows under it and names the progress bar', async () => {
    const c = await render(<Spinner label="Loading" />);
    expect(byLabel(c, 'Loading').props.accessibilityRole).toBe('progressbar');
    expect(texts(c)).toEqual(['Loading']);
  });

  it('Feedback:152/161 StepBar swipes: up and down move one step; past the ends nothing changes; a tap picks the dot under it', async () => {
    const change = jest.fn();
    const c = await render(<StepBar count={3} index={0} onChange={change} accessibilityLabel="Step 1 of 3" />);
    const bar = byLabel(c, 'Step 1 of 3');
    await act(async () => bar.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(change).not.toHaveBeenCalled();
    await act(async () => bar.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(change).toHaveBeenCalledWith(1);
    await act(async () => bar.props.onResponderGrant({ nativeEvent: { locationX: 999 } }));
    expect(change).toHaveBeenLastCalledWith(2);
    expect([bar.props.onStartShouldSetResponder(), bar.props.onMoveShouldSetResponder()]).toEqual([true, true]);
  });
});

// ------------------------------------------------------------------------------------------------ Fields

describe('FieldShell / TextField / SelectField / useFormErrors / useFocusOnOpen / FieldRow', () => {
  const layout = (n: TestInstance, l: { y?: number; height?: number }) => act(async () => n.props.onLayout({ nativeEvent: { layout: { x: 0, width: 100, y: 0, height: 0, ...l } } }));

  it('Field:34 + FieldRow:46/48 labels side by side: the shorter label reserves the taller one\'s height; the same report again changes nothing', async () => {
    const c = await render(
      <FieldRow>
        <FieldCell>
          <TextField label="Qty" />
        </FieldCell>
        <FieldCell>
          <TextField label="Item discount (optional)" />
        </FieldCell>
      </FieldRow>,
    );
    const labelText = (s: string) => hosts(c, (n) => n.type === 'Text' && texts(n).join('') === s)[0]!;
    const cells = hosts(c, (n) => n.type === 'View' && typeof n.props.onLayout === 'function' && n.props.style === undefined);
    expect(cells).toHaveLength(2);
    await layout(cells[0]!, { y: 0 });
    await layout(cells[1]!, { y: 0 });
    await layout(labelText('Qty'), { height: 18 });
    await layout(labelText('Item discount (optional)'), { height: 36 });
    const box = (s: string) => flat(labelText(s).parent!.props.style);
    expect(box('Qty').minHeight).toBe(36);
    expect(box('Item discount (optional)').minHeight).toBe(36);
    // The same height again: the row keeps its state (no new render).
    await layout(labelText('Qty'), { height: 18 });
    expect(box('Qty').minHeight).toBe(36);
  });

  it('FieldRow:68 a FieldCell outside a FieldRow: plain field, its label reserves nothing', async () => {
    const c = await render(
      <FieldCell>
        <TextField label="Alone" />
      </FieldCell>,
    );
    const label = hosts(c, (n) => n.type === 'Text' && texts(n).join('') === 'Alone')[0]!;
    await layout(label, { height: 18 });
    expect(label.parent!.props.style).toBeUndefined();
  });

  it('Field:147/153/157 over the real limit: "81 / 80" in red, the field dimmed when disabled', async () => {
    const c = await render(<TextField label="Name" value={'x'.repeat(81)} maxLength={100} limit={80} showCount disabled />);
    const count = hosts(c, (n) => n.type === 'Text' && /81/.test(texts(n).join('')))[0]!;
    expect(texts(count).join('')).toMatch(/81\s*\/\s*80/);
    expect(flat(count.props.style).color).toBe(light.dangerInk);
    expect(flat(c.queryAll((n) => n.type === 'View')[0]!.props.style).opacity).toBe(0.4);
    // At the limit, not over: muted.
    const d = await render(<TextField label="Name" value={'x'.repeat(80)} maxLength={100} limit={80} showCount />);
    expect(flat(hosts(d, (n) => n.type === 'Text' && /80\s*\/\s*80/.test(texts(n).join('')))[0]!.props.style).color).toBe(light.inkMuted);
  });

  it('Field:165 icon: beside a one-line field, at the top of a multi-line one', async () => {
    const one = await render(<TextField label="Find" icon="search" />);
    const iconBox = (c: TestInstance) => hosts(c, (n) => n.type === 'View' && n.children.some((k) => typeof k !== 'string' && k.props.importantForAccessibility === 'no-hide-descendants'))[0]!;
    expect(iconBox(one).props.style).toBeNull();
    const multi = await render(<TextField label="Note" icon="pen" multiline />);
    expect(flat(iconBox(multi).props.style).paddingTop).toBe(14);
  });

  it('Field:215/218 SelectField with neither value nor placeholder: read by its label alone, empty text; dims when pressed', async () => {
    const c = await render(<SelectField label="Date" onPress={() => {}} />);
    const b = byLabel(c, 'Date, ');
    expect(texts(b).join('')).toBe('');
    await fingerDown(b);
    expect(flat(byLabel(c, 'Date, ').props.style).opacity).toBe(0.7);
  });

  it('Field:280/284 clear without an error keeps the errors; check with nothing wrong says true, buzzes nothing', async () => {
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    let api: ReturnType<typeof useFormErrors<'title'>> | null = null;
    function Form() {
      api = useFormErrors<'title'>();
      return <TextField label="Title" ref={api.ref('title')} error={api.errors.title} />;
    }
    await render(<Form />);
    let ok = false;
    await act(async () => {
      api!.clear('title');
      ok = api!.check({ title: null });
    });
    expect(ok).toBe(true);
    expect(say).not.toHaveBeenCalled();
  });

  it('Field:294/296 useFocusOnOpen: focuses after the default 350 ms once open; nothing while closed', async () => {
    jest.useFakeTimers();
    try {
      const focusSpy = jest.fn();
      function Probe({ open }: { open: boolean }) {
        const ref = useRef({ focus: focusSpy } as unknown as TextInputRef);
        useFocusOnOpen(ref, open);
        return null;
      }
      await render(<Probe open={false} />);
      act(() => void jest.advanceTimersByTime(1000));
      expect(focusSpy).not.toHaveBeenCalled();
      await render(<Probe open />);
      act(() => void jest.advanceTimersByTime(349));
      expect(focusSpy).not.toHaveBeenCalled();
      act(() => void jest.advanceTimersByTime(1));
      expect(focusSpy).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

// ------------------------------------------------------------------------------------------------ Lists

describe('ListRow / ListGroup / SectionHeader / AppBar / TabHeader', () => {
  it('List:61/100 danger row with an icon, pressed and disabled: red icon and title, sunken while pressed, dimmed', async () => {
    const c = await render(<ListRow title="Delete all" icon="trash" danger disabled onPress={() => {}} />);
    expect(textColor(c, 'Delete all')).toBe(light.dangerInk);
    expect(JSON.stringify(c.toJSON())).toContain(light.dangerInk);
    const row = byLabel(c, 'Delete all');
    expect(flat(row.props.style).opacity).toBe(0.4);
    const d = await render(<ListRow title="Backup" icon="archive" onPress={() => {}} />);
    await fingerDown(byLabel(d, 'Backup'));
    expect(flat(byLabel(d, 'Backup').props.style).backgroundColor).toBe(light.surfaceSunken);
  });

  it('List:142 SectionHeader with neither link nor right part: the title alone', async () => {
    const c = await render(<SectionHeader title="Your path" linkLabel="See path" />);
    expect(byRole(c, 'link')).toHaveLength(0);
    expect(texts(c)).toEqual(['Your path']);
  });

  it('ListGroup: hairlines only between rows', async () => {
    const c = await render(
      <ListGroup>
        <ListRow title="A" />
        <ListRow title="B" />
      </ListGroup>,
    );
    expect(withBg(c, light.line)).toHaveLength(1);
  });

  it('Bars: AppBar without back or title, not inset: a lead gap, an empty header, no status-bar padding', async () => {
    const c = await render(<AppBar inset={false} />);
    expect(flat(hosts(c, (n) => n.type === 'View')[0]!.props.style)).toMatchObject({ paddingTop: 0, paddingLeft: 8, paddingRight: 4 });
    expect(byRole(c, 'button')).toHaveLength(0);
    expect(texts(byRole(c, 'header')[0]!).join('')).toBe('');
  });

  it('Bars: StackHeader with a back entry: ← goes back; its right part is told the ink colour and that it can go back', async () => {
    const goBack = jest.fn();
    const right = jest.fn(() => <Txt>R</Txt>);
    const c = await render(<StackHeader options={{ title: 'Detail', headerRight: right }} navigation={{ goBack }} back={{}} />);
    expect(right).toHaveBeenCalledWith({ tintColor: light.ink, canGoBack: true });
    await press(hosts(c, (n) => n.props.testID === 'nav-back')[0]!);
    expect(goBack).toHaveBeenCalled();
  });

  it('Bars: StackHeader with the back button hidden, or the first screen: no ←, no right part', async () => {
    const c = await render(<StackHeader options={{ title: 'Detail', headerBackVisible: false }} navigation={{ goBack: () => {} }} back={{}} />);
    expect(hosts(c, (n) => n.props.testID === 'nav-back')).toHaveLength(0);
    const d = await render(<StackHeader options={{}} navigation={{ goBack: () => {} }} />);
    expect(hosts(d, (n) => n.props.testID === 'nav-back')).toHaveLength(0);
    expect(texts(byRole(d, 'header')[0]!).join('')).toBe('');
  });

  it('Bars: TabHeader with a logo and a line under it; without title nor logo an empty header', async () => {
    const c = await render(<TabHeader logo={<Txt testID="logo">Logo</Txt>} subtitle="23 drawings" />);
    expect(hosts(c, (n) => n.props.testID === 'logo')).toHaveLength(1);
    expect(texts(c)).toEqual(['Logo', '23 drawings']);
    const d = await render(<TabHeader />);
    expect(texts(byRole(d, 'header')[0]!).join('')).toBe('');
  });
});

// ------------------------------------------------------------------------------------------------ Menu

describe('Menu', () => {
  const items = (picked: string[]) => [
    { key: 'new', label: 'Newest', selected: true, onPress: () => picked.push('new') },
    { key: 'old', label: 'Oldest', selected: false, onPress: () => picked.push('old') },
    { key: 'info', label: 'Design info', icon: 'info' as const, onPress: () => picked.push('info') },
    { key: 'plain', label: 'Plain', onPress: () => picked.push('plain') },
    { key: 'del', label: 'Delete', danger: true, onPress: () => picked.push('del') },
  ];

  it('Menu:56/66/67/78/79/81/82 open: the choice has a check and cherry bold text, the others a gap; danger red; a tap closes it first', async () => {
    place(300, 60, 48, 48);
    const picked: string[] = [];
    const c = await render(<Menu align="right" items={items(picked)} trigger={(open) => <IconButton icon="more" accessibilityLabel="More" onPress={open} />} />);
    await press(byLabel(c, 'More'));
    const rows = byRole(c, 'menuitem');
    expect(rows.map((r) => [r.props.accessibilityLabel, r.props.accessibilityState.selected])).toEqual([
      ['Newest', true],
      ['Oldest', false],
      ['Design info', undefined],
      ['Plain', undefined],
      ['Delete', undefined],
    ]);
    expect([textColor(c, 'Newest'), textColor(c, 'Oldest'), textColor(c, 'Delete')]).toEqual([light.primaryInk, light.ink, light.dangerInk]);
    expect(flat(hosts(c, (n) => n.type === 'Text' && texts(n).join('') === 'Newest')[0]!.props.style).fontFamily).not.toBe(
      flat(hosts(c, (n) => n.type === 'Text' && texts(n).join('') === 'Oldest')[0]!.props.style).fontFamily,
    );
    // "Oldest" keeps the place of the check; "Plain" (not a choice) has nothing before its text.
    expect(rows.map((r) => r.children.length)).toEqual([2, 2, 2, 1, 1]);
    await fingerDown(rows[3]!);
    expect(flat(byRole(c, 'menuitem')[3]!.props.style).backgroundColor).toBe(light.surfaceSunken);
    await press(byRole(c, 'menuitem')[4]!);
    expect(picked).toEqual(['del']);
    expect(byRole(c, 'menuitem')).toHaveLength(0);
    expect(mockTick).toHaveBeenCalled();
  });

  it('Menu: Back closes it without choosing', async () => {
    place(10, 60, 48, 48);
    const picked: string[] = [];
    const c = await render(<Menu items={items(picked)} trigger={(open) => <Button label="Sort" onPress={open} />} />);
    await press(byLabel(c, 'Sort'));
    const modal = c.queryAll((n) => typeof n.props.onRequestClose === 'function')[0]!;
    await act(async () => modal.props.onRequestClose());
    expect(byRole(c, 'menu')).toHaveLength(0);
    expect(picked).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ Selection

describe('Segmented / Switch / RadioRow / ColorSwatch', () => {
  it('Selection:38/53/65 options with icons; a tap on the chosen one does nothing, on another it ticks and changes', async () => {
    const change = jest.fn();
    const c = await render(
      <Segmented
        options={[
          { value: 'a', label: 'Grid', icon: 'grid' },
          { value: 'b', label: 'List', icon: 'sort' },
        ]}
        value="a"
        onChange={change}
      />,
    );
    await press(byLabel(c, 'Grid'));
    expect([change.mock.calls.length, mockTick.mock.calls.length]).toEqual([0, 0]);
    await press(byLabel(c, 'List'));
    expect(change).toHaveBeenCalledWith('b');
    expect(mockTick).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(c.toJSON())).toContain(light.inkMuted);
  });

  it('Segmented: its own measured width decides the layout', async () => {
    mockWin.fontScale = 2;
    const c = await render(
      <Segmented
        options={[
          { value: 'a', label: 'Colored' },
          { value: 'b', label: 'Lines' },
        ]}
        value="a"
        onChange={() => {}}
      />,
    );
    const group = byRole(c, 'radiogroup')[0]!;
    await act(async () => group.props.onLayout({ nativeEvent: { layout: { width: 900 } } }));
    expect(flat(byRole(c, 'radiogroup')[0]!.props.style).flexDirection).toBe('row');
  });

  /** The invisible one-line copies Segmented measures its labels with (A005-B119). */
  const copies = (c: TestInstance) => hosts(c, (n) => n.type === 'Text' && n.props.accessible === false && !!n.props.onLayout);
  const drawnAs = (c: TestInstance, ...w: number[]) => act(async () => copies(c).forEach((t, i) => t.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: w[i], height: 18 } } })));
  const dirOf = (c: TestInstance) => flat(byRole(c, 'radiogroup')[0]!.props.style).flexDirection;
  const files = (photos: string, icon?: 'grid') => (
    <Segmented
      options={[
        { value: 'p', label: photos, icon },
        { value: 'f', label: 'Files 6' },
      ]}
      value="p"
      onChange={() => {}}
    />
  );

  it('Selection:45/55 A005-B119: "Photos & videos 4,984 | Files 6" at 100 % on 380 dp — guessed stacked, side by side once measured', async () => {
    const c = await render(files('Photos & videos 4,984'));
    expect(texts(copies(c)[0]!)).toEqual(['Photos & videos 4,984']); // hidden from screen readers, no layout of their own
    const room = hosts(c, (n) => n.props.importantForAccessibility === 'no-hide-descendants')[0]!;
    expect(flat(room.props.style)).toMatchObject({ position: 'absolute', width: 0, height: 0, opacity: 0 });
    await act(async () => byRole(c, 'radiogroup')[0]!.props.onLayout({ nativeEvent: { layout: { width: 380 } } }));
    expect(dirOf(c)).toBeUndefined(); // the letter-count guess: 190 dp > 184
    await drawnAs(c, 165, 48);
    expect(dirOf(c)).toBe('row'); // really 165 + 18 ≤ 186
    await drawnAs(c, 165, 48); // the same widths again: nothing changes (Selection:55 same → kept)
    expect(dirOf(c)).toBe('row');
    await drawnAs(c, 170, 48); // a little wider than the share: stacked
    expect(dirOf(c)).toBeUndefined();
  });

  it('Selection:45/50 a new label is guessed again until measured; an icon counts 24 dp', async () => {
    const c = await render(files('Photos & videos 4,984'));
    await act(async () => byRole(c, 'radiogroup')[0]!.props.onLayout({ nativeEvent: { layout: { width: 380 } } }));
    await drawnAs(c, 165, 48);
    expect(dirOf(c)).toBe('row');
    await liveAct(async () => root!.render(<ThemeProvider mode="light">{files('Photos & videos 12,984')}</ThemeProvider>));
    expect(dirOf(c)).toBeUndefined(); // old width belongs to the old label: the guess again (22 letters)
    await liveAct(async () => root!.render(<ThemeProvider mode="light">{files('Photos 4', 'grid')}</ThemeProvider>));
    expect(dirOf(c)).toBe('row'); // guess: 8 + 3 letters fit
    await drawnAs(c, 150, 48);
    expect(dirOf(c)).toBeUndefined(); // 150 + 24 + 18 = 192 > 186
    await drawnAs(c, 140, 48);
    expect(dirOf(c)).toBe('row'); // 182 ≤ 186
  });

  it('A005-B132: a new label of the SAME width ("4,984" → "4,982") mounts a new measuring copy, so it reports again', async () => {
    const c = await render(files('Photos & videos 4,984'));
    await act(async () => byRole(c, 'radiogroup')[0]!.props.onLayout({ nativeEvent: { layout: { width: 380 } } }));
    await drawnAs(c, 165, 48);
    const before = copies(c)[0]!;
    await liveAct(async () => root!.render(<ThemeProvider mode="light">{files('Photos & videos 4,982')}</ThemeProvider>));
    expect(copies(c)[0]).not.toBe(before); // Android fires no onLayout for a same-size frame: only a new view reports
    expect(copies(c)[1]).toBeDefined();
    await drawnAs(c, 165, 48);
    expect(dirOf(c)).toBe('row');
  });

  it('Selection:69 text size changes: the copies are mounted again and their new widths decide (200 %: stacked when it does not fit)', async () => {
    const c = await render(files('Photos & videos 4,984'));
    await act(async () => byRole(c, 'radiogroup')[0]!.props.onLayout({ nativeEvent: { layout: { width: 380 } } }));
    await drawnAs(c, 165, 48);
    const before = copies(c)[0]!;
    mockWin.fontScale = 2;
    await liveAct(async () => root!.render(<ThemeProvider mode="light">{files('Photos & videos 4,984')}</ThemeProvider>));
    expect(copies(c)[0]).not.toBe(before); // a new copy: it reports its width again
    expect(dirOf(c)).toBe('row'); // the last widths hold meanwhile (no jump)
    await drawnAs(c, 330, 96);
    expect(dirOf(c)).toBeUndefined();
  });

  it('Selection:117 disabled switch: dimmed and announced as disabled', async () => {
    const c = await render(<Switch value={false} disabled onValueChange={() => {}} accessibilityLabel="Shading" />);
    const s = byLabel(c, 'Shading');
    expect(flat(s.props.style).opacity).toBe(0.4);
    expect(s.props.accessibilityState).toEqual({ checked: false, disabled: true });
  });

  it('Selection:141/142/148 RadioRow with a detail: read "label, detail", the detail shows, dims when pressed, ticks on tap', async () => {
    const pick = jest.fn();
    const c = await render(<RadioRow label="Black" detail="Default" selected onPress={pick} />);
    const row = byLabel(c, 'Black, Default');
    expect(texts(row)).toEqual(['Black', 'Default']);
    await fingerDown(row);
    expect(flat(byLabel(c, 'Black, Default').props.style).opacity).toBe(0.7);
    await fingerUp(byLabel(c, 'Black, Default'));
    expect([pick.mock.calls.length, mockTick.mock.calls.length]).toEqual([1, 1]);
  });

  it('Selection:159/162/166 ColorSwatch: decorative without onPress (hidden from screen readers), a radio with it; the chosen one has a cherry ring', async () => {
    const c = await render(<ColorSwatch color="#ff0000" />);
    expect(hosts(c, (n) => n.props.importantForAccessibility === 'no-hide-descendants')).toHaveLength(1);
    expect(hosts(c, (n) => flat(n.props.style).width === 32)).toHaveLength(1);
    expect(hosts(c, (n) => flat(n.props.style).borderColor === 'transparent')).toHaveLength(1);
    const pick = jest.fn();
    const d = await render(<ColorSwatch color="#ff0000" size={24} selected onPress={pick} accessibilityLabel="Red" />);
    const r = byLabel(d, 'Red');
    expect(r.props).toMatchObject({ accessibilityRole: 'radio', accessibilityState: { selected: true, checked: true } });
    expect(hosts(d, (n) => flat(n.props.style).borderColor === light.primary)).toHaveLength(1);
    await press(r);
    expect(pick).toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------------------------------------ Sliders

describe('Slider / OpacitySlider by touch', () => {
  it('Slider:51/53 horizontal drag: the value under the finger, onChange only when it changes, onCommit once on lift', async () => {
    place(100, 0, 200, 48);
    const change = jest.fn();
    const done = jest.fn();
    const c = await render(<Slider value={0} min={0} max={10} onChange={change} onCommit={done} accessibilityLabel="Detail" />);
    const s = byLabel(c, 'Detail');
    await act(async () => s.props.onResponderGrant(touch(200, 0)));
    expect(change).toHaveBeenLastCalledWith(5);
    await act(async () => s.props.onResponderMove(touch(201, 0)));
    expect(change).toHaveBeenCalledTimes(1);
    await act(async () => s.props.onResponderMove(touch(300, 0)));
    expect(change).toHaveBeenLastCalledWith(10);
    await act(async () => s.props.onResponderRelease(touch()));
    expect(done).toHaveBeenCalledWith(10);
  });

  it('Slider:51/97/141/143 vertical drag (max at the top) shows the bubble with the value while dragging; no format = the number', async () => {
    place(0, 100, 48, 200);
    const change = jest.fn();
    const c = await render(<OpacitySlider value={50} min={0} max={100} step={10} onChange={change} accessibilityLabel="Opacity" />);
    const s = byLabel(c, 'Opacity');
    expect(hosts(c, (n) => n.props.pointerEvents === 'none')).toHaveLength(0);
    await act(async () => s.props.onResponderGrant(touch(0, 150)));
    expect(change).toHaveBeenLastCalledWith(80);
    expect(texts(c)).toContain('80');
    await act(async () => byLabel(c, 'Opacity').props.onResponderTerminate());
    expect(texts(c)).not.toContain('80');
  });

  it('Slider:70 a range of one value: the thumb sits at the start', async () => {
    const c = await render(<Slider value={3} min={3} max={3} onChange={() => {}} accessibilityLabel="Fixed" />);
    expect(flat(hosts(c, (n) => flat(n.props.style).position === 'absolute')[0]!.props.style).left).toBe('0%');
  });
});

// ------------------------------------------------------------------------------------------------ Tab bar

describe('TabBar measured labels', () => {
  it('TabBar:32/97/115 the probe measures the widest label; nonsense and narrower widths are ignored; then the probe goes', async () => {
    // 160 dp for two tabs at 200 % text: the label size depends on how wide the widest label is.
    mockWin.width = 160;
    mockWin.fontScale = 2;
    const c = await render(<TabBar active="index" onSelect={() => {}} />);
    const probe = () => hosts(c, (n) => n.type === 'Text' && typeof n.props.onTextLayout === 'function');
    expect(probe()).toHaveLength(2);
    const font = () => flat(hosts(c, (n) => n.type === 'Text' && n.props.numberOfLines === 1)[0]!.props.style).fontSize;
    const before = font();
    const lines = (...w: number[]) => ({ nativeEvent: { lines: w.map((width) => ({ width })) } });
    await act(async () => probe()[0]!.props.onTextLayout(lines(Number.NaN)));
    await act(async () => probe()[0]!.props.onTextLayout(lines()));
    expect(probe()).toHaveLength(2);
    // Both labels report in the same layout pass: "Home" 40, then "Settings" — a narrower 30 is ignored, a wider 60 wins.
    const [home, settings] = probe();
    await act(async () => {
      home!.props.onTextLayout(lines(40));
      settings!.props.onTextLayout(lines(30));
    });
    expect(probe()).toHaveLength(0);
    expect(font()).toBe(19.8);
    expect(before).not.toBe(19.8);
    await act(async () => settings!.props.onTextLayout(lines(60)));
    expect(font()).toBe(13.3);
    const r = await render(<TabRail active="index" onSelect={() => {}} />);
    expect(hosts(r, (n) => n.type === 'Text' && typeof n.props.onTextLayout === 'function')).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------------ Toast

describe('Toast', () => {
  afterEach(() => jest.useRealTimers());

  it('Toast:47/48/115 with an action: read with the action, stays 4 s; the action dims when pressed, runs, and the toast goes', async () => {
    jest.useFakeTimers();
    const say = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    const undo = jest.fn();
    const c = await render(<ToastHost />);
    await act(async () => showToast({ message: 'Deleted', action: { label: 'Undo', onPress: undo } }));
    expect(say).toHaveBeenCalledWith('Deleted. Undo');
    await act(async () => void jest.advanceTimersByTime(3900));
    expect(texts(c)).toContain('Deleted');
    await fingerDown(byLabel(c, 'Undo'));
    expect(flat(byLabel(c, 'Undo').props.style).opacity).toBe(0.6);
    await press(byLabel(c, 'Undo'));
    expect(undo).toHaveBeenCalled();
    expect(texts(c)).not.toContain('Deleted');
  });

  it('Toast:53 screen reader on: stays at least 6 s', async () => {
    jest.useFakeTimers();
    jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    const c = await render(<ToastHost />);
    await act(async () => showToast({ message: 'Saved' }));
    await act(async () => void jest.advanceTimersByTime(5900));
    expect(texts(c)).toContain('Saved');
    await act(async () => void jest.advanceTimersByTime(200));
    expect(texts(c)).not.toContain('Saved');
  });

  it('Toast:50 replaced before the screen-reader answer came: the old one sets no timer, the new one keeps its full time', async () => {
    jest.useFakeTimers();
    let answer: (on: boolean) => void = () => {};
    jest
      .spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled')
      .mockImplementationOnce(() => new Promise((ok) => (answer = ok)))
      .mockResolvedValue(false);
    const c = await render(<ToastHost />);
    await act(async () => showToast({ message: 'First' }));
    await act(async () => showToast({ message: 'Second', duration: 3000 }));
    await act(async () => answer(false));
    await act(async () => void jest.advanceTimersByTime(2500));
    expect(texts(c)).toContain('Second');
    await act(async () => void jest.advanceTimersByTime(600));
    expect(texts(c)).not.toContain('Second');
  });

  it('Toast:89 a forced surface (Trace, dark): the card takes that theme in a light app', async () => {
    const off = forceBars('dark');
    try {
      const c = await render(<ToastCard message="Hi" />);
      expect(flat(hosts(c, (n) => n.type === 'View')[0]!.props.style).backgroundColor).toBe(palettes.dark.ink);
    } finally {
      act(() => off());
    }
  });

  it('Toast:137/140 in a modal: 16 above the safe area whatever a screen lifted, drawn in place', async () => {
    jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    const c = await render(<ToastHost inModal />);
    await act(async () => showToast({ message: 'In sheet' }));
    expect(hosts(c, (n) => flat(n.props.style).marginBottom === 16 + 16)).toHaveLength(1);
    act(() => hideToast());
  });
});

// ------------------------------------------------------------------------------------------------ sheetGate

describe('useSheetGate', () => {
  it('sheetGate:16 keep() while not asking changes nothing', async () => {
    let gate: ReturnType<typeof useSheetGate> | null = null;
    function Probe() {
      gate = useSheetGate(false);
      return <Txt>{gate.phase}</Txt>;
    }
    const c = await render(<Probe />);
    await act(async () => gate!.keep());
    expect(texts(c)).toEqual(['open']);
  });
});
