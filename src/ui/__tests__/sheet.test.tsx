/**
 * Sheets drawn by the app (A009 B-45 / B-47 / B-51, from its sheetFrame, softSheetGuard and discardGuard tests): every way
 * out — swipe, tap outside, Android Back, the screen reader's Close, a navigation from elsewhere, the sheet's own button —
 * goes through one gate, asks once when there are unsaved changes, and closes once.
 */
import { usePreventRemove } from 'expo-router';
import { act, createRef } from 'react';
import { BackHandler, Keyboard, StyleSheet, type ViewStyle } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { palettes, ThemeProvider } from '@/theme';

import { Sheet, SheetScreen, sheetRouteOptions, Txt, type SheetHandle } from '..';

let mockFocused = true;
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  usePreventRemove: jest.fn(),
  useFocusEffect: jest.fn(),
  useIsFocused: () => mockFocused,
  router: { back: () => mockBack() },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
type Pan = { enabled: boolean; onUpdate: (e: object) => void; onDeactivate: (e: object) => void };
let mockPan: Pan;
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: unknown }) => children,
  GestureHandlerRootView: ({ children }: { children: unknown }) => children,
  usePanGesture: (c: Pan) => (mockPan = c),
}));
const mockWin = { width: 360, height: 640, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ scale: 2, ...mockWin }) }));
let mockOverlap = 0;
jest.mock('../keyboard', () => ({ ...jest.requireActual('../keyboard'), useKeyboardOverlap: () => ({ overlap: mockOverlap, onLayout: jest.fn() }) }));

const prevent = usePreventRemove as jest.Mock;
const guarded = () => prevent.mock.calls.at(-1)![0] as boolean;
let backs: (() => boolean)[] = [];
let root: Root;
beforeEach(() => {
  jest.useFakeTimers();
  mockFocused = true;
  mockOverlap = 0;
  Object.assign(mockWin, { width: 360, height: 640, fontScale: 1 });
  mockBack.mockClear();
  prevent.mockClear();
  backs = [];
  jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, h: () => boolean) => {
    backs.push(h);
    return { remove: () => void (backs = backs.filter((x) => x !== h)) };
  }) as unknown as typeof BackHandler.addEventListener);
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = () => act(async () => void jest.advanceTimersByTime(600));
async function show(el: React.ReactElement) {
  await act(async () => root.render(<ThemeProvider mode="light">{el}</ThemeProvider>));
  await settle();
}
const all = () => root.container.queryAll((n) => typeof n.type === 'string');
const byId = (id: string) => all().find((n) => n.props.testID === id)!;
const style = (id: string) => StyleSheet.flatten(byId(id).props.style as ViewStyle) as Record<string, unknown>;
const asks = () => all().some((n) => n.type === 'Text' && n.children.includes('Discard photo?'));
const tap = (label: string) => act(async () => all().find((n) => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')!.props.onClick());

const wording = { title: 'Discard photo?', keep: 'Keep' };
const screen = (p: Partial<Parameters<typeof SheetScreen>[0]> = {}) => (
  <SheetScreen title="Save result" discard={wording} footer={<Txt>Save button</Txt>} {...p}>
    <Txt>Fields</Txt>
  </SheetScreen>
);

/** Every way a person can leave. */
const WAYS: Record<string, () => Promise<void>> = {
  'tap outside': () => act(async () => byId('sheet-scrim').props.onClick()),
  'swipe down': () => act(async () => mockPan.onDeactivate({ translationY: 200, velocityY: 0 })),
  'quick flick': () => act(async () => mockPan.onDeactivate({ translationY: 30, velocityY: 1500 })),
  'Android Back': () => act(async () => void expect(backs.at(-1)!()).toBe(true)),
  'screen reader Close': () => act(async () => byId('sheet-close').props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } })),
};

