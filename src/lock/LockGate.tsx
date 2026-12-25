import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Modal, Platform, StyleSheet, View } from 'react-native';

import { t } from '@/i18n';
import { useOnboarded } from '@/navigation/useOnboarded';
import { haptics } from '@/ui';
import { onOverlayShown } from '@/ui/overlayEvents';
import { OnTop } from '@/ui/overlayTop';

import { appLockConfig } from './config';
import { unlockApp, type AuthAdapter } from './controller';
import { useAppLockGate, useAuthCapability, useLockSettings, usePrivacyCover } from './hooks';
import { AUTO_UNLOCK_DELAY_MS, isLockVisible, lockShieldA11y } from './lock';
import { LockScreen, PrivacyCover } from './LockScreen';
import { expoAuthAdapter, recentsPort } from './native';
import { unlockHint } from './text';
import { lockTrace } from './trace';

/**
 * Root plug-in (app/_layout.tsx, around the stack): the app's screens inside a shield, the lock screen over everything while
 * locked, and a plain cover while the app is not in front with App lock on. Block switched off (./config.ts) → the
 * children alone.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const config = appLockConfig();
  if (!config.enabled) return <>{children}</>;
  return <Gate secure={config.blockScreenshots}>{children}</Gate>;
}

function Gate({ secure, children }: { secure: boolean; children: ReactNode }) {
  const settings = useLockSettings();
  const onboarded = useOnboarded();
  const { locked, returns } = useAppLockGate(settings);
  const cover = usePrivacyCover(settings.appLock, recentsPort, secure) && onboarded;
  const showLock = isLockVisible(onboarded, locked);
  // A009 B-43: the screens are also made invisible and untouchable, not only covered by the Modal — a native sheet route
  // lives in the same window as the screens; and hidden from screen readers (no real data in the tree while locked).
  return (
    <>
      <View testID="lock-shield" style={[styles.flex, showLock && styles.hidden]} pointerEvents={showLock ? 'none' : 'auto'} {...lockShieldA11y(showLock || cover)}>
        {children}
      </View>
      {cover || showLock ? <AboveAll><PrivacyCover /></AboveAll> : null}
      {showLock ? <Locked adapter={expoAuthAdapter} returns={returns} /> : null}
    </>
  );
}

/**
 * The lock screen: a Modal, so it covers a Sheet / Dialog that was open (iOS: drawn inside it, `AboveAll`); BACK does nothing
 * (closing a sheet is never a way in).
 * Android: React Native re-creates a Modal's dialog when the app comes back, and the re-created window goes on top — a Sheet
 * left open was then drawn OVER the lock screen, readable and usable (STARTER B-LK-01). Every kit overlay reports its onShow
 * (src/ui/overlayEvents.ts); while locked the lock screen's own Modal is then made again (new key) so it is the top window.
 * The logic lives outside that Modal, so making it again does not start a second prompt.
 *
 * The lock screen's logic. The prompt opens by itself when the screen comes up and on each real return to the app while
 * still locked (A009 B-44) — not after a cancel (our own prompt / PIN screen never counts as a return, ./lock.ts `returns`);
 * Unlock is for trying again.
 */
export function Locked({ adapter, returns }: { adapter: AuthAdapter; returns: number }) {
  const cap = useAuthCapability(adapter);
  const [layer, setLayer] = useState(0);
  // Android only: iOS presents one modal at a time and never re-creates one on its own (A009 B-110).
  useEffect(() => (Platform.OS === 'android' ? onOverlayShown(() => setLayer((n) => n + 1)) : undefined), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const busyRef = useRef(false);

  const unlock = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const r = await unlockApp(adapter, { prompt: t('settings:lock.prompt'), cancel: t('common:actions.cancel') });
      lockTrace('unlock', { result: r });
      if (r === 'lockout') setMessage(t('settings:lock.lockout'));
      else if (r === 'failed' || r === 'unavailable') setMessage(t('settings:lock.failed'));
      if (r === 'lockout' || r === 'failed' || r === 'unavailable') haptics.error();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // A prompt the system dropped when the app left the front may never answer (A006 B-53): the next Unlock must not wait for
  // it — unlockApp closes it first (cancel), which also lets its hold on the lock go.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'background') return;
      busyRef.current = false;
      setBusy(false);
    });
    return () => sub.remove();
  }, []);

  const latest = useRef(unlock);
  useEffect(() => {
    latest.current = unlock;
  });
  useEffect(() => {
    const id = setTimeout(() => void latest.current(), AUTO_UNLOCK_DELAY_MS);
    return () => clearTimeout(id);
  }, [returns]);

  return (
    <AboveAll>
      <Modal key={layer} visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}} onShow={() => lockTrace('lock screen shown', { layer })}>
        <LockScreen hint={unlockHint(cap, Platform.OS === 'ios' ? 'ios' : 'android')} message={message} busy={busy} onUnlock={() => void unlock()} />
      </Modal>
    </AboveAll>
  );
}

/**
 * iOS (STARTER B-LK-03): a Modal is presented by the view controller it sits in, one at a time — a Sheet / Dialog that is
 * up when the lock comes back made the root's lock Modal fail ("already presenting", A006 B-188): the sheet stayed readable.
 * The lock screen and the cover are then drawn INSIDE the kit overlay on top (src/ui/overlayTop.tsx), over it; the logic
 * stays here, so moving them starts no second prompt. Android: here, at the root (B-LK-01 above).
 */
function AboveAll({ children }: { children: ReactNode }) {
  return Platform.OS === 'ios' ? <OnTop>{children}</OnTop> : <>{children}</>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hidden: { opacity: 0 },
});
