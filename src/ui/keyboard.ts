/**
 * Keyboard room for the bottom `Sheet` (copied from A008-evenlease, B-72d). `KeyboardAvoidingView` (behavior "height") inside the sheet's Modal
 * squeezed the sheet on a landscape tablet until its scroll area had no height left: the banner and "Type it again"
 * of S-22 "Set a backup password" were drawn 0 high. Here:
 * - the overlap is measured in window coordinates and re-measured when the sheet's root changes size, so a window the
 *   system already shrank above the keyboard is not shrunk a second time; the keyboard top is the higher of the two
 *   values Android reports (Samsung edge-to-edge reports `screenY` wrong — same rule as S-15's SheetFrame, B-48);
 * - with the keyboard up the navigation-bar inset is not padded (the keyboard covers it);
 * - when what is left is too short for title + fields + footer, the footer scrolls with the fields (`compact`) so the
 *   fields always keep their height.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Dimensions, Keyboard, LayoutAnimation, TextInput, type KeyboardEvent, type KeyboardMetrics, type ScrollView, type View } from 'react-native';

import { IS_IOS } from './platform';

type ViewRef = ComponentRef<typeof View>;

/** Pixels of `frame` (window coordinates) hidden by the keyboard. */
export function keyboardOverlap(frame: { y: number; height: number }, keyboard: { screenY: number; height: number }, screenHeight: number): number {
  if (keyboard.height <= 0) return 0;
  // iOS with "Prefer Cross-Fade Transitions" may report a top of 0: the height still says where the keyboard is.
  const byHeight = screenHeight - keyboard.height;
  const top = keyboard.screenY > 0 ? Math.min(keyboard.screenY, byHeight) : byHeight;
  return Math.max(0, Math.round(frame.y + frame.height - top));
}

/** Below this much room (dp, under the status bar and above the keyboard) the sheet's footer scrolls with its body. */
export const SHEET_COMPACT_ROOM = 440;

export interface SheetRoom {
  /** Space between the sheet's bottom edge and the window's bottom (the keyboard). */
  keyboardSpace: number;
  maxHeight: number;
  paddingBottom: number;
  compact: boolean;
}

/** Height budget of a bottom sheet in a full-screen Modal of `windowHeight`, `overlap` px of it under the keyboard. */
export function sheetRoom(windowHeight: number, overlap: number, insets: { top: number; bottom: number }): SheetRoom {
  if (overlap <= 0) {
    // B-106: never above the status bar / notch (SE at AX3: 92 % of the window still reached under it).
    const maxHeight = Math.min(Math.round(windowHeight * 0.92), windowHeight - insets.top - 16);
    return { keyboardSpace: 0, maxHeight, paddingBottom: Math.max(insets.bottom, 8) + 20, compact: maxHeight < SHEET_COMPACT_ROOM };
  }
  const room = Math.max(0, windowHeight - overlap - insets.top - 8);
  return { keyboardSpace: overlap, maxHeight: room, paddingBottom: 12, compact: room < SHEET_COMPACT_ROOM };
}

/**
 * Keyboard overlap of the view behind `ref` (call `onLayout` from that view's onLayout). `hideDelayMs`: wait this long
 * before treating a "keyboard hidden" event as real — switching between a number pad and a text keyboard sends hide then
 * show, and a native sheet that shrank and grew back in between ended up mis-placed or gone (B-47, S-18).
 * `settleMs`: measure again this long after the keyboard showed — a native sheet moves with no JS layout event, so the
 * first measure can be taken mid-animation. `follow`: the form moves together with the keyboard (iOS, which says so
 * before it moves; what `KeyboardAvoidingView` does).
 */
