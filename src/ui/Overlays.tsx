import { router, useIsFocused, usePreventRemove } from 'expo-router';
import { useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Animated, Keyboard, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { atLeastScale, useTheme } from '@/theme';

import { useBackStep } from './backHandler';
import { Button } from './Button';
import { sheetRoom, useKeyboardOverlap } from './keyboard';
import { overlayShown } from './overlayEvents';
import { OverlayTop } from './overlayTop';
import { KeyboardAvoid, KeyboardScrollView } from './keyboardAvoid';
import { IS_IOS } from './platform';
import { useSheetGate, type SheetGate, type SheetHandle } from './sheetGate';
import { ToastHost } from './Toast';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';

// ---------------------------------------------------------------- Dialog

/** Dialog buttons go one per row when the text is large or the card narrow. Pure, tested. */
export function dialogStacked(fontScale: number, windowWidth: number): boolean {
  return atLeastScale(fontScale, 1.3) || windowWidth < 300;
}

export interface DialogProps {
  title: string;
  body?: string;
  /** Second line that must not be missed ("This backup has no videos…"): red text under the body. */
  warning?: string;
  /** Safe action, LEFT. Default "Cancel". */
  cancelLabel?: string;
  /** Action, RIGHT: red when `destructive`. */
  confirmLabel: string;
  destructive?: boolean;
  /** One button only ("OK"). */
  single?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** Extra content between the text and the buttons. */
  children?: ReactNode;
}

/** The dialog card, also drawn inside an open sheet. Title and text scroll when they are taller than the screen; the buttons stay. */
export function DialogCard({ title, body, warning, cancelLabel, confirmLabel, destructive, single, busy, onCancel, onConfirm, children }: DialogProps) {
  const { colors, radius, shadows } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const stacked = dialogStacked(fontScale, width);
  return (
    <View accessibilityViewIsModal style={[styles.dialog, { maxHeight: height - insets.top - insets.bottom - 32, backgroundColor: colors.surface, borderRadius: radius.lg, boxShadow: shadows.sheet }]}>
      <ScrollView style={styles.shrink} contentContainerStyle={styles.dialogText} bounces={false}>
        <Txt accessibilityRole="header" variant="title">
          {title}
        </Txt>
        {body ? <Txt color="inkMuted">{body}</Txt> : null}
        {warning ? (
          <Txt variant="bodyStrong" color="dangerInk">
            {warning}
          </Txt>
        ) : null}
        {children}
      </ScrollView>
      <View style={[styles.acts, stacked && styles.actsStacked]}>
        {single ? null : <Button variant="text" label={cancelLabel ?? t('common:actions.cancel')} onPress={onCancel} disabled={busy} block={stacked} />}
        <Button variant={destructive ? 'danger' : 'primary'} label={confirmLabel} onPress={onConfirm} loading={busy} block={stacked} />
      </View>
    </View>
  );
}

/** Centres its child on the scrim and keeps it above the keyboard. Tap outside = `onCancel`. */
export function DialogLayer({ onCancel, clear, children }: { onCancel?: () => void; clear?: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <KeyboardAvoid style={styles.center}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: clear ? 'transparent' : colors.scrim }]} onPress={onCancel} accessible={false} importantForAccessibility="no" />
      {children}
    </KeyboardAvoid>
  );
}

/**
 * Confirm dialog. Tap outside / Back = cancel, or `onDismiss` when both buttons do something that must be meant. `single`
 * for the error dialogs of S-20 ("OK").
 */
export function ConfirmDialog({ visible, onDismiss, ...card }: DialogProps & { visible: boolean; onDismiss?: () => void }) {
  const cancel = card.busy ? undefined : (onDismiss ?? (card.single ? card.onConfirm : card.onCancel));
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={cancel} onShow={overlayShown}>
      <OverlayTop />
      <DialogLayer onCancel={cancel}>
        <DialogCard {...card} />
      </DialogLayer>
    </Modal>
  );
}

export interface DiscardWording {
  title?: string;
  body?: string;
  keep?: string;
  discard?: string;
}
const discardCard = (w: DiscardWording | undefined, onKeep: () => void, onDiscard: () => void): DialogProps => ({
  title: w?.title ?? t('common:discard.title'),
  body: w?.body,
  cancelLabel: w?.keep ?? t('common:discard.keep'),
  confirmLabel: w?.discard ?? t('common:discard.confirm'),
  destructive: true,
  onCancel: onKeep,
  onConfirm: onDiscard,
});

/**
 * Leaving a screen with unsaved changes (back arrow, system Back, swipe) asks first. Render the returned element.
 * "Discard" turns the guard off before the blocked action runs again (A008 B-47).
 */