describe('SheetScreen: one way out', () => {
  it.each(Object.keys(WAYS))('%s: nothing typed → closes once, after the slide', async (way) => {
    const onClose = jest.fn();
    await show(screen({ onClose }));
    await WAYS[way]!();
    expect(onClose).not.toHaveBeenCalled(); // still sliding
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(Object.keys(WAYS))('%s: unsaved changes → asks; Keep stays, Discard closes once', async (way) => {
    const onClose = jest.fn();
    await show(screen({ onClose, dirty: true }));
    await WAYS[way]!();
    await settle();
    expect(asks()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    await tap('Keep');
    await settle();
    expect(asks()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    await WAYS[way]!();
    await tap('Discard');
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hurried taps on everything close it once', async () => {
    const onClose = jest.fn();
    await show(screen({ onClose }));
    for (const way of Object.values(WAYS)) await way();
    await WAYS['tap outside']!();
    await settle();
    await WAYS['Android Back']!();
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a short drag springs back; the drag is off while the question is up', async () => {
    const onClose = jest.fn();
    await show(screen({ onClose, dirty: true }));
    expect(mockPan.enabled).toBe(true);
    await act(async () => mockPan.onDeactivate({ translationY: 60, velocityY: 100 }));
    await settle();
    expect(asks()).toBe(false);
    await WAYS['tap outside']!();
    expect(mockPan.enabled).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('default exit = router.back(); leave() after Save does not ask, close() does', async () => {
    const ref = createRef<SheetHandle>();
    await show(screen({ dirty: true, ref }));
    await act(async () => ref.current!.close());
    expect(asks()).toBe(true);
    await tap('Keep');
    await act(async () => ref.current!.leave());
    await act(async () => ref.current!.leave());
    await settle();
    expect(asks()).toBe(false);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('navigation from elsewhere is held while there are unsaved changes, and let go once leaving', async () => {
    await show(screen());
    expect(guarded()).toBe(false);
    await show(screen({ dirty: true }));
    expect(guarded()).toBe(true);
    await act(async () => prevent.mock.calls.at(-1)![1]({ repeat: jest.fn() }));
    expect(asks()).toBe(true);
    await tap('Discard');
    expect(guarded()).toBe(false);
  });

  it('Back is not answered under another screen', async () => {
    mockFocused = false;
    await show(screen());
    expect(backs).toHaveLength(0);
  });
});

describe('sheet frame', () => {
  it('dim scrim, rounded body under the status bar, at most 600 wide on a tablet', async () => {
    await show(screen({ testID: 's10' }));
    expect(style('s10')).toMatchObject({ backgroundColor: palettes.light.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxWidth: 600, alignSelf: 'center' });
    expect(style('s10').maxHeight).toBeLessThanOrEqual(640 - 24 - 16);
    expect(sheetRouteOptions).toMatchObject({ presentation: 'transparentModal', contentStyle: { backgroundColor: 'transparent' } });
  });

  it('360 × 640 with the keyboard up: ends above it and Save joins the scrolling part', async () => {
    const scrolls = () => root.container.queryAll((n) => n.type === 'RCTScrollView')[0]!;
    const inScroll = () => scrolls().queryAll((n) => n.type === 'Text' && n.children.includes('Save button')).length;
    await show(screen({ testID: 's10' }));
    expect(inScroll()).toBe(0);
    mockOverlap = 280;
    mockWin.fontScale = 2;
    await show(screen({ testID: 's10', subtitleForRerender: 1 } as object));
    expect(inScroll()).toBe(1);
    expect(style('s10').maxHeight).toBe(640 - 280 - 24 - 8);
  });

  it('B-02: 320 dp with 200 % text: the footer scrolls with the choices, clear of the navigation bar; at 100 % it stays', async () => {
    const inScroll = () => root.container.queryAll((n) => n.type === 'RCTScrollView')[0]!.queryAll((n) => n.props.testID === 'sheet-foot').length;
    Object.assign(mockWin, { width: 320, height: 713, fontScale: 1 });
    await show(screen());
    expect(inScroll()).toBe(0);
    expect(style('sheet-foot').paddingBottom).toBe(36);
    await act(async () => root.unmount());
    root = createRoot();
    mockWin.fontScale = 2;
    await show(screen());
    expect(inScroll()).toBe(1);
    // With the 12 dp at the end of the scrolling part: the same 36.
    expect(style('sheet-foot').paddingBottom).toBe(24);
  });

  it('the layer is modal for VoiceOver and its Close is a 48 dp button; the title is read on its own', async () => {
    await show(screen());
    expect(all().some((n) => n.props.accessibilityViewIsModal === true)).toBe(true);
    expect(byId('sheet-close').props).toMatchObject({ accessibilityRole: 'button', accessibilityLabel: 'Close' });
    expect(style('sheet-close').height).toBe(48);
    expect(byId('sheet-close').queryAll((n) => n.type === 'Text')).toHaveLength(0);
  });
});

describe('Sheet (state of the screen)', () => {
  it('same gate: closes once, asks when dirty, starts fresh when opened again', async () => {
    const onClose = jest.fn();
    const sheet = (visible: boolean, dirty = true) => (
      <Sheet visible={visible} dirty={dirty} discard={wording} onClose={onClose}>
        <Txt>Body</Txt>
      </Sheet>
    );
    await show(sheet(true));
    await WAYS['tap outside']!();
    expect(asks()).toBe(true);
    await tap('Discard');
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
    await show(sheet(false));
    expect(byId('sheet')).toBeUndefined();
    await show(sheet(true));
    expect(asks()).toBe(false);
    expect(byId('sheet')).toBeDefined();
  });
});
