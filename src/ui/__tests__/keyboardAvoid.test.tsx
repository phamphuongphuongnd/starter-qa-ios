import { act, type ReactElement } from 'react';
import { Keyboard, LayoutAnimation, Text, TextInput, type KeyboardEvent } from 'react-native';
import { createRoot } from 'test-renderer';

import { KeyboardAvoid, KeyboardScrollView, useKeyboardAwarePadding } from '../keyboardAvoid';
import { endScrollDelta, FOCUS_MARGIN, focusScrollDelta, keyboardOverlap, keyboardTop, onFieldFocus, reportFieldFocus, revealOffset, sheetRoom, type FieldFocusTarget } from '../keyboard';

/**
 * B-47 (A13, Android 14, "Set up your shop"): the number keypad covered every field under "Offsite Ads fee" and the form
 * did not scroll to the focused one — edge-to-edge Android does not resize the window, so `adjustResize` does nothing.
 * One mechanism for every form: `KeyboardAvoid` (bottom padding = the part of the form under the keyboard) +
 * `KeyboardScrollView` (focused field's block scrolled above the keyboard). Jest has no layout engine, so the measuring
 * hook is mocked and the pure maths is checked on its own; the screens were tried on the emulator (BUGS.md B-47).
 */
let mockOverlap = 0;
let mockPlatform: 'ios' | 'android' = 'android';
jest.mock('../keyboard', () => ({
  ...jest.requireActual('../keyboard'),
  useKeyboardOverlap: () => ({ overlap: mockOverlap, onLayout: jest.fn() }),
}));
jest.mock('../platform', () => ({
  get IS_IOS() {
    return mockPlatform === 'ios';
  },
  get IS_ANDROID() {
    return mockPlatform === 'android';
  },
}));

type Json = { type?: string; props?: Record<string, unknown>; children?: unknown[] } | string | null;
const nodes = (n: Json, out: Exclude<Json, string | null>[] = []) => {
  if (!n || typeof n === 'string') return out;
  out.push(n);
  (n.children ?? []).forEach((c) => nodes(c as Json, out));
  return out;
};
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style && typeof style === 'object' ? (style as Record<string, unknown>) : {};

describe('keyboardTop', () => {
  it('takes the higher of the two values Android reports; null when the keyboard is down', () => {
    expect(keyboardTop({ screenY: 1400, height: 1000 }, 2400)).toBe(1400);
    // Samsung edge-to-edge: screenY too low (under the keyboard) → screen height − keyboard height wins
    expect(keyboardTop({ screenY: 2400, height: 900 }, 2400)).toBe(1500);
    expect(keyboardTop(null, 2400)).toBeNull();
    expect(keyboardTop({ screenY: 2400, height: 0 }, 2400)).toBeNull();
  });
});

describe('focusScrollDelta', () => {
  const view = { y: 100, height: 700 }; // window 100 … 800
  it('0 when the field block is already above the keyboard', () => {
    expect(focusScrollDelta({ y: 300, height: 120 }, view, 600)).toBe(0);
  });
  it('field behind the keyboard: scrolls it up to sit FOCUS_MARGIN above the keyboard', () => {
    // block bottom 700 vs keyboard top 600 → 100 + margin
    expect(focusScrollDelta({ y: 580, height: 120 }, view, 600)).toBe(700 - (600 - FOCUS_MARGIN));
  });
  it('keyboard down: only the scroll view bottom counts', () => {
    expect(focusScrollDelta({ y: 760, height: 120 }, view, null)).toBe(880 - (800 - FOCUS_MARGIN));
    expect(focusScrollDelta({ y: 400, height: 100 }, view, null)).toBe(0);
  });
  it('block above the visible top scrolls back down (negative)', () => {
    expect(focusScrollDelta({ y: 60, height: 100 }, view, 600)).toBe(60 - (100 + FOCUS_MARGIN));
  });
  it('block taller than the room: aligned to the top so the input right under the label stays visible', () => {
    expect(focusScrollDelta({ y: 500, height: 600 }, { y: 100, height: 300 }, 400)).toBe(500 - (100 + FOCUS_MARGIN));
  });
  it('the view already shrunk above the keyboard (KeyboardAvoid padding) gives the same answer', () => {
    // visible bottom 600 either way
    expect(focusScrollDelta({ y: 580, height: 120 }, { y: 100, height: 500 }, 600)).toBe(focusScrollDelta({ y: 580, height: 120 }, view, 600));
  });
});

