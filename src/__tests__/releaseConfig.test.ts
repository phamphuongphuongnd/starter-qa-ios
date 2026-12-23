/** @jest-environment node */
/**
 * Step 6 audit of the store-build configuration (app.json + config plugins). The built bundle is checked again with
 * scripts/check-aab.py (targetSdk, permissions, ABIs, 16 KB alignment, signing) — this test only keeps the source of
 * truth from drifting.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import withReleasePermissions from '../../plugins/withReleasePermissions';

const ROOT = join(__dirname, '..', '..');
const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo;

describe('release configuration', () => {
  it('first release: version 1.0.0, versionCode 1 / buildNumber 1, company-based package', () => {
    expect(app.version).toBe('1.0.0');
    expect(app.android.versionCode).toBe(1);
    expect(app.ios.buildNumber).toBe('1');
    expect(app.android.package).toBe('com.mandaglobalvn.starter');
    expect(app.ios.bundleIdentifier).toBe('com.mandaglobalvn.starter');
  });

  it('asks for nothing (STARTER: add only what the app needs); camera, audio, photo-library read, location, notifications stay blocked', () => {
    expect(app.android.permissions).toEqual([]);
    for (const p of ['CAMERA', 'RECORD_AUDIO', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_EXTERNAL_STORAGE', 'ACCESS_FINE_LOCATION', 'POST_NOTIFICATIONS']) {
      expect(app.android.blockedPermissions).toContain(`android.permission.${p}`);
    }
  });

  it('the release-only manifest plugin is on, and removes the network and foreground-service permissions', () => {
    expect(app.plugins).toContain('./plugins/withReleasePermissions');
    expect((withReleasePermissions as unknown as { REMOVE: string[] }).REMOVE).toEqual(expect.arrayContaining(['android.permission.INTERNET', 'android.permission.FOREGROUND_SERVICE']));
  });

  it('no backup of app data to the cloud (the app has its own backup file)', () => {
    expect(app.android.allowBackup).toBe(false);
  });
});
