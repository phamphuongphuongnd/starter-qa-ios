/* global describe, it, expect */
/* Release manifest: no network, overlay or push permissions; what the weekly backup needs stays. */
const { REMOVE, releaseManifest } = require('../withReleasePermissions');

describe('withReleasePermissions', () => {
  it('removes network, overlay, foreground-service and push permissions from release', () => {
    for (const p of [
      'android.permission.INTERNET',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.FOREGROUND_SERVICE',
      'com.google.android.c2dm.permission.RECEIVE',
      'com.google.android.gms.permission.AD_ID',
    ]) {
      expect(REMOVE).toContain(p);
      expect(releaseManifest()).toContain(`<uses-permission android:name="${p}" tools:node="remove"/>`);
    }
  });

  it('keeps ACCESS_NETWORK_STATE: the weekly backup (WorkManager) crashes without it (A010)', () => {
    expect(REMOVE).not.toContain('android.permission.ACCESS_NETWORK_STATE');
    expect(releaseManifest()).not.toContain('ACCESS_NETWORK_STATE');
  });

  it('removes the launcher-badge permissions expo-notifications brings in (ShortcutBadger) — never POST_NOTIFICATIONS itself', () => {
    for (const p of ['android.permission.READ_APP_BADGE', 'com.sec.android.provider.badge.permission.READ', 'me.everything.badger.permission.BADGE_COUNT_WRITE']) {
      expect(REMOVE).toContain(p);
    }
    expect(REMOVE).not.toContain('android.permission.POST_NOTIFICATIONS');
    expect(REMOVE).not.toContain('android.permission.RECEIVE_BOOT_COMPLETED');
  });

  it('never removes the App lock permissions (the unlock prompt needs them in the release app)', () => {
    for (const p of ['android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT']) {
      expect(REMOVE).not.toContain(p);
      expect(releaseManifest()).not.toContain(p);
    }
  });
});
