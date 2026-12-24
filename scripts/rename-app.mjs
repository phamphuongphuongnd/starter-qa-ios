#!/usr/bin/env node
/**
 * Turns a copy of the studio starter (playbook/starter) into a new app: every "starter" name becomes the app's own.
 * Run it once in the NEW app's folder, right after the copy (node_modules / android / ios are never touched):
 *
 *   node scripts/rename-app.mjs --name "Habit Log" --slug habitlog --id com.mandaglobalvn.habitlog --magic HABBAK
 *   node scripts/rename-app.mjs ... --dry-run      # only lists the files and how many places change in each
 *
 *   --name   shown name (app.json name, purpose strings, i18n texts): letters, digits, spaces and & . + ! - ; ≤ 30
 *   --slug   short lower-case name [a-z][a-z0-9]{1,29}: expo slug + scheme, package.json name, DB file, backup
 *            extension, background task, module folder starter-crypto
 *   --id     bundle id / Android package, com.x.y (lower case, ≥ 3 parts): app.json, Kotlin packages (folders too)
 *   --magic  backup file magic, exactly 6 letters A–Z (src/backup/format.ts; another app's file is refused by it)
 *   --pascal code name for native modules / classes (StarterCrypto → <Pascal>Crypto); default: the name without
 *            spaces and accents ("Habit Log" → HabitLog)
 *   --root   folder of the app (default: the folder above scripts/)
 *   --from   the starter it was copied from (default: <root>/../../playbook/starter): ONLY files that exist there are
 *            renamed — the app's own notes and modules keep their words. Not found → every file, with a warning.
 *
 * How: a fixed list of text rules (RULES below, applied in order to every text file and to file / folder paths), all
 * planned in memory first; every .json must still parse, else nothing is written. Kept on purpose: the "STARTER:"
 * comments (they mark what a new app replaces), the path "playbook/starter" (where the code came from), this script and
 * its test (src/__tests__/renameApp.test.ts skips itself outside the starter). Running it again changes nothing (no
 * "starter" left to find). package-lock.json: only its two top-level "name" fields.
 * Exit codes: 0 = done (or nothing to do), 1 = a check failed (nothing written), 2 = wrong arguments.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Folders never entered: anywhere (build output, other copies of packages), native build output of a module
 * (modules/x/android/build — not assets/build, which is source) and at the top only (prebuild output). */
const SKIP_ANYWHERE = new Set(['node_modules', '.git', '.gradle', '.cxx', 'Pods', '.expo', '.metro-cache']);
const NATIVE_BUILD = /(^|\/)(android|ios)\/build$/;
const SKIP_TOP = new Set(['android', 'ios', 'dist', 'coverage', 'web-build', 'out']);
/** Never rewritten: the tool itself (it must keep finding "starter") and its test. */
const SELF = new Set(['scripts/rename-app.mjs', 'src/__tests__/renameApp.test.ts']);
const BINARY_EXT = /\.(png|jpe?g|gif|webp|heic|ico|ttf|otf|woff2?|mp3|mp4|m4a|wav|zip|gz|tgz|jar|keystore|jks|aab|apk|ipa|db|sqlite|pdf)$/i;
/** Allowed to stay after a rename (the test checks the same list). */
export const KEEP = [/STARTER(?![_A-Za-z0-9])/g, /playbook[\\/]starter/g];

const JAVA_KEYWORDS = new Set(['abstract', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float', 'for', 'fun', 'goto', 'if', 'implements', 'import', 'in', 'instanceof', 'int', 'interface', 'is', 'long', 'native', 'new', 'object', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'typealias', 'val', 'var', 'void', 'volatile', 'when', 'while']);

const usage = (why) => {
  console.error(`rename-app: ${why}`);
  console.error('usage: node scripts/rename-app.mjs --name "Habit Log" --slug habitlog --id com.mandaglobalvn.habitlog --magic HABBAK [--pascal HabitLog] [--dry-run] [--root <dir>] [--from <starter dir>]');
  process.exit(2);
};

function parseArgs(argv) {
  const o = { dryRun: false };
  const takes = { '--name': 'name', '--slug': 'slug', '--id': 'id', '--magic': 'magic', '--pascal': 'pascal', '--root': 'root', '--from': 'from' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a in takes) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) usage(`${a} needs a value`);
      o[takes[a]] = v;
    } else usage(`unknown argument: ${a}`);
  }
  for (const k of ['name', 'slug', 'id', 'magic']) if (o[k] === undefined) usage(`--${k} is required`);
  return o;
}

/** "Habit Log" → "HabitLog", "Sổ Chi Tiêu" → "SoChiTieu". */
export const toPascal = (name) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, (c) => (c === 'đ' ? 'd' : 'D'))
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');

