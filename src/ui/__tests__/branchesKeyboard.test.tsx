/**
 * White-box, branch by branch (2026-12-23): the keyboard room of sheets and forms (keyboard.ts, keyboardAvoid.tsx) on
 * both platforms, with the real `useKeyboardOverlap` (keyboardAvoid.test mocks it). Each test names the branch it takes
 * and checks what the person sees: how far the form is padded, whether and where the page scrolls.
 */
import { act, createRef, type ComponentRef, type ReactElement } from 'react';
import { Dimensions, Keyboard, LayoutAnimation, ScrollView, Text, TextInput, type KeyboardEvent } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { revealOffset, useKeyboardOverlap, useRevealFocused } from '../keyboard';
import { KeyboardAvoid, KeyboardScrollView, useKeyboardAwarePadding } from '../keyboardAvoid';

let mockIos = false;
jest.mock('../platform', () => ({
  get IS_IOS() {
    return mockIos;
  },
  get IS_ANDROID() {
    return !mockIos;
  },
}));

/** Host views answer where they are (the KeyboardAvoid root). */
const native = jest.requireActual<{ default: { measureInWindow: jest.Mock } }>('@react-native/jest-preset/jest/MockNativeMethods').default;

type Cb = (x: number, y: number, w: number, h: number) => void;
/** Every keyboard listener by event (KeyboardAvoid and the scroll view both listen to "did show"). */
let listeners: Record<string, ((e: KeyboardEvent) => void)[]> = {};
type Emit = ((e: KeyboardEvent) => void) | undefined;
const on: Record<string, Emit> = new Proxy({} as Record<string, Emit>, {
  get: (_t, name: string) => (listeners[name]?.length ? (e: KeyboardEvent) => listeners[name]!.forEach((l) => l(e)) : undefined),
  ownKeys: () => Object.keys(listeners).filter((k) => listeners[k]!.length),
  getOwnPropertyDescriptor: (_t, k: string): PropertyDescriptor | undefined => (listeners[k]?.length ? { enumerable: true, configurable: true, value: on[k] } : undefined),
});
let root: Root | null = null;
beforeEach(() => {
  mockIos = false;
  listeners = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, cb: (e: KeyboardEvent) => void) => {
    (listeners[name] ??= []).push(cb);
    return { remove: () => void (listeners[name] = listeners[name]!.filter((l) => l !== cb)) };
  }) as never);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 800, scale: 2, fontScale: 1 });
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
  native.measureInWindow.mockReset();
});

async function render(el: ReactElement) {
  root = createRoot();
  await act(async () => root!.render(el));
  return root;
}
const shown = () => root!.container.queryAll((n) => n.type === 'Text').map((n) => n.children.join(''));
/** Keyboard 300 high on an 800 screen, top at 500. */
const kbEvent = (extra: Partial<KeyboardEvent> = {}) => ({ duration: 0, easing: 'keyboard', endCoordinates: { screenX: 0, screenY: 500, width: 360, height: 300 }, ...extra }) as KeyboardEvent;
/** A form filling the whole window. */
const form = { current: { measureInWindow: (cb: Cb) => cb(0, 0, 360, 800) } as never };

// ------------------------------------------------------------------------------------------------ useKeyboardOverlap