export function useKeyboardOverlap(
  ref: RefObject<ViewRef | null>,
  hideDelayMs = 0,
  settleMs: readonly number[] = [],
  follow = false,
): { overlap: number; onLayout: () => void } {
  const [overlap, setOverlap] = useState(0);
  const shown = useRef(0);
  const keyboard = useRef<KeyboardMetrics | null>(null);
  const put = useCallback((next: number, e?: KeyboardEvent) => {
    if (next === shown.current) return;
    shown.current = next;
    if (e) moveWithKeyboard(e);
    setOverlap(next);
  }, []);
  const measure = useCallback(
    (e?: KeyboardEvent) => {
      const kb = keyboard.current;
      if (!kb) return put(0);
      ref.current?.measureInWindow((_x: number, y: number, _w: number, height: number) => put(keyboardOverlap({ y, height }, kb, Dimensions.get('screen').height), e));
    },
    [ref, put],
  );
  const onLayout = useCallback(() => measure(), [measure]);
  useEffect(() => {
    // Already up when the sheet opens (a field of the screen behind had focus).
    if (Keyboard.isVisible?.()) {
      keyboard.current = Keyboard.metrics?.() ?? null;
      measure();
    }
    const ios = IS_IOS;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout>[] = [];
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      clearTimeout(hideTimer);
      keyboard.current = e.endCoordinates;
      measure(ios && follow ? e : undefined);
      settle.forEach(clearTimeout);
      settle = settleMs.map((ms) => setTimeout(() => measure(), ms));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      const gone = () => {
        keyboard.current = null;
        put(0, ios && follow ? e : undefined);
      };
      if (hideDelayMs > 0) hideTimer = setTimeout(gone, hideDelayMs);
      else gone();
    });
    return () => {
      clearTimeout(hideTimer);
      settle.forEach(clearTimeout);
      show.remove();
      hide.remove();
    };
  }, [measure, put, hideDelayMs, settleMs, follow]);
  return { overlap, onLayout };
}

/** The next layout change runs with the keyboard's own duration and curve. */
function moveWithKeyboard({ duration, easing }: KeyboardEvent) {
  if (!duration) return;
  // 10 ms is the least iOS takes.
  const ms = Math.max(10, duration);
  LayoutAnimation.configureNext({ duration: ms, update: { duration: ms, type: LayoutAnimation.Types[easing] ?? 'keyboard' } });
}

// ---- B-47: one mechanism for every form ------------------------------------------------------------------
// Edge-to-edge Android (Expo SDK 54+, Android 14 A13 …) does NOT shrink the window for the keyboard, so `adjustResize`
// does nothing and a form's lower fields stayed behind the keyboard. `KeyboardAvoid` + `KeyboardScrollView`
// (keyboardAvoid.tsx) pad the form's bottom by the measured overlap and scroll the focused field's block (label + box +
// help / error) into the room left. `TextField` reports its focus here; the pure maths below is unit-tested.

type Frame = { y: number; height: number };

/** Top of the keyboard in window coordinates (the higher of the two values Android reports), null when it is down. */
export function keyboardTop(keyboard: { screenY: number; height: number } | null | undefined, screenHeight: number): number | null {
  return keyboard && keyboard.height > 0 ? Math.min(keyboard.screenY, screenHeight - keyboard.height) : null;
}

/** Room kept above / below the field block inside the visible part of the scroll view (dp). */
export const FOCUS_MARGIN = 16;

/**
 * How far to scroll (positive = further down the content) so `field` (window coordinates) sits inside the visible part
 * of `view`: its bottom edge above the keyboard (`kbTop`, null = down), its top edge below the view's top. A block taller
 * than the room is aligned to the top so the input (right under the label) stays in sight. 0 = already visible.
 */
export function focusScrollDelta(field: Frame, view: Frame, kbTop: number | null, margin = FOCUS_MARGIN): number {
  const top = view.y + margin;
  const bottom = Math.min(view.y + view.height, kbTop ?? Infinity) - margin;
  const fieldBottom = field.y + field.height;
  if (field.height > bottom - top) return Math.round(field.y - top);
  if (fieldBottom > bottom) return Math.round(fieldBottom - bottom);
  if (field.y < top) return Math.round(field.y - top);
  return 0;
}