/** Problems with the arguments; [] = fine. */
export function checkArgs({ name, slug, id, magic, pascal }) {
  const bad = [];
  if (!/^[\p{L}\p{N}][\p{L}\p{N} &.+!-]{0,29}$/u.test(name) || name !== name.trim()) bad.push(`--name "${name}": 1–30 letters, digits, spaces or & . + ! - (no quotes)`);
  if (!/^[a-z][a-z0-9]{1,29}$/.test(slug)) bad.push(`--slug "${slug}": lower-case letters and digits only, starting with a letter, 2–30 long`);
  const parts = id.split('.');
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(id) || id.length > 100) bad.push(`--id "${id}": like com.mandaglobalvn.${/^[a-z0-9]+$/.test(slug) ? slug : 'app'} (lower case, at least 3 parts)`);
  else if (parts.some((p) => JAVA_KEYWORDS.has(p))) bad.push(`--id "${id}": a part is a Java / Kotlin keyword`);
  if (!/^[A-Z]{6}$/.test(magic)) bad.push(`--magic "${magic}": exactly 6 letters A–Z`);
  const code = pascal ?? toPascal(name);
  if (!/^[A-Z][A-Za-z0-9]{0,39}$/.test(code)) bad.push(`code name "${code}" (from --name) must start with a letter A–Z: give --pascal`);
  // the new names must not contain the old ones, or a second run would find "starter" again
  for (const [k, v] of Object.entries({ name, slug, id, pascal: code })) if (/starter/i.test(v)) bad.push(`--${k} must not contain "starter"`);
  if (magic === 'STRBAK') bad.push('--magic must not be the starter\'s STRBAK');
  return bad;
}

/** The rename rules, in order. Content and paths use the same list; `path: false` = content only. */
export function makeRules({ name, slug, id, magic, pascal }) {
  const code = pascal ?? toPascal(name);
  const idPath = id.replace(/\./g, '/');
  return [
    { find: /com\.mandaglobalvn\.starter/g, to: id, what: 'bundle id / Android package' },
    { find: /com\/mandaglobalvn\/starter/g, to: idPath, what: 'Kotlin package folder' },
    { find: /STRBAK/g, to: magic, what: 'backup magic', path: false },
    { find: /STARTER_(?=[A-Z])/g, to: `${slug.toUpperCase()}_`, what: 'signing env variables', path: false },
    // "STARTERBACKUP" (the extension in capitals, a test of case-blind matching) — missed before (A011 report).
    { find: /STARTER(?=[A-Z0-9])/g, to: slug.toUpperCase(), what: 'upper-case words', path: false },
    { find: /Starter-backup/g, to: `${code}-backup`, what: 'backup file name' },
    { find: /Starter(?=[A-Z0-9])/g, to: code, what: 'native module / class names' },
    { find: /Starter/g, to: name, what: 'shown name', pathTo: code },
    { find: /starter/g, to: slug, what: 'slug (scheme, DB, backup id, module folder)' },
  ];
}

/** Text with every rule applied, the [kept] spans left alone; count = places changed. */
export function applyRules(text, rules, forPath = false) {
  // Protect the kept spans: cut the text at them, rename only between them.
  const keep = forPath ? [] : KEEP;
  const spans = [];
  for (const re of keep) for (const m of text.matchAll(new RegExp(re.source, 'g'))) spans.push([m.index, m.index + m[0].length]);
  spans.sort((a, b) => a[0] - b[0]);
  let out = '';
  let count = 0;
  let at = 0;
  const renamePiece = (piece) => {
    for (const r of rules) {
      if (forPath && r.path === false) continue;
      const to = forPath && r.pathTo ? r.pathTo : r.to;
      piece = piece.replace(r.find, () => {
        count++;
        return to;
      });
    }
    return piece;
  };
  for (const [s, e] of spans) {
    if (s < at) continue; // overlapping spans
    out += renamePiece(text.slice(at, s)) + text.slice(s, e);
    at = e;
  }
  out += renamePiece(text.slice(at));
  return { text: out, count };
}

/** Every file under root (relative, '/'), skipping SKIP_* folders. */
function listFiles(root) {
  const out = [];
  const walk = (rel) => {
    for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isSymbolicLink()) continue; // junctions (node_modules of a worktree) are never followed
      if (d.isDirectory()) {
        if (SKIP_ANYWHERE.has(d.name) || (!rel && SKIP_TOP.has(d.name)) || NATIVE_BUILD.test(r)) continue;
        walk(r);
      } else if (d.isFile()) out.push(r);
    }
  };
  walk('');
  return out.sort();
}

