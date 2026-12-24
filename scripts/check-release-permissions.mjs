#!/usr/bin/env node
/**
 * Checks a built APK against app.json (android.permissions / android.blockedPermissions).
 *
 *   node scripts/check-release-permissions.mjs <app-release.apk>            # release: every declared permission, nothing blocked
 *   node scripts/check-release-permissions.mjs <app-debug.apk> --debug      # debug: declared present, blocked gone (extra dev permissions allowed)
 *   node scripts/check-release-permissions.mjs --dump <aapt-output.txt>
 *   --aapt <path to aapt or aapt2> (default: $AAPT, else the newest build-tools of $ANDROID_HOME / %LOCALAPPDATA%\Android\Sdk)
 *   --app <app.json> (default: the app's own; tests pass a copy with the notifications block off)
 *
 * The declared list lives in app.json (+ POST_NOTIFICATIONS from the notifications switch, USE_BIOMETRIC / USE_FINGERPRINT
 * from the App lock switch), so it never goes stale on its own.
 * Prints what it found; exit 0 = OK, 1 = a permission too many / missing, 2 = usage or aapt error.
 * Sample: A001 scripts/check-release-permissions.mjs (same idea, A001 keeps the list in plugins/).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { REMOVE } = require('../plugins/withReleasePermissions.js');
const { effectivePermissions } = require('../plugins/withNotifications.js');
const appLock = require('../plugins/withAppLock.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const variant = args.includes('--debug') ? 'debug' : 'release';
const dumpFile = opt('--dump');
const apk = args.find((a, i) => !a.startsWith('--') && !['--dump', '--aapt', '--app'].includes(args[i - 1]));

function fail(msg) {
  console.error(msg);
  process.exit(2);
}

const appJson = JSON.parse(fs.readFileSync(opt('--app') ?? path.join(root, 'app.json'), 'utf8'));
const expo = appJson.expo ?? appJson;
const android = expo.android ?? {};
// The notifications block's switch (plugins/withNotifications.js) adds POST_NOTIFICATIONS to one list or the other.
const notified = effectivePermissions(expo);
// Then the App lock block's switch (plugins/withAppLock.js): USE_BIOMETRIC / USE_FINGERPRINT likewise.
const lists = appLock.effectivePermissions({ ...expo, android: { ...android, permissions: notified.permissions, blockedPermissions: notified.blockedPermissions } });
const declared = lists.permissions;
const blocked = lists.blockedPermissions;

function findAapt() {
  const given = opt('--aapt') ?? process.env.AAPT;
  if (given) return given;
  const exe = process.platform === 'win32' ? '.exe' : '';
  const roots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
  ].filter(Boolean);
  for (const base of roots) {
    const bt = path.join(base, 'build-tools');
    if (!fs.existsSync(bt)) continue;
    const versions = fs.readdirSync(bt).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const v of versions)
      for (const tool of ['aapt', 'aapt2']) {
        const p = path.join(bt, v, tool + exe);
        if (fs.existsSync(p)) return p;
      }
  }
  return null;
}

/** aapt prints `package: name='…'`, aapt2 prints `package: …`; permissions are `uses-permission: name='…'`. */
function parse(text) {
  const uses = [...text.matchAll(/uses-permission(?:-sdk-23)?:\s*name='([^']+)'/g)].map((m) => m[1]);
  const pkg = text.match(/package:\s*name='([^']+)'/)?.[1] ?? text.match(/^package:\s*([\w.]+)\s*$/m)?.[1];
  return { pkg, uses: [...new Set(uses)] };
}

let text;
if (dumpFile) {
  text = fs.readFileSync(dumpFile, 'utf8');
} else {
  if (!apk) fail('usage: node scripts/check-release-permissions.mjs <apk> [--debug] [--aapt <path>] | --dump <file>');
  if (!fs.existsSync(apk)) fail(`APK not found: ${apk}`);
  const aapt = findAapt();
  if (!aapt) fail('aapt not found: pass --aapt <path> or set AAPT / ANDROID_HOME');
  const r = spawnSync(aapt, ['dump', 'permissions', apk], { encoding: 'utf8' });
  if (r.status !== 0) fail(`${aapt} failed (${r.status}): ${r.stderr || r.error}`);
  text = r.stdout;
}

const parsed = parse(text);
const problems = [];
for (const p of declared) if (!parsed.uses.includes(p)) problems.push(`missing declared permission ${p}`);
for (const p of blocked) if (parsed.uses.includes(p)) problems.push(`blocked permission is in the APK: ${p}`);

// Release must not carry anything the plugins did not plan for. The kept library permissions are documented in
// plugins/withReleasePermissions.js ("Kept on purpose"), plus the receiver permission React Native generates itself.
const KEPT = [
  'android.permission.ACCESS_NETWORK_STATE', // weekly backup: WorkManager NetworkType.CONNECTED (A010)
  'android.permission.RECEIVE_BOOT_COMPLETED', // weekly backup survives a reboot; expo-notifications re-arms reminders
  'android.permission.WAKE_LOCK', // WorkManager
  'android.permission.VIBRATE', // haptics
];
const allowed = new Set([...declared, ...KEPT, `${parsed.pkg ?? android.package}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`]);
if (variant === 'release') {
  for (const p of REMOVE) if (parsed.uses.includes(p)) problems.push(`release manifest should remove ${p}`);
  for (const p of parsed.uses) if (!allowed.has(p)) problems.push(`permission nobody planned for: ${p}`);
}

console.log(`${variant} ${dumpFile ?? apk} — package ${parsed.pkg ?? '?'}`);
for (const p of parsed.uses) console.log(`  uses ${p}`);
if (problems.length) {
  console.error(`\n✗ ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`\n✓ ${variant} permissions match app.json (${declared.length} declared, ${blocked.length} blocked)`);
