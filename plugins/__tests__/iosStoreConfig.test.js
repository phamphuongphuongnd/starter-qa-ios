/* global describe, it, expect, beforeAll */
/**
 * Step 6 "Dọn cấu hình iOS": what the iOS store build declares (app.json ios.* + plugins), checked WITHOUT a Mac.
 * - Static checks read app.json.
 * - The "resolved" checks run `expo config --type introspect` (all config plugins, iOS Info.plist mods included) and look
 *   at the Info.plist the prebuild would write. The privacy manifest itself is an Xcode-project mod that only runs in a
 *   real prebuild → checked in the built .app by qa/check-store-config.sh on the iOS CI.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { IOSConfig } = require('expo/config-plugins');

const root = path.resolve(__dirname, '..', '..');
const expoConfig = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
const ios = expoConfig.ios;

// Apple's list of required-reason API categories and the reason codes each accepts (Apple docs, "Describing use of
// required reason API"). A code outside its category = App Store Connect ITMS-91053/-91056 rejection.
const APPLE_REASONS = {
  NSPrivacyAccessedAPICategoryFileTimestamp: ['DDA9.1', 'C617.1', '3B52.1', '0A2A.1'],
  NSPrivacyAccessedAPICategorySystemBootTime: ['35F9.1', '8FFB.1', '3D61.1'],
  NSPrivacyAccessedAPICategoryDiskSpace: ['85F4.1', 'E174.1', '7D9E.1', 'B728.1'],
  NSPrivacyAccessedAPICategoryUserDefaults: ['CA92.1', '1C8F.1', 'C56D.1', 'AC6B.1'],
  NSPrivacyAccessedAPICategoryActiveKeyboards: ['3EC4.1', '54BD.1'],
};

const pluginProps = (name) => {
  const p = expoConfig.plugins.find((x) => (Array.isArray(x) ? x[0] : x) === name);
  return Array.isArray(p) ? p[1] : undefined;
};

describe('iOS privacy manifest (app.json ios.privacyManifests)', () => {
  const pm = ios.privacyManifests;

  it('declares no tracking and no collected data (App Privacy: Data Not Collected)', () => {
    expect(pm.NSPrivacyTracking).toBe(false);
    expect(pm.NSPrivacyTrackingDomains).toEqual([]);
    expect(pm.NSPrivacyCollectedDataTypes).toEqual([]);
  });

  it('declares exactly the required-reason categories the app and its libraries use, with valid reason codes', () => {
    const byType = Object.fromEntries(pm.NSPrivacyAccessedAPITypes.map((t) => [t.NSPrivacyAccessedAPIType, t.NSPrivacyAccessedAPITypeReasons]));
    expect(Object.keys(byType).sort()).toEqual(
      [
        'NSPrivacyAccessedAPICategoryDiskSpace',
        'NSPrivacyAccessedAPICategoryFileTimestamp',
        'NSPrivacyAccessedAPICategorySystemBootTime',
        'NSPrivacyAccessedAPICategoryUserDefaults',
      ].sort(),
    );
    for (const [type, reasons] of Object.entries(byType)) {
      expect(reasons.length).toBeGreaterThan(0);
      for (const r of reasons) expect(APPLE_REASONS[type]).toContain(r);
    }
    // each category appears once (Expo merges duplicates, Apple wants one entry per category)
    expect(pm.NSPrivacyAccessedAPITypes).toHaveLength(Object.keys(byType).length);
  });

  it('picks the reason that matches how the app uses the API', () => {
    const r = (t) => pm.NSPrivacyAccessedAPITypes.find((x) => x.NSPrivacyAccessedAPIType === t).NSPrivacyAccessedAPITypeReasons;
    // free-space check before backup / restore writes (Paths.availableDiskSpace) — never shown to the user
    expect(r('NSPrivacyAccessedAPICategoryDiskSpace')).toEqual(['E174.1']);
    // files in the app container (SQLite, caches) + the backup file the user picks with the document picker
    expect(r('NSPrivacyAccessedAPICategoryFileTimestamp')).toEqual(['C617.1', '3B52.1']);
    expect(r('NSPrivacyAccessedAPICategoryUserDefaults')).toEqual(['CA92.1']);
    expect(r('NSPrivacyAccessedAPICategorySystemBootTime')).toEqual(['35F9.1']);
  });

  it('merges into an Expo-generated manifest without losing a library entry', () => {
    const merged = IOSConfig.PrivacyInfo.mergePrivacyInfo(
      {
        NSPrivacyAccessedAPITypes: [
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['0A2A.1'] },
        ],
      },
      pm,
    );
    const ft = merged.NSPrivacyAccessedAPITypes.find((t) => t.NSPrivacyAccessedAPIType === 'NSPrivacyAccessedAPICategoryFileTimestamp');
    expect(ft.NSPrivacyAccessedAPITypeReasons.sort()).toEqual(['0A2A.1', '3B52.1', 'C617.1']);
    expect(merged.NSPrivacyTracking).toBe(false);
    expect(merged.NSPrivacyAccessedAPITypes).toHaveLength(4);
  });
});

describe('iOS permission strings and plugin options', () => {
  // STARTER: no camera, microphone or photo-library permission. The picker plugin asks nothing (PHPicker needs no
  // permission); its binary still references the camera and the photo library, so App Store Connect (ITMS-90683) wants a
  // purpose string — honest "not used" strings set by the store plugin. An app that does use one replaces its string.
  it('the image picker asks for nothing', () => {
    expect(pluginProps('expo-image-picker')).toEqual({ photosPermission: false, cameraPermission: false, microphonePermission: false });
  });

  it('declares honest "not used" purpose strings for the camera and the photo-library read key', () => {
    const ps = pluginProps('./plugins/withIosStorePlist').purposeStrings;
    expect(Object.keys(ps).sort()).toEqual(['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription']);
    expect(ps.NSCameraUsageDescription).toMatch(/does not use the camera/i);
    expect(ps.NSCameraUsageDescription).toMatch(/never asks/i);
    expect(ps.NSPhotoLibraryUsageDescription).toMatch(/does not read your photo library/i);
    // set by the store plugin, not ios.infoPlist: the picker plugin would delete them there
    expect(ios.infoPlist).not.toHaveProperty('NSCameraUsageDescription');
  });

  it('keeps the export-compliance answer, version, build number and portrait orientation', () => {
    expect(ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(expoConfig.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ios.buildNumber).toBe('1');
    expect(expoConfig.android.versionCode).toBe(1);
    expect(expoConfig.orientation).toBe('portrait');
    expect(ios.bundleIdentifier).toBe('com.mandaglobalvn.starter');
    expect(expoConfig.scheme).toBe('starter'); // kept for QA deep links
  });

  it('has a 1024×1024 icon', () => {
    const png = fs.readFileSync(path.join(root, expoConfig.icon));
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
  });
});

describe('resolved iOS Info.plist (all config plugins applied)', () => {
  let plist;
  beforeAll(() => {
    const cli = require.resolve('expo/bin/cli');
    const out = execFileSync(process.execPath, [cli, 'config', '--type', 'introspect', '--json'], {
      cwd: root,
      env: { ...process.env, CI: '1' },
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    plist = JSON.parse(out).ios.infoPlist;
  }, 120000);

  it('has exactly the two "not used" purpose strings, and Face ID for App lock (plugins/withAppLock.js)', () => {
    const usage = Object.keys(plist).filter((k) => /UsageDescription$/.test(k));
    expect(usage.sort()).toEqual(['NSCameraUsageDescription', 'NSFaceIDUsageDescription', 'NSPhotoLibraryUsageDescription']);
    for (const k of usage) expect(plist[k].trim().length).toBeGreaterThan(25);
    // Never expo-local-authentication's default ("Allow $(PRODUCT_NAME) to use Face ID").
    expect(plist.NSFaceIDUsageDescription).toBe(require('../withAppLock').FACE_ID_PURPOSE);
  });

  it('has no location, tracking, contacts or local-network keys', () => {
    for (const k of [
      'NSLocationWhenInUseUsageDescription',
      'NSLocationAlwaysUsageDescription',
      'NSUserTrackingUsageDescription',
      'NSContactsUsageDescription',
      'NSMotionUsageDescription',
      'NSBonjourServices',
      'NSLocalNetworkUsageDescription',
    ]) {
      expect(plist).not.toHaveProperty(k);
    }
  });

  it('has no ATS exception, only the weekly backup background modes, and the export-compliance answer', () => {
    expect(plist.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoads: false });
    // expo-background-task (A010 weekly backup): BGTaskScheduler processing task + background fetch. Nothing else.
    expect(plist.UIBackgroundModes).toEqual(['fetch', 'processing']);
    expect(plist.BGTaskSchedulerPermittedIdentifiers).toEqual(['com.expo.modules.backgroundtask.processing']);
    expect(plist.ITSAppUsesNonExemptEncryption).toBe(false);
  });

  it('iPad: all four orientations (withTabletRotation)', () => {
    expect(plist['UISupportedInterfaceOrientations~ipad']).toHaveLength(4);
  });

  it('iPhone is portrait only', () => {
    for (const o of plist.UISupportedInterfaceOrientations) expect(o).toMatch(/Portrait/);
  });
});