describe('revealOffset (iOS)', () => {
  const base = { offset: 0, view: { y: 100, height: 600 }, contentHeight: 1200, keyboardTop: 450 };
  it('null when the field is already above the keyboard, else just enough', () => {
    expect(revealOffset({ ...base, field: { y: 200, height: 50 } })).toBeNull();
    expect(revealOffset({ ...base, field: { y: 500, height: 50 } })).toBe(550 - (450 - 16));
  });
  it('toEnd goes on to the button under the fields; never past the content', () => {
    expect(revealOffset({ ...base, field: { y: 300, height: 50 }, toEnd: true })).toBe(300 - 116);
    expect(revealOffset({ ...base, contentHeight: 650, field: { y: 500, height: 50 } })).toBe(50);
  });
});

describe('sheetRoom', () => {
  const insets = { top: 24, bottom: 16 };
  it('keyboard down: under the status bar, clear of the gesture bar; a short window scrolls its footer', () => {
    expect(sheetRoom(800, 0, insets)).toEqual({ keyboardSpace: 0, maxHeight: 736, paddingBottom: 36, compact: false });
    expect(sheetRoom(400, 0, insets).compact).toBe(true);
  });
  it('keyboard up: only the room above it, and the gesture bar is no longer padded', () => {
    expect(sheetRoom(800, 320, insets)).toEqual({ keyboardSpace: 320, maxHeight: 448, paddingBottom: 12, compact: false });
  });
});

describe('field focus reports', () => {
  it('reports reach listeners until they unsubscribe; null is ignored', () => {
    const seen: unknown[] = [];
    const off = onFieldFocus((t) => seen.push(t));
    const target: FieldFocusTarget = { measureInWindow: jest.fn() };
    reportFieldFocus(target);
    reportFieldFocus(null);
    off();
    reportFieldFocus(target);
    expect(seen).toEqual([target]);
  });
});

describe('keyboardOverlap', () => {
  it('counts from the window, whatever stands above the form', () => {
    // S-14 on an iPhone 16: the form starts 147 down the screen; keyboard top 517.
    expect(keyboardOverlap({ y: 147, height: 705 }, { screenY: 517, height: 335 }, 852)).toBe(335);
    expect(keyboardOverlap({ y: 0, height: 500 }, { screenY: 517, height: 335 }, 852)).toBe(0);
  });
  // Frames of the screens in window coordinates. Keyboards measured on the simulators: iPhone 16 (top 517), iPad Pro 13"
  // upright (top 973) and on its side (top 534). 55 = only the bar an iPad shows with a hardware keyboard, not measured.
  const IPHONE = { h: 852, keyboards: [335] };
  const IPAD = { h: 1376, keyboards: [403, 55] };
  const IPAD_WIDE = { h: 1032, keyboards: [498, 55] };
  const PLACES = [
    ['the whole window (dialog)', 0, 0],
    ['under a title bar (S-20, S-24)', 103, 0],
    ['under a title bar on an iPad', 88, 0],
    ['under a title bar and the steps (S-14)', 147, 0],
    ['under a title bar at 200 % text', 190, 0],
    ['in a tab, above the tab bar', 103, 83],
    ['ends far above the window edge', 200, 600],
  ] as const;
  it.each([IPHONE, IPAD, IPAD_WIDE].flatMap((w) => PLACES.map(([place, above, below]) => [w.h, place, above, below, w.keyboards] as const)))(
    'window %s, form %s: what is left ends exactly at the keyboard, or is untouched when it is clear of it',
    (h, _place, above, below, keyboards) => {
      const frame = { y: above, height: Math.max(0, h - above - below) };
      for (const kb of keyboards) {
        const top = h - kb;
        const end = frame.y + frame.height - keyboardOverlap(frame, { screenY: top, height: kb }, h);
        expect(end).toBe(Math.min(h - below, top));
      }
    },
  );
  it.each([
    ['iPhone 16', 115, 852, 517, 505],
    ['iPad Pro 13", upright', 88, 1376, 973, 961],
    ['iPad Pro 13", on its side', 88, 1032, 534, 522],
  ])('%s, S-24: the scroll area ends where it was measured, 12 above the keyboard', (_device, y, h, top, end) => {
    expect(h - keyboardOverlap({ y, height: h - y }, { screenY: top, height: h - top }, h) - 12).toBe(end);
  });
  it('a top of 0 (iOS, Prefer Cross-Fade Transitions) never squeezes the form to nothing', () => {
    expect(keyboardOverlap({ y: 147, height: 705 }, { screenY: 0, height: 335 }, 852)).toBe(335);
    expect(keyboardOverlap({ y: 147, height: 705 }, { screenY: 0, height: 0 }, 852)).toBe(0);
  });
});

