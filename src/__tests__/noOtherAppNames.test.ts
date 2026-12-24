/** @jest-environment node */
/**
 * STARTER B-22: the starter was put together from earlier apps, and their names stayed behind — "Chibi Sketch:
 * unexpected Error" in every app's crash log, a db README of A003's screens. Every app copied from the starter would
 * carry them. This walks the starter's own text files and fails on another studio app's name (from apps/REGISTRY.md).
 * Tests and test helpers too (their file names, packages and folders become a copied app's: rename-app only turns
 * "starter" into the new name, never another app's). Allowed: where code came from, written with its code
 * ("from A010-terpbook", "A001-metalfind"); the generator scripts of the look (assets/build, they read A003's mockup)
 * and the path of that mockup; exactly the two crypto self-check vectors (fixed bytes — codec.ts, kdf.ts).
 * Only in playbook/starter (package.json name "starter"): a copied app has its own name, and its own leftovers are
 * its business.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const IS_STARTER = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name === 'starter';
const REGISTRY = join(ROOT, '..', '..', 'apps', 'REGISTRY.md');

/** `A003-chibisketch` → its short name and the words of its shown name ("Chibi Sketch"). */
function appNames(): string[] {
  const out = new Set<string>(['chibisketch', 'chibi sketch', 'henna', 'tvbeam', 'terpbook', 'evenlease', 'tallyshop', 'balshift', 'sundaysort', 'metalfind', 'photorecov', 'sayso', 'vigon', 'subnest']);
  if (existsSync(REGISTRY)) {
    for (const m of readFileSync(REGISTRY, 'utf8').matchAll(/`A\d{3}-([a-z0-9]+)`\s*\|\s*([^:|]+)/g)) {
      out.add(m[1]!);
      const shown = m[2]!.trim().toLowerCase();
      if (shown.length >= 5) out.add(shown);
    }
  }
  return [...out].filter((n) => n !== 'starter' && n.length >= 5);
}

const SKIP_DIRS = new Set(['node_modules', 'android', 'ios', '.expo', '.metro-cache', 'coverage', 'qa', 'dist', '.git']);
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|md|kt|swift|m|h|gradle|xml|plist|py|ps1|sh)$/;
const SKIP_FILES = new Set(['src/__tests__/noOtherAppNames.test.ts', 'package-lock.json', 'BUGS.md', 'TESTCASES.md']);

function files(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(ROOT, path).replace(/\\/g, '/');
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name) && rel !== 'assets/build') files(path, acc);
    } else if (TEXT.test(name) && !SKIP_FILES.has(rel)) acc.push(rel);
  }
  return acc;
}

/** Text that may name another app (removed before the search). */
const ALLOWED = [
  /\bA\d{3}-[a-z0-9]+/gi, // "A010-terpbook": where code came from
  /design\/chibisketch-v1/g, // the mockup the look was made from (A003): tokens.gen.ts header, tokens / kit tests
  // The crypto self-check vectors: fixed bytes, renaming them would change the expected output (codec.ts, kdf.ts).
  /terpbook-gcm-self-check/g,
  /evenlease-kdf-self-check/g,
];

(IS_STARTER ? describe : describe.skip)('no other app name left in the starter', () => {
  it('none of the studio apps is named in the starter’s own files', () => {
    const names = appNames();
    const hits: string[] = [];
    for (const rel of files(ROOT)) {
      let text = readFileSync(join(ROOT, rel), 'utf8');
      for (const a of ALLOWED) text = text.replace(a, '');
      const lower = text.toLowerCase();
      for (const n of names) {
        const at = lower.indexOf(n);
        if (at !== -1) hits.push(`${rel}: "${text.slice(Math.max(0, at - 20), at + n.length + 20).replace(/\s+/g, ' ')}"`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('the tests are searched too, and only the two self-check vectors are let through', () => {
    const scanned = files(ROOT);
    expect(scanned).toEqual(expect.arrayContaining(['src/backup/__tests__/folderWrite.test.ts', 'src/db/services/testing/fakes.ts', 'plugins/__tests__/withSplashNoHandover.test.js']));
    const hidden = (text: string) => ALLOWED.reduce((t, a) => t.replace(a, ''), text);
    expect(hidden('// "terpbook-gcm-self-check" and evenlease-kdf-self-check')).not.toMatch(/terpbook|evenlease/);
    expect(hidden("const NAME = 'Terpbook-2026.terpbookbackup'")).toMatch(/terpbook/i);
  });

  it('knows the registry (a new app added there is checked too)', () => {
    if (!existsSync(REGISTRY)) return;
    expect(appNames()).toEqual(expect.arrayContaining(['chibisketch', 'chibi sketch', 'terpbook']));
  });
});
