/**
 * B-47 — the ONE way a form keeps its focused field above the software keyboard. Edge-to-edge Android (Expo SDK 54+,
 * Android 14 on the A13) does not shrink the window for the keyboard, so `windowSoftInputMode=adjustResize` does
 * nothing and `KeyboardAvoidingView` (behavior undefined / "height") is unreliable inside native sheets — the lower
 * fields of "Set up your shop" stayed behind the keypad. Every screen / sheet with fields builds on these two:
 * - `KeyboardAvoid` — root of the form: pads its bottom by the part of it the keyboard covers (measured in window
 *   coordinates, `useKeyboardOverlap`), so the scroll view and a sticky footer end above the keyboard. iOS too:
 *   `KeyboardAvoidingView` knows only where it is inside its parent, so a form under a title bar was padded too little by
 *   the height of that bar, and its last buttons stayed behind the keyboard (S-14 on an iPhone 16).
 * - `KeyboardScrollView` — the form's ScrollView: when a `TextField` takes focus or the keyboard opens, scrolls the
 *   field's block (label + box + help / error) into the room above the keyboard. iOS scrolls the focused input itself
 *   (`useRevealFocused`, from A002).
 * Both go with `TextField` (it reports focus); a form needs no per-screen code.
 */
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  type ComponentRef,
  type Ref,
} from 'react';
import {
  Dimensions,
  Keyboard,
  ScrollView,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type ViewProps,
} from 'react-native';

import { endScrollDelta, focusScrollDelta, keyboardTop, onFieldFocus, useKeyboardOverlap, useRevealFocused, type FieldFocusTarget } from './keyboard';
import { IS_ANDROID, IS_IOS } from './platform';

type ViewRef = ComponentRef<typeof View>;
type ScrollRef = ComponentRef<typeof ScrollView>;

/** Pixels of the nearest `KeyboardAvoid` under the keyboard (0 = keyboard down). */
const OverlapContext = createContext(0);
export function useAvoidedOverlap(): number {
  return use(OverlapContext);
}

/** Bottom padding of a footer: `idle` (e.g. system navigation inset + 12) while the keyboard is down, `up` once it covers that inset. */
export function useKeyboardAwarePadding(idle: number, up = 12): number {
  return useAvoidedOverlap() > 0 ? up : idle;
}

/** Android: a keyboard that is gone for less than this (a number pad swapped for a text keyboard) does not move the form. iOS moves with it. */
const hideDelay = () => (IS_IOS ? 0 : 220);
/** Re-measure after the keyboard showed: a native sheet moves without a JS layout event. */
const SETTLE_MEASURE_MS = [250, 600];

export interface KeyboardAvoidProps extends ViewProps {
  /** Room between the content and the keyboard. */
  keyboardGap?: number;
}

export function KeyboardAvoid({ style, keyboardGap = 12, onLayout, children, ...rest }: KeyboardAvoidProps) {
  const ref = useRef<ViewRef>(null);
  const keyboard = useKeyboardOverlap(ref, hideDelay(), SETTLE_MEASURE_MS, true);
  const overlap = keyboard.overlap;
  return (
    <OverlapContext value={overlap}>
      <View
        ref={ref}
        {...rest}
        style={[style, overlap > 0 && { paddingBottom: overlap + keyboardGap }]}
        onLayout={(e) => {
          keyboard.onLayout();
          onLayout?.(e);
        }}
      >
        {children}
      </View>
    </OverlapContext>
  );
}

export type KeyboardScrollViewProps = ScrollViewProps & {
  ref?: Ref<ScrollRef>;
  /** Compact sheet: scroll on to the footer that sits under the fields, when the field stays in sight. */
  revealToEnd?: boolean;
};

/** `ScrollView` that scrolls the focused field above the keyboard. */
export function KeyboardScrollView({ revealToEnd, ...props }: KeyboardScrollViewProps) {
  return IS_ANDROID ? <AndroidScroll revealToEnd={revealToEnd} {...props} /> : <IosScroll revealToEnd={revealToEnd} {...props} />;
}

