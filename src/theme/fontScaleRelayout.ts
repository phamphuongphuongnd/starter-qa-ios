import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useWindowDimensions, type ViewStyle } from 'react-native';

/**
 * The phone's text size changed while the app is open (STARTER BB-93). MainActivity keeps running (fontScale in
 * android:configChanges — plugins/withConfigChanges.js: an unsaved form survives), and React Native 0.88 hands the new
 * size to its root, but the root's clone only dirties layout when the window SIZE changes (RootShadowNode::clone), so no
 * text is measured again until some other change happens to lay the tree out — the open screen kept the old size until
 * a tab switch. Android also tells JS the new `fontScale` only on resume; `modules/system-bars` now forwards it at once.
 *
 * Here, when `fontScale` changes: a few epochs, each one a tiny style change on the app's root view (`relayoutStyle`),
 * which lays the whole tree out again — Fabric then re-measures every text with the new size. Nothing is remounted: no
 * draft or navigation state is lost. Several epochs because the JS event and the native root's new size come in either
 * order (resume vs configuration change). A virtualised list that positions its rows itself (FlashList) keys on the
 * epoch so it measures again (`useRelayoutEpoch`).
 */
export const RELAYOUT_DELAYS_MS = [0, 250, 1000] as const;

let epoch = 0;
const listeners = new Set<() => void>();
const bump = () => {
  epoch += 1;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const read = () => epoch;

/** Counts the relayouts after text-size changes (0 until the first one). */
export function useRelayoutEpoch(): number {
  return useSyncExternalStore(subscribe, read, read);
}

/** Lays the open screens out again, now and twice more (RELAYOUT_DELAYS_MS). Returns the cancel. */
export function requestRelayout(): () => void {
  const ids = RELAYOUT_DELAYS_MS.map((ms) => setTimeout(bump, ms));
  return () => ids.forEach(clearTimeout);
}

/** Once, at the app root: relayouts when the text size changes (not on the first render). */
export function useFontScaleRelayout(): void {
  const { fontScale } = useWindowDimensions();
  const last = useRef(fontScale);
  useEffect(() => {
    if (last.current === fontScale) return;
    last.current = fontScale;
    return requestRelayout();
  }, [fontScale]);
}

const NUDGE: ViewStyle = { minWidth: 0 };

/** The root view's extra style: changes on every epoch (no visible effect on a flex: 1 view) so the tree is laid out. */
export function relayoutStyle(n: number): ViewStyle | undefined {
  return n % 2 === 1 ? NUDGE : undefined;
}
