import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type AccessibilityActionEvent, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';

import { font, useTheme } from '@/theme';

import { Icon } from './icons/Icon';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';

/** Position along the track (0 … length) → value on the step grid, inside min … max. Pure. */
export function valueAt(pos: number, length: number, min: number, max: number, step: number): number {
  if (length <= 0) return min;
  const raw = min + (Math.min(length, Math.max(0, pos)) / length) * (max - min);
  const snapped = min + Math.round((raw - min) / step) * step;
  return Math.min(max, Math.max(min, +snapped.toFixed(6)));
}

export interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Every change while dragging. */
  onChange: (v: number) => void;
  /** Once, when the finger lifts (save, re-run the line filter). */
  onCommit?: (v: number) => void;
  accessibilityLabel: string;
  /** Spoken and shown value ("55 %"). */
  format?: (v: number) => string;
  /** One swipe up / down with a screen reader (default: a tenth of the range, at least `step`). */
  a11yStep?: number;
  testID?: string;
}

/** Swipes closer together than this are said as one, the last value. */
const SAY_AFTER_MS = 250;

/** The touch and accessibility half of both sliders. `vertical`: max at the top. */
function useTrack({ value, min, max, step = 1, onChange, onCommit, accessibilityLabel, format, a11yStep }: SliderProps, vertical: boolean) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const frame = useRef({ start: 0, length: 0 });
  const last = useRef(value);
  const [drag, setDrag] = useState<number | null>(null);
  // Set by a screen reader and not said yet; the screen may still have to render it.
  const asked = useRef<number | null>(null);
  const say = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(say.current), []);

  const read = (e: GestureResponderEvent) => {
    const { start, length } = frame.current;
    const pos = vertical ? start + length - e.nativeEvent.pageY : e.nativeEvent.pageX - start;
    const v = valueAt(pos, length, min, max, step);
    if (v !== last.current) {
      last.current = v;
      onChange(v);
    }
    setDrag(v);
  };
  const end = () => {
    setDrag(null);
    onCommit?.(last.current);
  };
  const bump = a11yStep ?? Math.max(step, (max - min) / 10);
  const shown = drag ?? value;
  const words = (v: number) => format?.(v) ?? String(v);
  return {
    ref,
    shown,
    dragging: drag !== null,
    ratio: max > min ? (Math.min(max, Math.max(min, shown)) - min) / (max - min) : 0,
    props: {
      accessible: true,
      accessibilityRole: 'adjustable' as const,
      accessibilityLabel,
      // TalkBack hears a new value from React Native 200 ms after the swipe, ready or not: on a screen that is slow to render (S-06)
      // it says the one before. An empty `text` turns that off (and is not read), and the value is said below. VoiceOver reads `text`.
      accessibilityValue: Platform.OS === 'android' ? { min, max, now: Math.round(shown), text: '' } : { min, max, now: shown, text: words(shown) },
      accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
      onAccessibilityAction: (e: AccessibilityActionEvent) => {
        const v = Math.min(max, Math.max(min, (asked.current ?? value) + (e.nativeEvent.actionName === 'increment' ? bump : -bump)));
        asked.current = v;
        clearTimeout(say.current);
        say.current = setTimeout(() => {
          asked.current = null;
          if (Platform.OS === 'android') AccessibilityInfo.announceForAccessibility(words(v));
        }, SAY_AFTER_MS);
        onChange(v);
        onCommit?.(v);
      },
      onStartShouldSetResponder: () => true,
      onMoveShouldSetResponder: () => true,
      onResponderTerminationRequest: () => false,
      onResponderGrant: (e: GestureResponderEvent) => {
        last.current = value;
        // Where the track is now: the page may have scrolled or the window resized since the last touch.
        ref.current?.measureInWindow((x, y, w, h) => {
          frame.current = vertical ? { start: y, length: h } : { start: x, length: w };
          read(e);
        });
      },
      onResponderMove: read,
      onResponderRelease: end,
      onResponderTerminate: end,
    },
  };
}

/** Horizontal slider (S-07 brightness, S-13 detail, S-14): 6 dp track, 24 dp thumb, 48 dp touch height. */
export function Slider({ style, testID, ...p }: SliderProps & { style?: StyleProp<ViewStyle> }) {
  const { colors, fixed } = useTheme();
  const { ref, ratio, props } = useTrack(p, false);
  const pct = `${ratio * 100}%` as const;
  return (
    <View {...props} testID={testID} style={[styles.h, style]}>
      <View ref={ref} collapsable={false} style={[styles.hTrack, { backgroundColor: colors.surfaceSunken }]}>
        <View style={{ width: pct, height: '100%', borderRadius: 3, backgroundColor: colors.primary }} />
        <View style={[styles.thumb, styles.hThumb, { left: pct, backgroundColor: fixed.onGlass, borderColor: colors.primary }]} />
      </View>
    </View>
  );
}

/**
 * S-06 opacity: vertical slider on the left edge, in a dark glass capsule so it also shows on white paper
 * (DOI-CHIEU #2). The value bubble appears beside the thumb only while dragging. `height` = the whole capsule.
 */
export function OpacitySlider({ height = 320, style, testID, ...p }: SliderProps & { height?: number; style?: StyleProp<ViewStyle> }) {
  const { fixed } = useTheme();
  const { ref, ratio, props, shown, dragging } = useTrack(p, true);
  const pct = `${ratio * 100}%` as const;
  return (
    <View {...props} testID={testID} style={[styles.v, { height, backgroundColor: fixed.glassOnPaper }, style]}>
      <Icon name="eye" size={20} color={fixed.onGlass} />
      <View ref={ref} collapsable={false} style={styles.vArea}>
        <View style={[styles.vTrack, { backgroundColor: fixed.glassStrong, borderColor: fixed.onGlass }]}>
          <View style={[styles.vFill, { height: pct, backgroundColor: fixed.onGlass }]} />
        </View>
        <View style={[styles.vThumb, { bottom: pct }]}>
          <View style={[styles.thumb, { width: 26, height: 26, borderRadius: 13, borderWidth: 1, backgroundColor: fixed.onGlass, borderColor: fixed.glassStrong }]} />
          {dragging ? (
            <View pointerEvents="none" style={[styles.bubble, { backgroundColor: fixed.onGlass }]}>
              <Txt numberOfLines={1} maxFontSizeMultiplier={1.4} style={[font(800, 13, 18), { color: fixed.glassInk }]}>
                {p.format?.(shown) ?? String(shown)}
              </Txt>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  h: { minHeight: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: 12 },
  hTrack: { height: 6, borderRadius: 3 },
  thumb: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, boxShadow: '0 2px 6px rgba(0,0,0,0.2)' },
  hThumb: { position: 'absolute', top: -9, marginLeft: -12 },
  v: { width: TOUCH_MIN, borderRadius: TOUCH_MIN / 2, alignItems: 'center', paddingTop: 10, paddingBottom: 18, gap: 18 },
  vArea: { flex: 1, width: TOUCH_MIN, alignItems: 'center' },
  vTrack: { flex: 1, width: 8, borderRadius: 4, borderWidth: 1, overflow: 'hidden', justifyContent: 'flex-end' },
  vFill: { width: '100%' },
  vThumb: { position: 'absolute', left: 0, width: TOUCH_MIN, height: 26, marginBottom: -13, alignItems: 'center' },
  bubble: { position: 'absolute', left: TOUCH_MIN + 2, top: -4, minHeight: 34, minWidth: 60, borderRadius: 17, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
});
