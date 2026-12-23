/** @jest-environment node */
/**
 * The release permission gate must actually say no. Runs scripts/check-release-permissions.mjs against saved
 * `aapt dump permissions` output, so a wrong allowlist (or a broken regex) fails here instead of on the store build.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

const run = (text: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'starter-perms-'));
  try {
    const file = join(dir, 'dump.txt');
    writeFileSync(file, text);
    return spawnSync(process.execPath, [SCRIPT, '--dump', file], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const RELEASE_OK = [
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  `${PKG}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
];

describe('check-release-permissions.mjs', () => {
  it('accepts the release set: the library permissions the plugin keeps on purpose (weekly backup, haptics)', () => {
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
});