function IosScroll({ revealToEnd, ref, ...props }: KeyboardScrollViewProps) {
  const scroll = useRef<ScrollRef | null>(null);
  useRevealFocused(scroll, revealToEnd);
  const setRef = useCallback(
    (node: ScrollRef | null) => {
      scroll.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as { current: ScrollRef | null }).current = node;
    },
    [ref],
  );
  return <ScrollView ref={setRef} automaticallyAdjustKeyboardInsets={false} {...props} />;
}

/** Retry delays after a trigger: the first lets the padding of `KeyboardAvoid` lay out, the others catch a slow keyboard. */
const SETTLE_MS = [90, 350, 800];
/** After a trigger the platform may still scroll the focused EditText itself (flush to the edge, no room for its help / error): a scroll inside this window re-checks the field. */
const ARMED_MS = 1500;

function AndroidScroll({ revealToEnd, ref, onScroll, scrollEventThrottle, ...props }: KeyboardScrollViewProps) {
  const scroll = useRef<ScrollRef | null>(null);
  const offset = useRef(0);
  const field = useRef<FieldFocusTarget | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const armedUntil = useRef(0);
  const overlap = useAvoidedOverlap();

  const run = useCallback(() => {
    const target = field.current;
    const view = scroll.current;
    if (!target || !view || !TextInput.State.currentlyFocusedInput()) return;
    const inner = view.getInnerViewRef?.();
    const measure = () => {
      const kb = keyboardTop(Keyboard.metrics?.(), Dimensions.get('screen').height);
      view.measureInWindow((_x, vy, _w, vh) =>
        target.measureInWindow((_fx, fy, _fw, fh) => {
          const go = (delta: number) => {
            if (delta !== 0) scroll.current?.scrollTo({ y: Math.max(0, offset.current + delta), animated: true });
          };
          const block = { y: fy, height: fh };
          const room = { y: vy, height: vh };
          const toField = focusScrollDelta(block, room, kb);
          if (!revealToEnd || !inner) return go(toField);
          inner.measureInWindow((_cx, cy, _cw, ch) => go(endScrollDelta(block, room, kb, cy + ch) ?? toField));
        }),
      );
    };
    // Only the scroll view that holds the field reacts (a sheet over a form has its own).
    const rel = target as unknown as { measureLayout?: (to: unknown, ok: () => void, fail: () => void) => void };
    if (inner && rel.measureLayout) rel.measureLayout(inner, measure, () => undefined);
  }, [revealToEnd]);

  const schedule = useCallback(() => {
    armedUntil.current = Date.now() + ARMED_MS;
    timers.current.forEach(clearTimeout);
    timers.current = SETTLE_MS.map((ms) => setTimeout(run, ms));
  }, [run]);
  const recheck = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [setTimeout(run, 120)];
  }, [run]);

  useEffect(() => {
    const off = onFieldFocus((target) => {
      field.current = target;
      schedule();
    });
    const sub = Keyboard.addListener('keyboardDidShow', schedule);
    return () => {
      off();
      sub.remove();
      timers.current.forEach(clearTimeout);
    };
  }, [schedule]);

  // The keyboard moved the form's bottom (KeyboardAvoid re-measured) → the field may need another nudge.
  useEffect(() => {
    if (overlap > 0) schedule();
  }, [overlap, schedule]);

  const setRef = useCallback(
    (node: ScrollRef | null) => {
      scroll.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as { current: ScrollRef | null }).current = node;
    },
    [ref],
  );

  return (
    <ScrollView
      ref={setRef}
      scrollEventThrottle={scrollEventThrottle ?? 32}
      onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = e.nativeEvent.contentOffset.y;
        if (Date.now() < armedUntil.current) recheck();
        onScroll?.(e);
      }}
      {...props}
    />
  );
}
