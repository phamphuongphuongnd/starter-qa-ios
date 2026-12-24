/**
 * Local notifications block (README.md here; switch: app.json plugin `./plugins/withNotifications`). The rest of the app uses
 * only this file:
 * - `<NotificationsRoot />` — once, in the root stack (src/navigation/RootStack.tsx);
 * - `notificationsEnabled()` — show reminder UI only when the block is on;
 * - `ensureNotificationPermission()` — when the user asks for a reminder (never at app start: iOS asks once, in context);
 * - `useOnTimePrompt()` — with the switch's `exactAlarms` only: "Get reminders on time?" before a reminder is saved;
 * - `<NotificationsSettings />` — Settings › Notifications (permission state, turn on / the phone's Settings; "on time" row);
 * - `refreshNotifications()` — re-plan now (the root already does it after data changes and on foreground).
 * What is reminded of: ./reminders.ts (STARTER demo: notes' "Remind me").
 */
import { router, type Href } from 'expo-router';
import { AppState, Linking } from 'react-native';

import type { AppDb } from '@/db/types';
import { useTablesVersion } from '@/db/useLive';
import { t } from '@/i18n';
import { openOutsideApp } from '@/lock/outside';

import { exactAlarmsEnabled, notificationsEnabled } from './enabled';
import { useExactAlarmPrompt } from './exact';
import { expoAdapter, listenForTaps, setupNative } from './native';
import { turnOn } from './permissions';
import { readReminderPlan, WATCHED_TABLES } from './reminders';
import { useNotificationsRoot, type RootDeps } from './root';
import { NotificationsSettingsView } from './SettingsRow';
import { makeNotificationSync, type NotificationSync } from './sync';
import type { PermissionState } from './types';
import { usePermissionState } from './usePermission';

export { exactAlarmsEnabled, notificationsEnabled } from './enabled';
export { MAX_SCHEDULED, notificationId } from './plan';
export type { LocalNotification, PermissionState } from './types';

const setup = () => setupNative(t('notifications:channel'));
// The database is read only when a sync runs: the root stack mounts the block, and its own tests open no database.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const database = (): AppDb => (require('@/db') as typeof import('@/db')).db;
let engine: NotificationSync | null = null;
/** 'exact' once "Alarms & reminders" is allowed (switch's exactAlarms): the sync arms everything again when it changes. */
const mode = async () => (exactAlarmsEnabled() && (await expoAdapter.exactAllowed().catch(() => false)) ? 'exact' : 'inexact');
const sync = () => (engine ??= makeNotificationSync(expoAdapter, () => readReminderPlan(database(), new Date()), { setup, mode }));

/** Re-plan now. Never throws; a no-op when the block is off. */
export function refreshNotifications(): Promise<void> {
  if (!notificationsEnabled()) return Promise.resolve();
  return sync()
    .sync()
    .then(() => undefined);
}

export function notificationPermission(): Promise<PermissionState> {
  return expoAdapter.permission().catch(() => 'undetermined' as const);
}

/** The app's page in the phone's Settings (turn notifications on after "Don't allow"). */
export function openNotificationSettings(): void {
  // App lock: leaving on purpose — coming back from the phone's Settings must not ask to unlock.
  openOutsideApp(() => Linking.openSettings()).catch(() => {});
}

/**
 * Before a reminder is saved: the system prompt if it can still show (channel first — Android wants it before the prompt),
 * then a sync. Returns the state after; never throws.
 */
export async function ensureNotificationPermission(): Promise<PermissionState> {
  try {
    await setup();
    const after = await expoAdapter.requestPermission();
    void refreshNotifications();
    return after;
  } catch {
    return 'undetermined';
  }
}

/** Settings row "Notifications": blocked → the phone's Settings; else the prompt (Settings when no prompt shows). */
export async function turnOnNotifications(current: PermissionState): Promise<PermissionState> {
  try {
    if (current !== 'denied') await setup();
    const after = await turnOn(expoAdapter, current, openNotificationSettings);
    void refreshNotifications();
    return after;
  } catch {
    return current;
  }
}

export function useNotificationPermission() {
  return usePermissionState(notificationPermission);
}

const rootDeps: RootDeps = {
  sync: () => sync().sync(),
  watchForeground: (onActive) => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && onActive());
    return () => sub.remove();
  },
  listenForTaps: (open) => listenForTaps(open),
  open: (url) => router.push(url as Href),
};

/** Mount once inside the root stack. Renders nothing. */
export function NotificationsRoot(): null {
  'use no memo';
  const version = useTablesVersion(WATCHED_TABLES);
  useNotificationsRoot(rootDeps, notificationsEnabled(), version);
  return null;
}

const exactDeps = {
  allowed: () => expoAdapter.exactAllowed(),
  request: () => expoAdapter.requestExact(),
  refresh: refreshNotifications,
};

/** "Get reminders on time?" (switch's exactAlarms only): `await ask()` before saving a reminder, render `dialog`. */
export function useOnTimePrompt() {
  return useExactAlarmPrompt(exactDeps);
}

const exactState = (): Promise<PermissionState> => expoAdapter.exactAllowed().then((ok) => (ok ? 'granted' : 'denied'), () => 'denied' as const);

/** Opens "Alarms & reminders"; re-plans when the user is back. Never throws. */
export async function allowExactAlarms(): Promise<void> {
  await expoAdapter.requestExact().catch(() => false);
  await refreshNotifications();
}

/** Settings › Notifications group. Renders nothing when the block is off. */
export function NotificationsSettings() {
  'use no memo';
  const { permission, refresh } = useNotificationPermission();
  const exact = usePermissionState(exactState);
  if (!notificationsEnabled()) return null;
  const showExact = exactAlarmsEnabled() && permission === 'granted';
  return (
    <NotificationsSettingsView
      permission={permission}
      onTurnOn={() => void turnOnNotifications('undetermined').then(refresh)}
      onOpenSettings={openNotificationSettings}
      onTime={showExact ? { allowed: exact.permission === null ? null : exact.permission === 'granted', onPress: () => void allowExactAlarms().then(exact.refresh) } : undefined}
    />
  );
}