describe('useKeyboardOverlap on iOS', () => {
  const { useKeyboardOverlap } = jest.requireActual<typeof import('../keyboard')>('../keyboard');
  const NO_SETTLE: number[] = [];
  const form = { current: { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, 147, 393, 705) } as never };
  function Probe({ follow }: { follow: boolean }) {
    return <Text>{String(useKeyboardOverlap(form, 0, NO_SETTLE, follow).overlap)}</Text>;
  }
  const event = (screenY: number) => ({ duration: 250, easing: 'keyboard', endCoordinates: { screenX: 0, screenY, width: 393, height: 335 } }) as KeyboardEvent;

  afterEach(() => {
    mockPlatform = 'android';
    jest.restoreAllMocks();
  });

  it.each([true, false])('follows the keyboard up and down before it moves; animated only when asked (%s)', async (follow) => {
    mockPlatform = 'ios';
    const fake = jest.requireActual('react-native') as typeof import('react-native');
    jest.spyOn(fake.Dimensions, 'get').mockReturnValue({ width: 393, height: 852, scale: 3, fontScale: 1 });
    const on: Record<string, (e: KeyboardEvent) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, cb: (e: KeyboardEvent) => void) => {
      on[name] = cb;
      return { remove: jest.fn() };
    }) as never);
    const move = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    const root = createRoot();
    await act(async () => root.render(<Probe follow={follow} />));
    const overlap = () => nodes(root.container.toJSON() as Json).find((n) => n.type === 'Text')!.children;
    expect(Object.keys(on).sort()).toEqual(['keyboardWillHide', 'keyboardWillShow']);

    await act(async () => on.keyboardWillShow!(event(517)));
    expect(overlap()).toEqual(['335']);
    // iOS says it again on every move to another field: nothing changes, nothing to animate.
    await act(async () => on.keyboardWillShow!(event(517)));
    expect(move).toHaveBeenCalledTimes(follow ? 1 : 0);
    await act(async () => on.keyboardWillHide!(event(852)));
    expect(overlap()).toEqual(['0']);
    expect(move).toHaveBeenCalledTimes(follow ? 2 : 0);
    if (follow) expect(move).toHaveBeenLastCalledWith({ duration: 250, update: { duration: 250, type: 'keyboard' } });
    await act(async () => root.unmount());
  });
});