export function useDiscardGuard(dirty: boolean, wording?: DiscardWording): ReactNode {
  const [pending, setPending] = useState<null | (() => void)>(null);
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(dirty && !leaving, ({ repeat }) => setPending(() => repeat));
  return (
    <ConfirmDialog
      visible={!!pending}
      {...discardCard(
        wording,
        () => setPending(null),
        () => {
          const repeat = pending;
          setPending(null);
          setLeaving(true);
          repeat?.();
        },
      )}
    />
  );
}

// ---------------------------------------------------------------- Sheet

/**
 * From this text size on a sheet's footer scrolls with its content: buttons one under the other at 200 % took so much of a
 * 320 dp phone that the choices above them could not be reached (B-02). Where everything fits it looks the same.
 */
const FOOT_SCROLLS_SCALE = 1.4;

export interface SheetContent {
  title?: string;
  /** Scrolls when the sheet is taller than the screen. */
  children: ReactNode;
  /** Stays under the scrolling part (Save, "Show 12 designs"); joins it when the room is short (keyboard) or the text large. */
  footer?: ReactNode;
  /** `close()` (asks when dirty) and `leave()` (after Save) for the sheet's own buttons. */
  ref?: Ref<SheetHandle>;
  testID?: string;
}

/**
 * The sheet itself: scrim, rounded surface anchored to the bottom (max 600 wide on tablets), handle, title, scrolling
 * body, footer. It is drawn by the app on both platforms — a native form sheet on Android cannot be stopped when it is
 * swiped away with unsaved text (A009 B-45) and sticks to the top edge when it has fields (A009 B-51). Only the handle
 * and title drag the sheet; a swipe on the body scrolls it and never closes.
 */
