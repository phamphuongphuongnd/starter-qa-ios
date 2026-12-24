import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { db } from '@/db';
import { t } from '@/i18n';
import { GroupLabel, ListGroup, ListRow, RadioRow, Sheet, showToast } from '@/ui';

import { appLockConfig } from './config';
import { confirmOwner, type AuthAdapter } from './controller';
import { useAuthCapability, useLockSettings } from './hooks';
import { LOCK_AFTER, type LockAfter } from './lock';
import { expoAuthAdapter } from './native';
import { writeLockSettings } from './store';
import { lockAfterLabel, lockRowHint } from './text';

/**
 * Settings group "Security": the App lock switch (the owner confirms with the system prompt before it goes on or off) and
 * "Lock after" (Immediately / 1 / 5 minutes) while it is on. Nothing when the block is switched off (./config.ts).
 */
export function AppLockSettings({ adapter = expoAuthAdapter }: { adapter?: AuthAdapter }) {
  if (!appLockConfig().enabled) return null;
  return <Rows adapter={adapter} />;
}

function Rows({ adapter }: { adapter: AuthAdapter }) {
  const s = useLockSettings();
  const cap = useAuthCapability(adapter);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const noScreenLock = cap != null && !cap.deviceSecure;

  const save = (patch: { appLock?: boolean; lockAfter?: LockAfter }) => {
    try {
      writeLockSettings(db, patch);
      return true;
    } catch {
      showToast({ message: t('settings:s19.failed'), tone: 'error' });
      return false;
    }
  };

  const toggle = async (on: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await confirmOwner(adapter, { prompt: on ? t('settings:lock.promptOn') : t('settings:lock.promptOff'), cancel: t('common:actions.cancel') });
      // Off on a phone whose screen lock is gone: nothing could be asked, and nothing is protected any more.
      if (r === 'ok' || (r === 'no_screen_lock' && !on)) {
        if (save({ appLock: on }) && on) showToast({ message: t('settings:lock.turnedOn') });
      } else if (r === 'no_screen_lock') showToast({ message: t('settings:lock.noScreenLock'), tone: 'info' });
      else if (r === 'lockout') showToast({ message: t('settings:lock.lockout'), tone: 'error' });
      else if (r !== 'cancel') showToast({ message: t('settings:lock.failed'), tone: 'error' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const pick = (v: LockAfter) => {
    setOpen(false);
    save({ lockAfter: v });
  };

  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  return (
    <>
      <GroupLabel>{t('settings:lock.group')}</GroupLabel>
      <ListGroup>
        <ListRow
          title={t('settings:lock.row')}
          subtitle={noScreenLock && !s.appLock ? t('settings:lock.noScreenLock') : lockRowHint(platform)}
          switchValue={s.appLock}
          onSwitch={(v) => void toggle(v)}
          disabled={busy}
          testID="row-app-lock"
        />
        {s.appLock ? <ListRow title={t('settings:lock.afterTitle')} value={lockAfterLabel(s.lockAfter)} onPress={() => setOpen(true)} testID="row-lock-after" /> : null}
      </ListGroup>
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('settings:lock.afterTitle')}>
        <View>
          {LOCK_AFTER.map((v) => (
            <RadioRow key={v} label={lockAfterLabel(v)} selected={s.lockAfter === v} onPress={() => pick(v)} testID={`lock-after-${v}`} />
          ))}
        </View>
      </Sheet>
    </>
  );
}