describe('KeyboardAvoid / KeyboardScrollView', () => {
  afterEach(() => {
    mockOverlap = 0;
    mockPlatform = 'android';
  });

  async function render(ui: ReactElement) {
    const root = createRoot();
    await act(async () => root.render(ui));
    return root;
  }

  it.each(['android', 'ios'] as const)('%s: bottom padding = overlap + gap while the keyboard covers the form, the style padding otherwise', async (platform) => {
    mockPlatform = platform;
    const view = (
      <KeyboardAvoid testID="form" keyboardGap={12} style={{ flex: 1, paddingBottom: 40 }}>
        <Text>Field</Text>
      </KeyboardAvoid>
    );
    let root = await render(view);
    let form = nodes(root.container.toJSON() as Json).find((n) => n.props?.testID === 'form')!;
    expect(flat(form.props!.style)).toMatchObject({ flex: 1, paddingBottom: 40 });
    await act(async () => root.unmount());

    mockOverlap = 300;
    root = await render(view);
    form = nodes(root.container.toJSON() as Json).find((n) => n.props?.testID === 'form')!;
    expect(flat(form.props!.style)).toMatchObject({ flex: 1, paddingBottom: 312 });
    await act(async () => root.unmount());
  });

  it.each(['android', 'ios'] as const)('%s: a footer drops the navigation-bar padding once the keyboard covers it', async (platform) => {
    mockPlatform = platform;
    function Footer() {
      return <Text testID="pad">{String(useKeyboardAwarePadding(36))}</Text>;
    }
    const view = (
      <KeyboardAvoid>
        <Footer />
      </KeyboardAvoid>
    );
    let root = await render(view);
    expect(nodes(root.container.toJSON() as Json).find((n) => n.props?.testID === 'pad')!.children).toEqual(['36']);
    await act(async () => root.unmount());
    mockOverlap = 280;
    root = await render(view);
    expect(nodes(root.container.toJSON() as Json).find((n) => n.props?.testID === 'pad')!.children).toEqual(['12']);
    await act(async () => root.unmount());
  });

  it('Android scroll view: a field focus report scrolls its block above the keyboard; another scroll view ignores it', async () => {
    jest.useFakeTimers();
    const fake = jest.requireActual('react-native') as typeof import('react-native');
    jest.spyOn(fake.Keyboard, 'metrics').mockReturnValue({ screenX: 0, screenY: 1500, width: 1080, height: 900 });
    jest.spyOn(fake.Dimensions, 'get').mockReturnValue({ width: 1080, height: 2400, scale: 1, fontScale: 1 });
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({} as never);

    let scrolled: number | null = null;
    const scrollTo = jest.fn((o: { y: number }) => (scrolled = o.y));
    const refs: { current: unknown } = { current: null };
    const root = await render(
      <KeyboardScrollView
        ref={(node) => {
          refs.current = node;
          if (node) {
            Object.assign(node as object, {
              scrollTo,
              getInnerViewRef: () => ({ id: 'inner' }),
              measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, 100, 1080, 2000),
            });
          }
        }}
      >
        <Text>Field</Text>
      </KeyboardScrollView>,
    );

    const inside: FieldFocusTarget & { measureLayout: (to: unknown, ok: () => void, fail: () => void) => void } = {
      measureInWindow: (cb) => cb(0, 1450, 900, 200), // block 1450 … 1650, keyboard top 1500
      measureLayout: (_to, ok) => ok(),
    };
    await act(async () => reportFieldFocus(inside));
    await act(async () => jest.advanceTimersByTime(120));
    // bottom 1650 → keyboard top 1500 − margin 16 → 166 further
    expect(scrollTo).toHaveBeenCalledWith({ y: 166, animated: true });

    scrollTo.mockClear();
    const elsewhere = { ...inside, measureLayout: (_to: unknown, _ok: () => void, fail: () => void) => fail() };
    await act(async () => reportFieldFocus(elsewhere));
    await act(async () => jest.advanceTimersByTime(500));
    expect(scrollTo).not.toHaveBeenCalled();

    await act(async () => root.unmount());
    jest.useRealTimers();
    jest.restoreAllMocks();
    expect(scrolled).toBe(166);
  });
});

describe('compact sheet on Android: Save shows above the keyboard (360×640 dp, 200 % text, measured on the emulator)', () => {
  const view = { y: 106, height: 235 };
  it('last field: scrolls on to the end, the field stays in sight', () => {
    expect(endScrollDelta({ y: 203, height: 120 }, view, 341, 409)).toBe(68);
  });
  it('a field too far up stays where it is; nothing to do when the end already shows', () => {
    expect(endScrollDelta({ y: 120, height: 140 }, view, 341, 469)).toBeNull();
    expect(endScrollDelta({ y: 120, height: 60 }, view, null, 300)).toBeNull();
  });
});