function SheetFrame({ title, children, footer, testID, gate, onClosed }: Omit<SheetContent, 'ref'> & { gate: SheetGate; onClosed: () => void }) {
  const { colors, radius, shadows } = useTheme();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [drag] = useState(() => new Animated.Value(height));
  const root = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardOverlap(root);
  const room = sheetRoom(height, keyboard.overlap, insets);
  const compact = room.compact || atLeastScale(fontScale, FOOT_SCROLLS_SCALE);
  const { phase, request } = gate;
  const leaving = phase === 'leaving';

  const closed = useRef(onClosed);
  const away = useRef(height);
  useEffect(() => {
    closed.current = onClosed;
    away.current = height;
  });

  useEffect(() => {
    if (!leaving) {
      // Slides in, and back up after a swipe that only asked.
      Animated.timing(drag, { toValue: 0, duration: 220, useNativeDriver: true }).start();
      return;
    }
    Keyboard.dismiss();
    let gone = false;
    Animated.timing(drag, { toValue: away.current, duration: 180, useNativeDriver: true }).start(() => {
      if (!gone) closed.current();
    });
    return () => {
      gone = true;
    };
  }, [leaving, drag]);

  const pan = usePanGesture({
    enabled: phase === 'open',
    runOnJS: true,
    onUpdate: (e) => drag.setValue(Math.max(0, e.translationY)),
    onDeactivate: (e) => {
      const out = e.translationY > 120 || e.velocityY > 900;
      if (out) request();
      // Not far enough, or it has to ask first: back in place.
      if (!out || gate.asks) Animated.timing(drag, { toValue: 0, duration: 150, useNativeDriver: true }).start();
    },
  });

  // In the scrolling part, which has its own 12 at the end: still clear of the navigation bar.
  const footEnd = compact ? { paddingBottom: Math.max(8, room.paddingBottom - 12), paddingHorizontal: 0 } : { paddingBottom: room.paddingBottom };
  const foot = footer ? <View testID="sheet-foot" style={[styles.foot, footEnd]}>{footer}</View> : null;
  return (
    <View ref={root} onLayout={keyboard.onLayout} accessibilityViewIsModal style={[styles.bottom, { paddingBottom: room.keyboardSpace }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim, opacity: drag.interpolate({ inputRange: [0, height], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
        <Pressable testID="sheet-scrim" style={StyleSheet.absoluteFill} onPress={request} accessible={false} importantForAccessibility="no" />
      </Animated.View>
      <Animated.View
        testID={testID ?? 'sheet'}
        onAccessibilityEscape={request}
        style={[
          styles.sheet,
          { maxHeight: room.maxHeight, transform: [{ translateY: drag }], backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, boxShadow: shadows.sheet },
          footer ? null : { paddingBottom: room.paddingBottom },
        ]}
      >
        <GestureDetector gesture={pan}>
          <View collapsable={false}>
            {/* For screen readers a Close button, 48 dp; a finger drags it (a tap on it does nothing). */}
            <View
              testID="sheet-close"
              accessible
              accessibilityRole="button"
              accessibilityLabel={t('common:actions.close')}
              accessibilityActions={[{ name: 'activate' }]}
              onAccessibilityAction={request}
              onAccessibilityTap={request}
              style={[styles.grabArea, title ? styles.grabOverTitle : null]}
            >
              <View style={[styles.grab, { backgroundColor: colors.lineStrong }]} />
            </View>
            {title ? (
              <Txt accessibilityRole="header" variant="title" maxFontSizeMultiplier={1.6} style={styles.sheetTitle}>
                {title}
              </Txt>
            ) : null}
          </View>
        </GestureDetector>
        <KeyboardScrollView bounces={false} revealToEnd={compact} keyboardShouldPersistTaps="handled" keyboardDismissMode={IS_IOS ? 'interactive' : 'on-drag'} style={styles.shrink} contentContainerStyle={styles.sheetBody}>
          {children}
          {compact ? foot : null}
        </KeyboardScrollView>
        {compact ? null : foot}
      </Animated.View>
    </View>
  );
}

const useHandle = (ref: Ref<SheetHandle> | undefined, { request, leave }: SheetGate) => useImperativeHandle(ref, () => ({ close: request, leave }), [request, leave]);

/**
 * Bottom sheet over the current screen, kept open by the screen's own state (pickers, Trace step list). `onClose` runs
 * once, after the sheet slid away. `dirty` → "Discard changes?" first (`discard` = own wording).
 */
export function Sheet({ visible, ...props }: SheetContent & { visible: boolean; onClose: () => void; dirty?: boolean; discard?: DiscardWording }) {
  // Mounted per opening, so each one starts fresh.
  return visible ? <OpenSheet {...props} /> : null;
}

function OpenSheet({ onClose, dirty = false, discard, ref, ...content }: SheetContent & { onClose: () => void; dirty?: boolean; discard?: DiscardWording }) {
  const gate = useSheetGate(dirty);
  useHandle(ref, gate);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={gate.request} onShow={overlayShown}>
      <GestureHandlerRootView style={styles.flex}>
        <OverlayTop />
        <SheetFrame {...content} gate={gate} onClosed={onClose} />
        <ConfirmDialog visible={gate.phase === 'asking'} {...discardCard(discard, gate.keep, gate.leave)} />
        <ToastHost inModal />
      </GestureHandlerRootView>
    </Modal>
  );
}

/** RootStack options of a route whose screen is a `<SheetScreen>`: see-through, so the screen below stays in view. */
export const sheetRouteOptions = { headerShown: false, presentation: 'transparentModal', animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: 'transparent' } } as const;

/**
 * A whole route drawn as a bottom sheet (S-04a Filters, S-06a Paper & sheets, S-10 Save result), with
 * `sheetRouteOptions` in the root stack.
 * - `onClose` is the only exit and runs once (default router.back()). S-04a "close = apply": apply there, then go back.
 * - `dirty`: swipe, tap outside, Back, Close and any router call from elsewhere ask first (`discard` = wording).
 * - After Save: `ref.current?.leave()`. A "Cancel" / "Done" inside the sheet: `ref.current?.close()`.
 */
export function SheetScreen({ onClose, dirty = false, discard, ref, ...content }: SheetContent & { onClose?: () => void; dirty?: boolean; discard?: DiscardWording }) {
  const gate = useSheetGate(dirty);
  const focused = useIsFocused();
  useHandle(ref, gate);
  const { phase, request } = gate;
  // Android Back: the same gate. Not while another screen is on top; the question's own window answers Back itself.
  useBackStep(focused && phase !== 'asking', () => {
    request();
    return true;
  });
  // A navigation from somewhere else (deep link, router.back in a child) with unsaved changes: asked too.
  usePreventRemove(dirty && phase !== 'leaving', request);
  // iOS presents this route modally: App lock draws its lock screen in here when the route is on top (./overlayTop.tsx).
  return (
    <>
      <OverlayTop />
      <SheetFrame {...content} gate={gate} onClosed={onClose ?? (() => router.back())} />
      <ConfirmDialog visible={phase === 'asking'} {...discardCard(discard, gate.keep, gate.leave)} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexGrow: 0, flexShrink: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  dialog: { width: '100%', maxWidth: 420, paddingTop: 24, paddingBottom: 14 },
  dialogText: { gap: 8, paddingHorizontal: 22 },
  acts: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 18, paddingHorizontal: 22 },
  // Large text: one per row, the action last (under "Cancel"), both full width.
  actsStacked: { flexDirection: 'column' },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 600, alignSelf: 'center', overflow: 'hidden' },
  grabArea: { height: TOUCH_MIN, paddingTop: 10 },
  // The title moves up beside the 48 dp handle area: the gap looks like the mockup's 14 dp.
  grabOverTitle: { marginBottom: -(TOUCH_MIN - 28) },
  grab: { width: 40, height: 4, borderRadius: 2, opacity: 0.6, alignSelf: 'center' },
  sheetTitle: { paddingHorizontal: 20, paddingBottom: 4 },
  sheetBody: { paddingTop: 8, paddingHorizontal: 20, paddingBottom: 12, gap: 16 },
  foot: { paddingTop: 8, paddingHorizontal: 20, gap: 8 },
});
