/**
 * Release-only manifest overrides (android/app/src/release/AndroidManifest.xml has the highest merge priority).
 * STARTER: merged from A003 (A009 / A008 B-104) and A010 (weekly backup). Rewrite the "app is offline" lines for the app.
 *
 * The app is offline: no server, no account, no ads, no analytics, no crash reporting. Data never leaves the phone
 * except through the system share sheet and the backup file the user writes to a folder they picked (Android SAF → the
 * Drive app's provider uploads it; the app itself needs no INTERNET).
 *
 * Debug / dev-client builds keep INTERNET (Metro) and SYSTEM_ALERT_WINDOW (dev menu), so the removals below happen in
 * the release manifest only. Permissions no build ever needs (camera, microphone, storage, location…) are in app.json
 * `android.blockedPermissions` — an app that needs one takes it out of that list and adds it to `android.permissions`.
 *
 * Kept on purpose (scripts/check-release-permissions.mjs KEPT):
 * - ACCESS_NETWORK_STATE — expo-background-task schedules WorkManager with NetworkType.CONNECTED and JobScheduler
 *   throws SecurityException without it (Android 9+) → the weekly backup would crash (A010, fact expo-native-v2-gotchas).
 * - RECEIVE_BOOT_COMPLETED, WAKE_LOCK — WorkManager keeps the weekly job after a reboot.
 * - VIBRATE — haptics.
 * All are normal permissions: no Data safety / permission declaration. Re-run `aapt2 dump permissions` on the store build.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const REMOVE = [
  // Network: the app never goes online. Dev builds need it for Metro.
  'android.permission.INTERNET',
  'android.permission.ACCESS_WIFI_STATE',
  // Dev menu overlay.
  'android.permission.SYSTEM_ALERT_WINDOW',
  // B-104: WorkManager declares it for SystemForegroundService; the weekly backup worker never calls setForeground()
  // and the app has no foreground service — without it Play asks no foreground-service type declaration (Android 14+).
  'android.permission.FOREGROUND_SERVICE',
  // Push (FCM), Play install referrer, advertising id — none used.
  'com.google.android.c2dm.permission.RECEIVE',
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  'com.google.android.gms.permission.AD_ID',
];

const releaseManifest = () =>
  [
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"',
    '    xmlns:tools="http://schemas.android.com/tools">',
    ...REMOVE.map((p) => `    <uses-permission android:name="${p}" tools:node="remove"/>`),
    '</manifest>',
    '',
  ].join('\n');

function withReleasePermissions(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'release');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'AndroidManifest.xml'), releaseManifest());
      return cfg;
    },
  ]);
}

module.exports = withReleasePermissions;
module.exports.REMOVE = REMOVE;
module.exports.releaseManifest = releaseManifest;
