/**
 * The notifications block's ONE switch (src/notifications, README "Thông báo"):
 *
 *   ["./plugins/withNotifications", { "enabled": true, "icon": "./assets/images/…png", "color": "#RRGGBB" }]
 *
 * enabled (default true):
 * - Android: POST_NOTIFICATIONS declared (Android 13+ asks for it); SCHEDULE_EXACT_ALARM only with `exactAlarms` (below),
 *   USE_EXACT_ALARM never (both blocked otherwise). RECEIVE_BOOT_COMPLETED (expo-notifications re-arms reminders after a reboot), WAKE_LOCK and VIBRATE are kept anyway
 *   (scripts/check-release-permissions.mjs KEPT). Small icon (`icon`: white-on-transparent, only its shape is used) + tint.
 * - JS: `extra.notifications` true → src/notifications/enabled.ts shows the reminder field and the Settings row.
 * exactAlarms (default false; only with enabled): SCHEDULE_EXACT_ALARM declared (never USE_EXACT_ALARM — Play keeps it for
 *   alarm-clock / calendar apps). Turn it on for an app whose reminders must ring ON the minute (medicine, a timer, an
 *   appointment): without it Android may deliver a reminder up to ~75 % of the lead time late (STARTER BUGS B-N1). The app then
 *   asks with its own dialog and opens Settings › "Alarms & reminders" (Android 14+ never grants it by default); `extra.notificationsExact`.
 * enabled false: POST_NOTIFICATIONS blocked, `extra.notifications` false: no prompt, no reminder UI, nothing scheduled. The
 * library stays in the build — to take it out as well, README "Thông báo" › "Bỏ hẳn".
 *
 * Both: expo-notifications' own plugin with `enableRemoteNotifications: false`. Left alone, prebuild applies it with push ON
 * (it is an auto plugin), which writes the iOS `aps-environment` entitlement — local notifications need no push, and a
 * provisioning profile without Push would fail signing. Claiming it here (it runs once per prebuild) keeps that off.
 */
const pluginModule = require('expo-notifications/app.plugin');
const withExpoNotifications = pluginModule.default ?? pluginModule;

const POST_NOTIFICATIONS = 'android.permission.POST_NOTIFICATIONS';
const SCHEDULE_EXACT_ALARM = 'android.permission.SCHEDULE_EXACT_ALARM';
const USE_EXACT_ALARM = 'android.permission.USE_EXACT_ALARM';

/** The switch's props from raw app.json (or a plugin call): enabled defaults to true, exactAlarms to false. */
function switchProps(expo) {
  const entry = (expo.plugins ?? []).find((p) => (Array.isArray(p) ? p[0] : p) === './plugins/withNotifications');
  const props = Array.isArray(entry) ? (entry[1] ?? {}) : {};
  const enabled = props.enabled !== false;
  return { enabled, exactAlarms: enabled && props.exactAlarms === true };
}

/** The permission lists as prebuild will see them (also used by scripts/check-release-permissions.mjs on raw app.json). */
function effectivePermissions(expo) {
  const { enabled, exactAlarms } = switchProps(expo);
  const android = expo.android ?? {};
  const mine = [POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM];
  const without = (list) => (list ?? []).filter((p) => !mine.includes(p));
  // USE_EXACT_ALARM is never declared: Play allows it to alarm-clock / calendar apps only.
  const declared = [...(enabled ? [POST_NOTIFICATIONS] : []), ...(exactAlarms ? [SCHEDULE_EXACT_ALARM] : [])];
  const blocked = [...(enabled ? [] : [POST_NOTIFICATIONS]), ...(exactAlarms ? [] : [SCHEDULE_EXACT_ALARM]), USE_EXACT_ALARM];
  return { enabled, exactAlarms, permissions: [...without(android.permissions), ...declared], blockedPermissions: [...without(android.blockedPermissions), ...blocked] };
}

function withNotifications(config, props = {}) {
  const lists = effectivePermissions({ plugins: [['./plugins/withNotifications', props]], android: config.android });
  config.android = { ...config.android, permissions: lists.permissions, blockedPermissions: lists.blockedPermissions };
  config.extra = { ...config.extra, notifications: lists.enabled, notificationsExact: lists.exactAlarms };
  return withExpoNotifications(config, {
    enableRemoteNotifications: false,
    ...(lists.enabled && props.icon ? { icon: props.icon } : null),
    ...(lists.enabled && props.color ? { color: props.color } : null),
  });
}

module.exports = withNotifications;
module.exports.effectivePermissions = effectivePermissions;
module.exports.POST_NOTIFICATIONS = POST_NOTIFICATIONS;
module.exports.SCHEDULE_EXACT_ALARM = SCHEDULE_EXACT_ALARM;
