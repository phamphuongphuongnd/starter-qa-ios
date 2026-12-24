/**
 * The App lock block's ONE switch (src/lock, src/lock/README.md):
 *
 *   ["./plugins/withAppLock", { "enabled": true, "blockScreenshots": false, "faceIdPurpose": "…" }]
 *
 * enabled (default true):
 * - Android: USE_BIOMETRIC (+ USE_FINGERPRINT, what androidx.biometric uses below Android 9) declared — normal permissions,
 *   nothing is asked and Play needs no declaration.
 * - iOS: NSFaceIDUsageDescription = `faceIdPurpose` (default below). Without one, expo-local-authentication's auto plugin
 *   writes "Allow $(PRODUCT_NAME) to use Face ID" — and Face ID refuses an app with no purpose string.
 * - JS: `extra.appLock = { enabled, blockScreenshots }` → src/lock/config.ts (Settings rows, lock screen, Recents hiding).
 *   blockScreenshots: FLAG_SECURE while App lock is on (no screenshots / screen recording) instead of only a blank Recents card.
 * enabled false: both permissions blocked (the library's manifest declares them), an honest "not used" Face ID string (the
 * library stays in the binary), `extra.appLock.enabled` false: no row, no lock. To take the library out as well:
 * src/lock/README.md › "Bỏ hẳn".
 */
const LOCK_PERMISSIONS = ['android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT'];
const FACE_ID_PURPOSE = 'Starter uses Face ID to unlock the app when you turn on App lock in Settings.';
const FACE_ID_NOT_USED = 'Starter does not use Face ID.';

const propsOf = (expo) => {
  const entry = (expo.plugins ?? []).find((p) => (Array.isArray(p) ? p[0] : p) === './plugins/withAppLock');
  return Array.isArray(entry) ? (entry[1] ?? {}) : {};
};

/** The permission lists as prebuild will see them (also used by scripts/check-release-permissions.mjs on raw app.json). */
function effectivePermissions(expo) {
  const enabled = propsOf(expo).enabled !== false;
  const android = expo.android ?? {};
  const without = (list) => (list ?? []).filter((p) => !LOCK_PERMISSIONS.includes(p));
  return enabled
    ? { enabled, permissions: [...without(android.permissions), ...LOCK_PERMISSIONS], blockedPermissions: without(android.blockedPermissions) }
    : { enabled, permissions: without(android.permissions), blockedPermissions: [...without(android.blockedPermissions), ...LOCK_PERMISSIONS] };
}

function withAppLock(config, props = {}) {
  const enabled = props.enabled !== false;
  const lists = effectivePermissions({ plugins: [['./plugins/withAppLock', { enabled }]], android: config.android });
  config.android = { ...config.android, permissions: lists.permissions, blockedPermissions: lists.blockedPermissions };
  const ios = config.ios ?? {};
  // Static infoPlist: the library's auto plugin keeps a string that is already there.
  config.ios = { ...ios, infoPlist: { ...ios.infoPlist, NSFaceIDUsageDescription: enabled ? (props.faceIdPurpose ?? FACE_ID_PURPOSE) : FACE_ID_NOT_USED } };
  config.extra = { ...config.extra, appLock: { enabled, blockScreenshots: enabled && props.blockScreenshots === true } };
  return config;
}

module.exports = withAppLock;
module.exports.effectivePermissions = effectivePermissions;
module.exports.LOCK_PERMISSIONS = LOCK_PERMISSIONS;
module.exports.FACE_ID_PURPOSE = FACE_ID_PURPOSE;
module.exports.FACE_ID_NOT_USED = FACE_ID_NOT_USED;