describe('useKeyboardOverlap', () => {
  let layout: () => void = () => {};
  function Plain() {
    const k = useKeyboardOverlap(form);
    layout = k.onLayout;
    return <Text>{String(k.overlap)}</Text>;
  }
  function Delayed() {
    return <Text>{String(useKeyboardOverlap(form, 220).overlap)}</Text>;
  }
  function Following() {
    return <Text>{String(useKeyboardOverlap(form, 0, [], true).overlap)}</Text>;
  }

  it('keyboard.ts:60-62/76/91/98 Android, default arguments: a layout with no keyboard keeps 0; did-show / did-hide move it at once', async () => {
    await render(<Plain />);
    expect(Object.keys(on).sort()).toEqual(['keyboardDidHide', 'keyboardDidShow']);
    await act(async () => layout());
    expect(shown()).toEqual(['0']);
    await act(async () => on.keyboardDidShow!(kbEvent()));
    expect(shown()).toEqual(['300']);
    await act(async () => on.keyboardDidHide!(kbEvent()));
    expect(shown()).toEqual(['0']);
  });

  it('keyboard.ts:84/85 the keyboard is already up when the sheet opens: padded at once; a phone that gives no metrics: nothing', async () => {
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    const metrics = jest.spyOn(Keyboard, 'metrics').mockReturnValue(kbEvent().endCoordinates);
    await render(<Plain />);
    expect(shown()).toEqual(['300']);
    await act(async () => root!.unmount());
    metrics.mockReturnValue(undefined);
    await render(<Plain />);
    expect(shown()).toEqual(['0']);
  });

  it('keyboard.ts:103 a hide delay: a number pad swapped for a text keyboard does not move the form; a real hide does, later', async () => {
    jest.useFakeTimers();
    await render(<Delayed />);
    await act(async () => on.keyboardDidShow!(kbEvent()));
    await act(async () => on.keyboardDidHide!(kbEvent()));
    await act(async () => void jest.advanceTimersByTime(100));
    expect(shown()).toEqual(['300']);
    // The other keyboard shows before the delay is over: the hide never happened.
    await act(async () => on.keyboardDidShow!(kbEvent()));
    await act(async () => void jest.advanceTimersByTime(500));
    expect(shown()).toEqual(['300']);
    await act(async () => on.keyboardDidHide!(kbEvent()));
    await act(async () => void jest.advanceTimersByTime(219));
    expect(shown()).toEqual(['300']);
    await act(async () => void jest.advanceTimersByTime(1));
    expect(shown()).toEqual(['0']);
  });

  it('keyboard.ts:118 iOS, a keyboard that moves with no duration (hardware keyboard bar): no animation asked', async () => {
    mockIos = true;
    const move = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    await render(<Following />);
    await act(async () => on.keyboardWillShow!(kbEvent({ duration: 0 })));
    expect(shown()).toEqual(['300']);
    expect(move).not.toHaveBeenCalled();
  });

  it('keyboard.ts:121 iOS, an easing React Native does not know: the form moves with the keyboard curve', async () => {
    mockIos = true;
    const move = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    await render(<Following />);
    await act(async () => on.keyboardWillShow!(kbEvent({ duration: 5, easing: 'bounceOut' as never })));
    expect(move).toHaveBeenCalledWith({ duration: 10, update: { duration: 10, type: 'keyboard' } });
  });
});

describe('revealOffset', () => {
  it('keyboard.ts:193 a field taller than the room above the keyboard: its top is kept in view, not its bottom', () => {
    // Room 116 … 434; the field 300 … 700 cannot fit: scroll so its top sits at 116.
    expect(revealOffset({ offset: 0, view: { y: 100, height: 600 }, contentHeight: 1200, keyboardTop: 450, field: { y: 300, height: 400 } })).toBe(184);
  });
});

// ------------------------------------------------------------------------------------------------ iOS: useRevealFocused

