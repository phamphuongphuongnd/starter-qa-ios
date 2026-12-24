/**
 * Local notifications (the notifications block): local only — no push token, no server, no network. The phone's side is
 * ./native.ts (expo-notifications); Jest swaps the module for ./testing/fakeExpo.ts.
 *
 * - granted: notifications show.
 * - undetermined: the app may still show the system prompt (never asked; on Android 13+ also refused once — the prompt comes
 *   back one more time).
 * - denied: blocked — refused for good, or switched off for the app in the phone's Settings → only the phone's Settings can
 *   turn them on.
 */
export type PermissionState = 'granted' | 'undetermined' | 'denied';

export interface LocalNotification {
  /** Stable id (`notificationId()`): scheduling again with the same id replaces the old one. */
  id: string;
  title: string;
  body: string;
  /** When it shows (the phone's clock). */
  at: Date;
  /** In-app path opened on tap (a `routes.*` value). */
  url: string;
}

/** What the block needs from the phone (expo-notifications on the phone, a fake in Jest). */
export interface NotificationAdapter {
  permission(): Promise<PermissionState>;
  /** Shows the system prompt when it still can; returns the state after. */
  requestPermission(): Promise<PermissionState>;
  schedule(n: LocalNotification): Promise<void>;
  cancel(id: string): Promise<void>;
  /** Ids of everything still scheduled (the app's and any other). */
  scheduledIds(): Promise<string[]>;
  /** Android 12+: may alarms ring on the minute ("Alarms & reminders")? Always true elsewhere / below Android 12. */
  exactAllowed(): Promise<boolean>;
  /** Opens the system page for "Alarms & reminders"; resolves when the user is back, with the answer. Needs SCHEDULE_EXACT_ALARM. */
  requestExact(): Promise<boolean>;
}
