import Constants from 'expo-constants';

/**
 * The block's ONE switch: app.json → plugins → ["./plugins/withNotifications", { "enabled": true | false }]. The plugin
 * writes `extra.notifications`; off → no POST_NOTIFICATIONS in the APK, no reminder field, no Settings row, nothing scheduled.
 * Missing (an app.json without the plugin) counts as on — the plugin line is what turns it off.
 */
export function notificationsEnabled(): boolean {
  return (Constants.expoConfig?.extra as { notifications?: unknown } | undefined)?.notifications !== false;
}

/**
 * The switch's `exactAlarms: true` (off by default): SCHEDULE_EXACT_ALARM is declared, the app may ask for "Alarms & reminders"
 * so reminders ring on the minute (STARTER BUGS B-N1). Only with the block on.
 */
export function exactAlarmsEnabled(): boolean {
  return notificationsEnabled() && (Constants.expoConfig?.extra as { notificationsExact?: unknown } | undefined)?.notificationsExact === true;
}