describe('iOS KeyboardScrollView (useRevealFocused)', () => {
  const scrollTo = jest.fn();
  let innerRef: unknown = { id: 'inner' };
  const fit = (node: unknown) =>
    node &&
    Object.assign(node as object, {
      scrollTo,
      getInnerViewRef: () => innerRef,
      // The scroll view 0 … 600 on screen; its content 1200 high, not scrolled.
      measureInWindow: (cb: Cb) => cb(0, 0, 360, 600),
    });
  const input = (fieldY: number, inside = true) => ({
    measureLayout: (_to: unknown, ok: () => void, fail: () => void) => (inside ? ok() : fail()),
    measureInWindow: (cb: Cb) => cb(0, fieldY, 360, 50),
  });
  /** The keyboard shows; the next frame measures (a real rAF, then the measuring promises). */
  const keyboardShows = () =>
    act(async () => {
      on.keyboardDidShow!(kbEvent());
      await new Promise((r) => setTimeout(r, 40));
    });
  beforeEach(() => {
    mockIos = true;
    scrollTo.mockClear();
    innerRef = { id: 'inner', measureInWindow: (cb: Cb) => cb(0, 0, 360, 1200) };
  });
  const view = (ref: ((n: unknown) => void) | { current: unknown }) => (
    <KeyboardScrollView ref={ref as never}>
      <Text>Fields</Text>
    </KeyboardScrollView>
  );

  it('keyboard.ts:207/223 + keyboardAvoid:101 a function ref: a field behind the keyboard is scrolled above it', async () => {
    const seen: unknown[] = [];
    await render(view((n) => (seen.push(n), fit(n))));
    expect(seen[0]).toBeTruthy();
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(input(520) as never);
    innerRef = { id: 'inner', measureInWindow: (cb: Cb) => cb(0, 0, 360, 1200) };
    await keyboardShows();
    // Field bottom 570 → keyboard top 500 − 16 → 86 down.
    expect(scrollTo).toHaveBeenCalledWith({ y: 86, animated: true });
  });

  it('keyboard.ts:223 + keyboardAvoid:102 an object ref: a field already above the keyboard does not scroll', async () => {
    const ref = createRef<unknown>();
    await render(view(ref));
    fit(ref.current);
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(input(100) as never);
    await keyboardShows();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboard.ts:218 a field of another scroll view (a sheet over the form): this one stays still', async () => {
    const ref = createRef<unknown>();
    await render(view(ref));
    fit(ref.current);
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(input(520, false) as never);
    await keyboardShows();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboard.ts:216 nothing focused, or a scroll view without its content view: nothing to do', async () => {
    const ref = createRef<unknown>();
    await render(view(ref));
    fit(ref.current);
    const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(null as never);
    await keyboardShows();
    focused.mockReturnValue(input(520) as never);
    innerRef = null;
    await keyboardShows();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboard.ts:216 the form left before the next frame: nothing measured, nothing scrolled', async () => {
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(input(520) as never);
    const ref = { current: null as unknown };
    function Probe() {
      useRevealFocused(ref as never);
      return null;
    }
    await render(<Probe />);
    await keyboardShows();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboard.ts:209 Android: the hook listens to nothing (AndroidScroll does the work)', async () => {
    mockIos = false;
    function Probe() {
      useRevealFocused({ current: null });
      return null;
    }
    await render(<Probe />);
    expect(Object.keys(on)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ Android: AndroidScroll

describe('Android KeyboardScrollView', () => {
  const scrollTo = jest.fn();
  let inner: { measureInWindow: (cb: Cb) => void } | null = null;
  const fit = (node: unknown) =>
    node &&
    Object.assign(node as object, {
      scrollTo,
      getInnerViewRef: () => inner,
      // The scroll view 100 … 700 on screen.
      measureInWindow: (cb: Cb) => cb(0, 100, 360, 600),
    });
  /** The focused field's block, `y` … `y + 100`, inside this scroll view. */
  const block = (y: number, measureLayout = true) => ({
    measureInWindow: (cb: Cb) => cb(0, y, 360, 100),
    ...(measureLayout ? { measureLayout: (_to: unknown, ok: () => void) => ok() } : null),
  });
  const focusField = async (target: ReturnType<typeof block>) => {
    const { reportFieldFocus } = jest.requireActual<typeof import('../keyboard')>('../keyboard');
    await act(async () => reportFieldFocus(target));
  };
  const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
  beforeEach(() => {
    jest.useFakeTimers();
    scrollTo.mockClear();
    inner = { measureInWindow: (cb: Cb) => cb(0, 100, 360, 900) };
    jest.spyOn(Keyboard, 'metrics').mockReturnValue(kbEvent().endCoordinates);
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({} as never);
  });

  it('keyboardAvoid:125 the keyboard opens with no field reported, or the field lost focus: no scroll', async () => {
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(
      <KeyboardScrollView ref={ref}>
        <Text>Fields</Text>
      </KeyboardScrollView>,
    );
    fit(ref.current);
    await act(async () => on.keyboardDidShow!(kbEvent()));
    await wait(1000);
    (TextInput.State.currentlyFocusedInput as jest.Mock).mockReturnValue(null);
    await focusField(block(450));
    await wait(1000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboardAvoid:132 the field block is already above the keyboard: the page does not move', async () => {
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(<KeyboardScrollView ref={ref} />);
    fit(ref.current);
    // Block 200 … 300, room 116 … 484.
    await focusField(block(200));
    await wait(1000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboardAvoid:144 a field block that cannot say where it is in the content: left alone', async () => {
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(<KeyboardScrollView ref={ref} />);
    fit(ref.current);
    await focusField(block(450, false));
    await wait(1000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboardAvoid:137/138/179 compact sheet (revealToEnd), object ref: scrolls on to the end when the field stays in sight', async () => {
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(<KeyboardScrollView ref={ref} revealToEnd />);
    fit(ref.current);
    // Field 300 … 400; the content ends at 1000; the keyboard top at 500 → 500 further shows the end, the field top would be at -200: no.
    // Content ending at 600 → 100 further, the field top 200 ≥ 100: yes.
    inner = { measureInWindow: (cb: Cb) => cb(0, 100, 360, 500) };
    await focusField(block(300));
    await wait(100);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 100, animated: true });
  });

  it('keyboardAvoid:138 compact sheet, the end too far below: only the field is brought above the keyboard', async () => {
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(<KeyboardScrollView ref={ref} revealToEnd />);
    fit(ref.current);
    inner = { measureInWindow: (cb: Cb) => cb(0, 100, 360, 1500) };
    await focusField(block(450));
    await wait(100);
    // Block bottom 550 → keyboard top 500 − 16 → 66.
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 66, animated: true });
  });

  it('keyboardAvoid:137 compact sheet whose content view is not there: the field alone', async () => {
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(<KeyboardScrollView ref={ref} revealToEnd />);
    fit(ref.current);
    const target = { measureInWindow: (cb: Cb) => cb(0, 450, 360, 100), measureLayout: (_to: unknown, ok: () => void) => ok() };
    // The content view is there when the field is checked, gone when it is measured.
    let calls = 0;
    Object.assign(ref.current as object, { getInnerViewRef: () => (calls++ === 0 ? inner : null) });
    await focusField(target);
    await wait(100);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 66, animated: true });
  });

  it('keyboardAvoid:190 a scroll soon after the focus (the platform scrolling the field itself) re-checks the field; a scroll later does not', async () => {
    const scrolled = jest.fn();
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    await render(<KeyboardScrollView ref={ref} onScroll={scrolled} />);
    fit(ref.current);
    const sv = root!.container.queryAll((n) => n.type === 'RCTScrollView')[0]!;
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    await focusField(block(450));
    await wait(1000);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 66, animated: true });
    scrollTo.mockClear();
    // Android scrolled the EditText flush to the keyboard by itself (offset 66 → 100): one more check puts the block back.
    await act(async () => sv.props.onScroll({ nativeEvent: { contentOffset: { y: 100 } } }));
    await wait(120);
    expect(scrollTo).toHaveBeenCalledWith({ y: 166, animated: true });
    // 1.5 s later the person scrolls: left alone.
    now.mockReturnValue(20_000);
    scrollTo.mockClear();
    await act(async () => sv.props.onScroll({ nativeEvent: { contentOffset: { y: 300 } } }));
    await wait(1000);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it('keyboardAvoid:179 no ref: the scroll view works without one, its onScroll still reaches the screen', async () => {
    const scrolled = jest.fn();
    await render(<KeyboardScrollView onScroll={scrolled} />);
    await act(async () => root!.container.queryAll((n) => n.type === 'RCTScrollView')[0]!.props.onScroll({ nativeEvent: { contentOffset: { y: 5 } } }));
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it('keyboardAvoid:172 + keyboard.ts:84 inside KeyboardAvoid: when the keyboard comes to cover the form, the field is nudged again', async () => {
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    // The KeyboardAvoid root first ends at 400, clear of the keyboard (top 500).
    native.measureInWindow.mockImplementation((cb: Cb) => cb(0, 0, 360, 400));
    const ref = createRef<ComponentRef<typeof ScrollView>>();
    function Pad() {
      return <Text>{String(useKeyboardAwarePadding(36))}</Text>;
    }
    await render(
      <KeyboardAvoid testID="form">
        <KeyboardScrollView ref={ref} />
        <Pad />
      </KeyboardAvoid>,
    );
    expect(shown()).toEqual(['36']);
    fit(ref.current);
    await focusField(block(450));
    await wait(1000);
    scrollTo.mockClear();
    // The form grows to the window bottom (800): 300 of it under the keyboard.
    native.measureInWindow.mockImplementation((cb: Cb) => cb(0, 0, 360, 800));
    const avoid = root!.container.queryAll((n) => n.props.testID === 'form')[0]!;
    await act(async () => avoid.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 800 } } }));
    expect(shown()).toEqual(['12']);
    await wait(100);
    expect(scrollTo).toHaveBeenCalledWith({ y: 66, animated: true });
  });
});
