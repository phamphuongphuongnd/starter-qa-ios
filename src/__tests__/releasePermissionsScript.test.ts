/** @jest-environment node */
/**
 * The release permission gate must actually say no. Runs scripts/check-release-permissions.mjs against saved
 * `aapt dump permissions` output, so a wrong allowlist (or a broken regex) fails here instead of on the store build.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'check-release-permissions.mjs');
const PKG = 'com.mandaglobalvn.starter';

const dump = (perms: string[], aapt2 = false) =>
  [
    aapt2 ? `package: ${PKG}` : `package: name='${PKG}' versionCode='1' versionName='1.0.0'`,
    ...perms.map((p) => `uses-permission: name='${p}'${aapt2 && p.endsWith('WRITE_EXTERNAL_STORAGE') ? " maxSdkVersion='28'" : ''}`),
  ].join('\n') + '\n';

/** `notifications` / `lock`: the blocks' switches in a copy of app.json (both undefined = the app's own app.json); `exact`: notifications' exactAlarms. */
const run = (text: string, notifications?: boolean, lock?: boolean, exact?: boolean) => {
  const dir = mkdtempSync(join(tmpdir(), 'starter-perms-'));
  try {
    const file = join(dir, 'dump.txt');
    writeFileSync(file, text);
    const extra: string[] = [];
    if (notifications !== undefined || lock !== undefined) {
      const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'));
      const set = (name: string, on: boolean | undefined) =>
        (app.expo.plugins = app.expo.plugins.map((p: unknown) => (on !== undefined && Array.isArray(p) && p[0] === name ? [p[0], { ...p[1], enabled: on }] : p)));
      set('./plugins/withNotifications', notifications);
      if (exact !== undefined)
        app.expo.plugins = app.expo.plugins.map((p: unknown) => (Array.isArray(p) && p[0] === './plugins/withNotifications' ? [p[0], { ...p[1], exactAlarms: exact }] : p));
      set('./plugins/withAppLock', lock);
      writeFileSync(join(dir, 'app.json'), JSON.stringify(app));
      extra.push('--app', join(dir, 'app.json'));
    }
    return spawnSync(process.execPath, [SCRIPT, '--dump', file, ...extra], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const POST = 'android.permission.POST_NOTIFICATIONS';
const LOCK = ['android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT'];
const RELEASE_OK = [
  POST,
  ...LOCK,
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  `${PKG}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
];

describe('check-release-permissions.mjs', () => {
  it('accepts the release set: the library permissions the plugin keeps on purpose (weekly backup, haptics, reminders)', () => {
    const r = run(dump(RELEASE_OK));
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('match app.json');
  });

  it('reads the aapt2 header (`package: <id>`) too, so the generated receiver permission still matches', () => {
    const r = run(dump(RELEASE_OK, true));
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`package ${PKG}`);
  });

  it('rejects a blocked permission (microphone)', () => {
    const r = run(dump([...RELEASE_OK, 'android.permission.RECORD_AUDIO']));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('blocked permission is in the APK: android.permission.RECORD_AUDIO');
  });

  it('rejects a permission the release manifest should have removed (INTERNET)', () => {
    const r = run(dump([...RELEASE_OK, 'android.permission.INTERNET']));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('release manifest should remove android.permission.INTERNET');
  });

  it('notifications block on: POST_NOTIFICATIONS must be there; exact alarms are refused (Play restricts them)', () => {
    const missing = run(dump(RELEASE_OK.filter((p) => p !== POST)), true);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(`missing declared permission ${POST}`);
    for (const p of ['SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM']) {
      const r = run(dump([...RELEASE_OK, `android.permission.${p}`]), true);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(`blocked permission is in the APK: android.permission.${p}`);
    }
  });

  it('exactAlarms on: SCHEDULE_EXACT_ALARM must be there; USE_EXACT_ALARM still refused', () => {
    const SEA = 'android.permission.SCHEDULE_EXACT_ALARM';
    expect(run(dump([...RELEASE_OK, SEA]), true, undefined, true).status).toBe(0);
    const missing = run(dump(RELEASE_OK), true, undefined, true);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(`missing declared permission ${SEA}`);
    const use = run(dump([...RELEASE_OK, SEA, 'android.permission.USE_EXACT_ALARM']), true, undefined, true);
    expect(use.status).toBe(1);
    expect(use.stderr).toContain('blocked permission is in the APK: android.permission.USE_EXACT_ALARM');
  });

  it('notifications block off: POST_NOTIFICATIONS is blocked; the badge permissions expo-notifications brings are removed', () => {
    const off = RELEASE_OK.filter((p) => p !== POST);
    expect(run(dump(off), false).status).toBe(0);
    const r = run(dump(RELEASE_OK), false);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`blocked permission is in the APK: ${POST}`);
    const badge = run(dump([...off, 'com.sec.android.provider.badge.permission.READ']), false);
    expect(badge.status).toBe(1);
    expect(badge.stderr).toContain('release manifest should remove com.sec.android.provider.badge.permission.READ');
  });

  it('rejects a blocked permission (camera, storage write) and an unplanned one', () => {
    for (const p of ['CAMERA', 'WRITE_EXTERNAL_STORAGE']) {
      const r = run(dump([...RELEASE_OK, `android.permission.${p}`]));
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(`blocked permission is in the APK: android.permission.${p}`);
    }
    const unplanned = run(dump([...RELEASE_OK, 'android.permission.BLUETOOTH_CONNECT']));
    expect(unplanned.status).toBe(1);
    expect(unplanned.stderr).toContain('permission nobody planned for: android.permission.BLUETOOTH_CONNECT');
  });

  it('App lock on: USE_BIOMETRIC and USE_FINGERPRINT must be there; off: both are blocked', () => {
    const missing = run(dump(RELEASE_OK.filter((p) => !LOCK.includes(p))), undefined, true);
    expect(missing.status).toBe(1);
    for (const p of LOCK) expect(missing.stderr).toContain(`missing declared permission ${p}`);
    const off = RELEASE_OK.filter((p) => !LOCK.includes(p));
    expect(run(dump(off), undefined, false).status).toBe(0);
    const leaked = run(dump([...off, LOCK[0]!]), undefined, false);
    expect(leaked.status).toBe(1);
    expect(leaked.stderr).toContain(`blocked permission is in the APK: ${LOCK[0]}`);
  });
});
