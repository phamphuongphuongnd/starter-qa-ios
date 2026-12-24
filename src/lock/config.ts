import Constants from 'expo-constants';

/**
 * The block's ONE switch: app.json → plugins → ["./plugins/withAppLock", { "enabled": true | false, "blockScreenshots": false }].
 * The plugin writes `extra.appLock`; off → no USE_BIOMETRIC / USE_FINGERPRINT in the APK, no Settings row, no lock screen,
 * nothing hidden in Recents. Missing (an app.json without the plugin) counts as on — the plugin line is what turns it off.
 * `blockScreenshots`: FLAG_SECURE while App lock is on (no screenshots / screen recording, every Android version), instead of
 * only hiding the Recents card (Android 13+).
 */
export interface AppLockConfig {
  enabled: boolean;
  blockScreenshots: boolean;
}

export function readAppLockConfig(extra: unknown): AppLockConfig {
  const c = (extra as { appLock?: Partial<AppLockConfig> } | null | undefined)?.appLock;
  return { enabled: c?.enabled !== false, blockScreenshots: c?.blockScreenshots === true };
}

export const appLockConfig = (): AppLockConfig => readAppLockConfig(Constants.expoConfig?.extra);
