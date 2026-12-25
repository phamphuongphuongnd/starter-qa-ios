/**
 * The top of the open kit overlays (STARTER B-LK-03, A006 B-188).
 * iOS presents a Modal from the view controller it sits in, one at a time: while a Sheet / ConfirmDialog / Menu (a Modal
 * presented from the root) is up, a second Modal at the root is refused ("already presenting") and never shows. App lock
 * therefore draws its lock screen and its cover INSIDE the overlay on top (`<OnTop>`): a Modal there is presented from that
 * overlay, over it.
 * - Every kit overlay renders `<OverlayTop />` as the FIRST child of its Modal (first: a dialog inside a sheet that shows in
 *   the same commit then registers after its sheet). A hand-written Modal or a native modal route outside the kit does the same.
 * - Android stacks windows by itself (and re-creates them on return: ./overlayEvents.ts) — App lock hosts nothing there.
 */
import { Fragment, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

type Hosted = { readonly target: number; readonly node: ReactNode };

/** Open overlays, oldest first. */
let open: readonly number[] = [];
/** What `<OnTop>` asked to draw, by its key. */
let hosted: ReadonlyMap<number, Hosted> = new Map();
let lastId = 0;
const subs = new Set<() => void>();
const changed = () => subs.forEach((s) => s());
function subscribe(s: () => void): () => void {
  subs.add(s);
  return () => {
    subs.delete(s);
  };
}
const host = (key: number, entry: Hosted | null) => {
  const next = new Map(hosted);
  if (entry) next.set(key, entry);
  else next.delete(key);
  hosted = next;
  changed();
};

/** The newest open overlay, or null. */
export const topOverlay = (): number | null => open.at(-1) ?? null;

/** The slot of one overlay: registers it while mounted (= while its Modal is visible) and draws what is hosted on it. */
export function OverlayTop() {
  const [id] = useState(() => ++lastId);
  useLayoutEffect(() => {
    open = [...open, id];
    changed();
    return () => {
      open = open.filter((x) => x !== id);
      changed();
    };
  }, [id]);
  const all = useSyncExternalStore(subscribe, () => hosted);
  const mine = [...all].filter(([, h]) => h.target === id);
  if (mine.length === 0) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.top]} pointerEvents="box-none">
      {mine.map(([key, h]) => (
        <Fragment key={key}>{h.node}</Fragment>
      ))}
    </View>
  );
}

/**
 * Draws `children` over everything: inside the overlay that was on top when this mounted, while that overlay stays open;
 * here when none was open or it closed. Pinned on purpose — on iOS an overlay that opens later cannot be presented while
 * this is up anyway (its presenter is already presenting), so moving there would hide `children`.
 */
export function OnTop({ children }: { children: ReactNode }) {
  const [target] = useState(topOverlay);
  const [key] = useState(() => ++lastId);
  const alive = useSyncExternalStore(subscribe, () => target !== null && open.includes(target));
  useLayoutEffect(() => {
    if (!alive || target === null) return;
    host(key, { target, node: children });
    return () => host(key, null);
  }, [alive, target, key, children]);
  return alive ? null : <>{children}</>;
}

const styles = StyleSheet.create({
  // Over the overlay's own content (the slot is its first child): a plain cover must hide the sheet, not lie under it.
  top: { zIndex: 1000 },
});
