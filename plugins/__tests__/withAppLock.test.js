/* global describe, it, expect */
/* The App lock block's one switch: Android permissions, the iOS Face ID string, the JS flag. */
const withAppLock = require('../withAppLock');
const { effectivePermissions, LOCK_PERMISSIONS, FACE_ID_PURPOSE, FACE_ID_NOT_USED } = withAppLock;

const BLOCKED = ['android.permission.CAMERA'];
const base = () => ({ name: 'Starter', android: { permissions: ['android.permission.POST_NOTIFICATIONS'], blockedPermissions: [...BLOCKED] }, ios: { infoPlist: { ITSAppUsesNonExemptEncryption: false } }, extra: { router: {} } });

describe('withAppLock', () => {
  it('on (default): both permissions declared, never blocked; Face ID purpose; extra.appLock on', () => {
    for (const props of [undefined, {}, { enabled: true }]) {
      const config = base();
      config.android.blockedPermissions.push(...LOCK_PERMISSIONS); // an app.json that still blocks them
      const out = withAppLock(config, props);
      expect(out.android.permissions).toEqual(['android.permission.POST_NOTIFICATIONS', ...LOCK_PERMISSIONS]);
      expect(out.android.blockedPermissions).toEqual(BLOCKED);
      expect(out.ios.infoPlist).toEqual({ ITSAppUsesNonExemptEncryption: false, NSFaceIDUsageDescription: FACE_ID_PURPOSE });
      expect(out.extra).toEqual({ router: {}, appLock: { enabled: true, blockScreenshots: false } });
    }
  });

  it("on: the app's own Face ID wording and blockScreenshots", () => {
    const out = withAppLock(base(), { faceIdPurpose: 'Own text', blockScreenshots: true });
    expect(out.ios.infoPlist.NSFaceIDUsageDescription).toBe('Own text');
    expect(out.extra.appLock).toEqual({ enabled: true, blockScreenshots: true });
  });

  it('off: both permissions blocked (also when declared), honest "not used" Face ID string, no screenshot blocking', () => {
    const config = base();
    config.android.permissions.push(LOCK_PERMISSIONS[0]);
    const out = withAppLock(config, { enabled: false, blockScreenshots: true, faceIdPurpose: 'x' });
    expect(out.android.permissions).toEqual(['android.permission.POST_NOTIFICATIONS']);
    expect(out.android.blockedPermissions).toEqual([...BLOCKED, ...LOCK_PERMISSIONS]);
    expect(out.ios.infoPlist.NSFaceIDUsageDescription).toBe(FACE_ID_NOT_USED);
    expect(out.extra.appLock).toEqual({ enabled: false, blockScreenshots: false });
  });

  it('a config without android / ios / extra still works', () => {
    const out = withAppLock({ name: 'X' });
    expect(out.android).toEqual({ permissions: LOCK_PERMISSIONS, blockedPermissions: [] });
    expect(out.ios).toEqual({ infoPlist: { NSFaceIDUsageDescription: FACE_ID_PURPOSE } });
    expect(out.extra).toEqual({ appLock: { enabled: true, blockScreenshots: false } });
  });

  it('effectivePermissions reads the switch from raw app.json (missing plugin / plain string entry = on)', () => {
    const android = { permissions: [], blockedPermissions: [] };
    expect(effectivePermissions({ android }).enabled).toBe(true);
    expect(effectivePermissions({ android, plugins: ['./plugins/withAppLock'] }).permissions).toEqual(LOCK_PERMISSIONS);
    expect(effectivePermissions({ android, plugins: [['./plugins/withAppLock']] }).enabled).toBe(true);
    const off = effectivePermissions({ android, plugins: ['expo-router', ['./plugins/withAppLock', { enabled: false }]] });
    expect(off).toEqual({ enabled: false, permissions: [], blockedPermissions: LOCK_PERMISSIONS });
    expect(effectivePermissions({}).permissions).toEqual(LOCK_PERMISSIONS);
  });

  it("the app's app.json registers it, on", () => {
    const app = require('../../app.json').expo;
    expect(app.plugins).toContainEqual(['./plugins/withAppLock', { enabled: true, blockScreenshots: false }]);
    expect(effectivePermissions(app).enabled).toBe(true);
  });
});