/** package-lock.json: only lock.name and packages[""].name (a dependency may well be called "…starter…"). */
function renameLock(text, slug) {
  const lock = JSON.parse(text);
  let count = 0;
  if (lock.name === 'starter') {
    lock.name = slug;
    count++;
  }
  if (lock.packages?.['']?.name === 'starter') {
    lock.packages[''].name = slug;
    count++;
  }
  if (!count) return { text, count };
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return { text: JSON.stringify(lock, null, 2).replace(/\n/g, eol) + eol, count };
}

/** Plans every change (nothing written). */
export function plan(root, opts) {
  const rules = makeRules(opts);
  const changes = []; // { from, to, count, text? }
  const problems = [];
  // Only the files that came from the starter (`opts.only`): an app's own files written before the copy — its APP.md,
  // CHECKLIST, its own modules — keep their words ("starter" in a note about the starter is not the app's name; A011).
  const only = opts.only ?? null;
  for (const rel of listFiles(root)) {
    if (SELF.has(rel) || (only && !only.has(rel))) continue;
    const to = applyRules(rel, rules, true).text;
    let text;
    let count = 0;
    if (!BINARY_EXT.test(rel)) {
      const buf = fs.readFileSync(path.join(root, rel));
      if (!buf.includes(0)) {
        const before = buf.toString('utf8');
        const r = rel === 'package-lock.json' ? renameLock(before, opts.slug) : applyRules(before, rules);
        if (r.count) {
          text = r.text;
          count = r.count;
          if (/\.json$/i.test(rel)) {
            try {
              JSON.parse(text.replace(/^\uFEFF/, ''));
            } catch (e) {
              problems.push(`${rel}: not valid JSON after the rename (${e.message})`);
            }
          }
        }
      }
    }
    if (to !== rel && fs.existsSync(path.join(root, to))) problems.push(`${rel} → ${to}: already there`);
    if (count || to !== rel) changes.push({ from: rel, to, count, text });
  }
  return { changes, problems };
}

/** Writes a plan: new content at the new path, old file gone, empty old folders removed. */
export function write(root, changes) {
  for (const c of changes) {
    const src = path.join(root, c.from);
    const dst = path.join(root, c.to);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (c.text !== undefined) fs.writeFileSync(dst, c.text, 'utf8');
    else fs.copyFileSync(src, dst);
    if (dst !== src) fs.rmSync(src);
  }
  // folders the moves emptied (deepest first)
  const dirs = new Set();
  for (const c of changes) if (c.to !== c.from) for (let d = path.dirname(c.from); d !== '.'; d = path.dirname(d)) dirs.add(d);
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
    const full = path.join(root, d);
    if (fs.existsSync(full) && fs.readdirSync(full).length === 0) fs.rmdirSync(full);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bad = checkArgs(opts);
  if (bad.length) usage(bad.join('\n  '));
  const root = path.resolve(opts.root ?? path.join(HERE, '..'));
  if (!fs.existsSync(path.join(root, 'app.json')) || !fs.existsSync(path.join(root, 'package.json'))) usage(`no app.json / package.json in ${root}`);

  // The starter the app was copied from (default: playbook/starter beside apps/): only its files are renamed.
  const from = path.resolve(opts.from ?? path.join(root, '..', '..', 'playbook', 'starter'));
  let only = null;
  if (path.resolve(from) === root) usage('--from is the folder being renamed: run it in the copied app, not in the starter');
  else if (fs.existsSync(path.join(from, 'app.json'))) only = new Set(listFiles(from));
  else console.warn(`rename-app: starter not found at ${from} (--from): EVERY file of ${root} is renamed — check the app's own notes after`);
  const { changes, problems } = plan(root, { ...opts, only });
  if (problems.length) {
    console.error(`rename-app: nothing written:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  if (!changes.length) {
    console.log(`rename-app: nothing to change in ${root} (already renamed?)`);
    return;
  }
  const places = changes.reduce((n, c) => n + c.count, 0);
  const moved = changes.filter((c) => c.to !== c.from).length;
  for (const c of changes) console.log(`${String(c.count).padStart(4)}  ${c.from}${c.to !== c.from ? `  →  ${c.to}` : ''}`);
  console.log(`${opts.dryRun ? 'would change' : 'changed'}: ${changes.length} files, ${places} places, ${moved} moved (${root})`);
  if (opts.dryRun) return;
  write(root, changes);
  const code = opts.pascal ?? toPascal(opts.name);
  console.log(`done: "${opts.name}" · ${opts.slug} · ${opts.id} · magic ${opts.magic} · code ${code}`);
  console.log('next: npm ci (or a node_modules junction), npx tsc --noEmit, npx jest; check the "STARTER:" comments.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