/**
 * Compact sheet (the Save button scrolls with the fields): how far to scroll so the END of the content shows above the
 * keyboard, when the focused field fits on screen together with it. null = it does not fit, or it already shows.
 */
export function endScrollDelta(field: Frame, view: Frame, kbTop: number | null, contentBottom: number): number | null {
  const delta = Math.round(contentBottom - Math.min(view.y + view.height, kbTop ?? Infinity));
  return delta > 0 && field.y - delta >= view.y ? delta : null;
}

export interface FieldFocusTarget {
  measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}
type FocusListener = (target: FieldFocusTarget) => void;
const focusListeners = new Set<FocusListener>();
/** A form field took focus; `target` is its whole block (label + box + help / error). */
export function reportFieldFocus(target: FieldFocusTarget | null | undefined) {
  if (target) focusListeners.forEach((l) => l(target));
}
export function onFieldFocus(listener: FocusListener): () => void {
  focusListeners.add(listener);
  return () => {
    focusListeners.delete(listener);
  };
}

// ---- iOS: focused field above the keyboard (from A002, iOS QA B4) ------------------------------------------------

/**
 * Scroll offset that brings the focused field (window coordinates) inside the part of the scroll view above the
 * keyboard, `margin` from its edges; null when it is already there. `toEnd`: then as far down as the field's top allows
 * — a compact sheet keeps its footer (the primary button) in the scroll body, so this shows it too.
 */
export function revealOffset(p: { offset: number; view: Frame; contentHeight: number; field: Frame; keyboardTop: number; margin?: number; toEnd?: boolean }): number | null {
  const margin = p.margin ?? 16;
  const top = p.view.y + margin;
  const bottom = Math.min(p.view.y + p.view.height, p.keyboardTop) - margin;
  let delta = 0;
  if (p.field.y + p.field.height > bottom) delta = p.field.y + p.field.height - bottom;
  if (p.field.y - delta < top) delta = p.field.y - top; // taller than the room: keep its top in view
  if (p.toEnd) delta = Math.max(delta, p.field.y - top);
  const max = Math.max(0, p.contentHeight - p.view.height);
  const target = Math.round(Math.min(max, Math.max(0, p.offset + delta)));
  return Math.abs(target - p.offset) < 1 ? null : target;
}

type Measurable = { measureInWindow(cb: (x: number, y: number, w: number, h: number) => void): void };
const frameOf = (v: Measurable) => new Promise<Frame>((ok) => v.measureInWindow((_x, y, _w, height) => ok({ y, height })));

/**
 * iOS: when the keyboard shows — iOS sends it again on every move to another field — scroll `ref` so the focused field
 * sits above it. Fields of another scroll view (a sheet over this screen) are left alone. `KeyboardScrollView` uses it.
 */
export function useRevealFocused(ref: RefObject<ComponentRef<typeof ScrollView> | null>, toEnd = false): void {
  useEffect(() => {
    if (!IS_IOS) return;
    const sub = Keyboard.addListener('keyboardDidShow', (e) => {
      requestAnimationFrame(() => {
        void (async () => {
          const sv = ref.current;
          const input = TextInput.State.currentlyFocusedInput() as ViewRef | null;
          const inner = sv?.getInnerViewRef() as ViewRef | null;
          if (!sv || !input || !inner) return;
          const inside = await new Promise<boolean>((ok) => input.measureLayout(inner, () => ok(true), () => ok(false)));
          if (!inside) return;
          const [view, content, field] = await Promise.all([frameOf(sv), frameOf(inner), frameOf(input)]);
          const kb = e.endCoordinates;
          const kbTop = Math.min(kb.screenY, Dimensions.get('screen').height - kb.height);
          const y = revealOffset({ offset: view.y - content.y, view, contentHeight: content.height, field, keyboardTop: kbTop, toEnd });
          if (y != null) ref.current?.scrollTo({ y, animated: true });
        })();
      });
    });
    return () => sub.remove();
  }, [ref, toEnd]);
}
