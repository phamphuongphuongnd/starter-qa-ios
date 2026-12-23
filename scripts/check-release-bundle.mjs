#!/usr/bin/env node
/**
 * Proves what is in the JS bundle: a store build carries none of the dev / QA code (app/dev/*, src/ui/dev/*, sample data,
 * test fixtures), a QA build made with EXPO_PUBLIC_DEV_BENCH=1 carries its screens. metro.config.js decides it
 * (metro.dev-code.js); this bundles the app the way a Release build does (expo export:embed, dev false, minified) and
 * looks for one string per dev file.
 *
 *   node scripts/check-release-bundle.mjs clean    # flag unset -> no marker (exit 1 if any)
 *   node scripts/check-release-bundle.mjs qa       # flag = 1 -> every marker (exit 1 if one is missing)
 *   node scripts/check-release-bundle.mjs both     # default
 *     --platform android|ios|all  (default all) · --keep  (leave the bundles in the temp folder)
 *     --file <bundle>             check a finished bundle instead of making one; also the Hermes file of a built app:
 *                                 assets/index.android.bundle of an .apk / .aab, main.jsbundle of an .app / .ipa
 *     --markers                   print the markers as JSON (used by the test)
 *
 * Exit codes: 0 = as expected, 1 = not, 2 = wrong arguments or the bundle could not be made / read.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Dev file -> a string only that file has. ASCII only (Hermes stores other strings as UTF-16). One for EVERY dev screen file. */
const MARKERS = {
  'app/dev/index.tsx': 'Routes (dev)',
  'app/dev/ui.tsx': 'UI kit (dev)',
  'src/ui/dev/Gallery.tsx': 'A label long enough for two lines here',
};
// Not src/sample: no screen imports it, a QA build loads sample data by restoring the backup Jest made (STARTER B-06).
// Metro still blocks it from a store bundle (metro.dev-code.js, src/__tests__/releaseBundleScript.test.ts).
/** Must be in every bundle: an empty or wrong file must not pass as "clean". */
const APP_MARKER = 'note/[id]';

const usage = (why) => {
  console.error(`${why}\nusage: check-release-bundle.mjs [clean|qa|both] [--platform android|ios|all] [--keep] [--file <bundle>] [--markers]`);
  process.exit(2);
};

let mode;
let platform = 'all';
let keep = false;
let file;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--markers') {
    console.log(JSON.stringify({ markers: MARKERS, app: APP_MARKER }));
    process.exit(0);
  } else if (a === '--keep') keep = true;
  else if (a === '--platform') platform = args[++i];
  else if (a === '--file') file = args[++i] ?? usage('--file needs a path');
  else if (!a.startsWith('--') && mode === undefined) mode = a;
  else usage(`unknown argument: ${a}`);
}
mode ??= 'both';
if (!['clean', 'qa', 'both'].includes(mode)) usage(`unknown mode: ${mode}`);
if (!['android', 'ios', 'all'].includes(platform)) usage(`unknown platform: ${platform}`);
if (file && mode === 'both') usage('--file needs clean or qa');

/** Says what is wrong with a bundle of this kind; empty = as expected. */
function problems(kind, text) {
  if (!text.includes(APP_MARKER)) return [`not a bundle of this app ("${APP_MARKER}" is missing)`];
  return Object.entries(MARKERS)
    .filter(([, marker]) => text.includes(marker) !== (kind === 'qa'))
    .map(([src, marker]) => (kind === 'qa' ? `${src} is missing ("${marker}")` : `${src} is in the store bundle ("${marker}")`));
}

function report(label, kind, text) {
  const bad = problems(kind, text);
  if (!bad.length) console.log(`OK   ${label}: ${kind === 'qa' ? 'every dev screen is in' : 'no dev code'}`);
  for (const b of bad) console.error(`FAIL ${label}: ${b}`);
  return bad.length === 0;
}

const dirSize = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).reduce((n, e) => n + (e.isFile() ? fs.statSync(path.join(e.parentPath, e.name)).size : 0), 0)
    : 0;
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function bundle(kind, os_, tmp) {
  const out = path.join(tmp, `${kind}-${os_}.js`);
  const assets = path.join(tmp, `assets-${kind}-${os_}`);
  const env = { ...process.env, NODE_ENV: 'production' };
  delete env.EXPO_PUBLIC_DEV_BENCH;
  if (kind === 'qa') env.EXPO_PUBLIC_DEV_BENCH = '1';
  const t0 = Date.now();
  const r = spawnSync(
    'npx',
    ['expo', 'export:embed', '--platform', os_, '--dev', 'false', '--minify', 'true', '--entry-file', 'index.ts', '--bundle-output', `"${out}"`, '--assets-dest', `"${assets}"`],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], shell: true, encoding: 'utf8', maxBuffer: 64e6 },
  );
  if (r.status !== 0 || !fs.existsSync(out)) {
    console.error(r.error ?? '', r.stdout?.slice(-3000) ?? '', r.stderr?.slice(-3000) ?? '');
    throw new Error(`export:embed (${kind}, ${os_}) failed with ${r.status}`);
  }
  console.log(`     ${kind} ${os_}: JS ${mb(fs.statSync(out).size)}, assets ${mb(dirSize(assets))}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return fs.readFileSync(out, 'latin1');
}

let ok = true;
let tmp;
try {
  if (file) {
    ok = report(path.basename(file), mode, fs.readFileSync(file, 'latin1'));
  } else {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-bundle-'));
    for (const os_ of platform === 'all' ? ['android', 'ios'] : [platform])
      for (const kind of mode === 'both' ? ['clean', 'qa'] : [mode]) ok = report(`${kind} ${os_}`, kind, bundle(kind, os_, tmp)) && ok;
  }
} catch (e) {
  console.error(String(e.message ?? e));
  process.exitCode = 2;
} finally {
  if (tmp && keep) console.log(`bundles kept in ${tmp}`);
  else if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}
process.exitCode ??= ok ? 0 : 1;
