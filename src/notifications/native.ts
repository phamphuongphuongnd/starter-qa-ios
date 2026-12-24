/**
 * expo-notifications on the phone (Jest: ./testing/fakeExpo.ts). Local only: no push registration, no token.
 *
 * Android facts (expo-notifications 58, read from its source):
 * - a DATE trigger is an AlarmManager alarm; without SCHEDULE_EXACT_ALARM (the block never asks: Play restricts it to alarm /
 *   calendar apps) it is `setAndAllowWhileIdle` — inexact: Android may deliver it up to ~75 % of the lead time late (window +34…41 min seen for a
 *   45–60 min reminder; 3–4 min late measured on the emulator — STARTER BUGS B-N1);
 * - the library keeps every request in its own store and re-arms them on BOOT_COMPLETED / MY_PACKAGE_REPLACED (its receiver),
 *   so reminders survive a reboot and an update without the app opening (Samsung sends BOOT_COMPLETED ~2 min after boot —
 *   A007 B-148). The root's sync on start covers anything else.
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { withLockSuspended } from '@/lock/outside';

import { toPermission } from './permissions';
import { notificationTarget } from './target';
import type { NotificationAdapter } from './types';

/** Android channel of every reminder (Settings › Notifications on the phone shows its translated name). */
export const CHANNEL_ID = 'reminders';

/**
 * A010 B-14: one explicit group (Android group, iOS thread). Without it Android bundled 4+ reminders into its own group, where
 * a tap on one line opened the app's first screen and cleared the whole bundle; with it each keeps its own tap target.
 */
export const GROUP = 'app-reminders';

export const expoAdapter: NotificationAdapter = {
  async permission() {
    return toPermission(await Notifications.getPermissionsAsync());
  },
  async requestPermission() {
    const now = toPermission(await Notifications.getPermissionsAsync());
    if (now !== 'undetermined') return now;
    // The system prompt is another app's screen: App lock must not count it as leaving (B-LK-02 — "Lock after: Immediately"
    // locked the app as soon as the prompt closed). The promise settles when the prompt closes → withLockSuspended.
    return toPermission(await withLockSuspended(() => Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } })));
  },
  async schedule(n) {
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: { title: n.title, body: n.body, data: { url: n.url }, threadIdentifier: GROUP, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: CHANNEL_ID },
    });
  },
  async cancel(id) {
    await Notifications.cancelScheduledNotificationAsync(id);
  },
  async scheduledIds() {
    return (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier);
  },
  async exactAllowed() {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  },
  async requestExact() {
    // Another app's screen (Settings › Alarms & reminders) that resolves when the user is back: App lock must not count it.
    return (await withLockSuspended(() => Notifications.requestExactAlarmPermissionsAsync())).granted;
  },
};

/** A reminder that rings while the app is open still shows; the Android channel (before any prompt or schedule). */
export async function setupNative(channelName: string): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: channelName, importance: AndroidImportance.HIGH });
}

/** Taps already handled (`identifier@date`): the cold-start tap is also delivered to the listener on some phones. */
const handled = new Set<string>();

/**
 * Tap on a notification → `open(path)`; also the tap that cold-started the app, after `coldDelayMs` (A007: the first screen
 * must settle before a push). Only the default action (not a dismiss) and only the app's own paths (target.ts).
 */
export function listenForTaps(open: (url: string) => void, coldDelayMs = 400): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const handle = (r: Notifications.NotificationResponse | null, delay: number) => {
    if (!r || r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const key = `${r.notification.request.identifier}@${r.notification.date}`;
    if (handled.has(key)) return;
    handled.add(key);
    const url = notificationTarget(r.notification.request.content.data);
    if (url) timers.push(setTimeout(() => open(url), delay));
  };
  handle(Notifications.getLastNotificationResponse(), coldDelayMs);
  Notifications.clearLastNotificationResponse();
  const sub = Notifications.addNotificationResponseReceivedListener((r) => handle(r, 0));
  return () => {
    sub.remove();
    timers.forEach(clearTimeout);
  };
}

/** Tests only. */
export function resetHandledTaps(): void {
  handled.clear();
}
