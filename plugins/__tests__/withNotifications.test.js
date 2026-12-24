/* global describe, it, expect, jest, beforeEach */
/* The notifications block's one switch: permissions, the JS flags, and expo-notifications' plugin always with push off. */
const mockExpoPlugin = jest.fn((config) => config);
jest.mock('expo-notifications/app.plugin', () => ({ __esModule: true, default: (c, p) => mockExpoPlugin(c, p) }));

const withNotifications = require('../withNotifications');
const { effectivePermissions, POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM } = withNotifications;
const USE_EXACT_ALARM = 'android.permission.USE_EXACT_ALARM';

const CAMERA = 'android.permission.CAMERA';
const base = () => ({ name: 'Starter', android: { permissions: [], blockedPermissions: [CAMERA, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM] }, extra: { router: {} } });

describe('withNotifications', () => {
  beforeEach(() => mockExpoPlugin.mockClear());

  it('on (default): POST_NOTIFICATIONS declared, exact alarms blocked, extra flags, icon + tint', () => {
    for (const props of [undefined, {}, { enabled: true, icon: './n.png', color: '#123456' }]) {
      mockExpoPlugin.mockClear();
      const out = withNotifications(base(), props);
      expect(out.android.permissions).toEqual([POST_NOTIFICATIONS]);
      expect(out.android.blockedPermissions).toEqual([CAMERA, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM]);
      expect(out.extra).toEqual({ router: {}, notifications: true, notificationsExact: false });
      expect(mockExpoPlugin).toHaveBeenCalledTimes(1);
      expect(mockExpoPlugin.mock.calls[0][1]).toEqual(props?.icon ? { enableRemoteNotifications: false, icon: './n.png', color: '#123456' } : { enableRemoteNotifications: false });
    }
  });

  it('exactAlarms: SCHEDULE_EXACT_ALARM declared (taken out of the blocked list), USE_EXACT_ALARM never; extra.notificationsExact', () => {
    const out = withNotifications(base(), { exactAlarms: true });
    expect(out.android.permissions).toEqual([POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM]);
    expect(out.android.blockedPermissions).toEqual([CAMERA, USE_EXACT_ALARM]);
    expect(out.extra).toMatchObject({ notifications: true, notificationsExact: true });
  });

  it('off: POST_NOTIFICATIONS blocked (also when app.json declared it), exactAlarms ignored, no icon — push still off', () => {
    const config = base();
    config.android.permissions = [POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM, 'android.permission.VIBRATE'];
    const out = withNotifications(config, { enabled: false, exactAlarms: true, icon: './n.png', color: '#123456' });
    expect(out.android.permissions).toEqual(['android.permission.VIBRATE']);
    expect(out.android.blockedPermissions).toEqual([CAMERA, POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM]);
    expect(out.extra).toMatchObject({ notifications: false, notificationsExact: false });
    expect(mockExpoPlugin.mock.calls[0][1]).toEqual({ enableRemoteNotifications: false });
  });

  it('a config without android / extra still works', () => {
    const out = withNotifications({ name: 'X' }, { enabled: true });
    expect(out.android).toEqual({ permissions: [POST_NOTIFICATIONS], blockedPermissions: [SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM] });
    expect(out.extra).toEqual({ notifications: true, notificationsExact: false });
  });

  it('effectivePermissions reads the switch from raw app.json (the release check uses it): on, exact, off, absent, bare string entry', () => {
    const app = (plugins) => ({ plugins, android: { permissions: [POST_NOTIFICATIONS], blockedPermissions: [POST_NOTIFICATIONS, CAMERA] } });
    expect(effectivePermissions(app([['./plugins/withNotifications', { enabled: true }]]))).toEqual({
      enabled: true,
      exactAlarms: false,
      permissions: [POST_NOTIFICATIONS],
      blockedPermissions: [CAMERA, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM],
    });
    expect(effectivePermissions(app([['./plugins/withNotifications', { exactAlarms: true }]]))).toMatchObject({
      exactAlarms: true,
      permissions: [POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM],
      blockedPermissions: [CAMERA, USE_EXACT_ALARM],
    });
    expect(effectivePermissions(app([['./plugins/withNotifications', { enabled: false }]]))).toEqual({
      enabled: false,
      exactAlarms: false,
      permissions: [],
      blockedPermissions: [CAMERA, POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM],
    });
    expect(effectivePermissions(app(['./plugins/withNotifications'])).enabled).toBe(true);
    expect(effectivePermissions(app([['./plugins/withNotifications']])).enabled).toBe(true);
    expect(effectivePermissions({}).enabled).toBe(true);
    expect(effectivePermissions({}).permissions).toEqual([POST_NOTIFICATIONS]);
  });
});
