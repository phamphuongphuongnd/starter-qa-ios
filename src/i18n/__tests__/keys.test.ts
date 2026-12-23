/**
 * Raw-key sweep: no screen may show `trace:s06.xxx` or an empty string.
 * - Every literal key `'<ns>:<key>'` in src/ + app/ (t('…'), `as '…'` casts, key tables) exists
 *   in src/i18n/en/<ns>.json (plural keys: `<key>_one` / `<key>_other`).
 * - Every key built from a variable (`t(\`browse:labels.level.${n}\`)`) is listed in DYNAMIC below with the full
 *   domain of the variable, and each expansion exists. A new template call that is not in DYNAMIC fails the test —
 *   add it with its domain.
 * - Values are non-empty strings; no key appears twice in one JSON object (JSON.parse would silently keep the last).
 * - Keys no code uses are reported with console.warn (not a failure: some are read through a computed key).
 * A t('key') without a namespace would read `common`; there is none today, and the scan below fails if one appears.
 */
import fs from 'fs';
import path from 'path';

import { MONTHS } from '../dates';
import { namespaces } from '../resources';

const ROOT = path.resolve(__dirname, '../../..');
const NS = namespaces as readonly string[];

/** Every `${…}` call site → the values its variable can take (from the domain constants where they exist). */
const DYNAMIC: Record<string, readonly (string | number)[]> = {
  // 'browse:labels.level.${}': LEVELS,
  'common:date.short.${}': MONTHS,
  'common:date.long.${}': MONTHS,
  'common:unit.shown.${}': ['cm', 'mm', 'range', 'size'],
  'common:unit.spoken.${}': ['cm', 'mm', 'range', 'size'],
};

// ---------------------------------------------------------------- sources

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (d.name === '__tests__' || d.name === 'testing' || d.name === 'node_modules') return [];
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.tsx?$/.test(d.name) && !/\.test\.tsx?$/.test(d.name) ? [p] : [];
  });
}

/** Source without comments (block comments and `//` comments that are not inside a URL like `file://`). */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\w])\/\/.*$/gm, '$1');

const SOURCES = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'app'))].map((p) => ({
  file: path.relative(ROOT, p).replace(/\\/g, '/'),
  src: stripComments(fs.readFileSync(p, 'utf8')),
}));

const nsAlt = NS.join('|');
const LITERAL = new RegExp(`['"](${nsAlt}):([A-Za-z0-9_.]+)['"]`, 'g');
const TEMPLATE = new RegExp('`(' + nsAlt + '):([^`]*\\$\\{[^`]*)`', 'g');

const literals = new Map<string, string[]>(); // 'ns:key' → files
const templates = new Map<string, string[]>(); // normalised 'ns:a.${}.b' → files
for (const { file, src } of SOURCES) {
  for (const m of src.matchAll(LITERAL)) {
    const k = `${m[1]}:${m[2]}`;
    literals.set(k, [...(literals.get(k) ?? []), file]);
  }
  for (const m of src.matchAll(TEMPLATE)) {
    const k = `${m[1]}:${m[2]!.replace(/\$\{[^}]*\}/g, '${}')}`;
    templates.set(k, [...(templates.get(k) ?? []), file]);
  }
}

// ---------------------------------------------------------------- dictionaries

type Tree = { [k: string]: string | Tree };
const RAW: Record<string, string> = Object.fromEntries(NS.map((ns) => [ns, fs.readFileSync(path.join(ROOT, 'src/i18n/en', `${ns}.json`), 'utf8')]));
const DICT: Record<string, Tree> = Object.fromEntries(NS.map((ns) => [ns, JSON.parse(RAW[ns]!) as Tree]));

function leaves(tree: Tree, prefix = ''): [string, unknown][] {
  return Object.entries(tree).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v as Tree, `${prefix}${k}.`) : [[`${prefix}${k}`, v] as [string, unknown]]));
}
const KEYS = new Map<string, unknown>(NS.flatMap((ns) => leaves(DICT[ns]!).map(([k, v]) => [`${ns}:${k}`, v] as [string, unknown])));

const PLURAL = ['_zero', '_one', '_two', '_few', '_many', '_other'];
/** A key resolves when it is a string leaf, or its plural forms exist. */
function resolves(k: string): boolean {
  const v = KEYS.get(k);
  if (typeof v === 'string') return true;
  return KEYS.has(`${k}_other`) && KEYS.has(`${k}_one`);
}
const stem = (k: string) => PLURAL.reduce((s, p) => (s.endsWith(p) ? s.slice(0, -p.length) : s), k);

/** Keys that occur twice inside the same JSON object (scanned on the raw text). */
function duplicateKeys(json: string): string[] {
  const dups: string[] = [];
  const stack: { keys: Set<string>; path: string; last?: string }[] = [];
  const re = /"((?:[^"\\]|\\.)*)"\s*(:)?|[{}[\]]/g;
  let m: RegExpExecArray | null;
  const arrays: boolean[] = [];
  while ((m = re.exec(json))) {
    const tok = m[0];
    if (tok === '{') {
      const parent = stack[stack.length - 1];
      stack.push({ keys: new Set(), path: parent?.last ? `${parent.path}${parent.last}.` : parent?.path ?? '' });
      arrays.push(false);
    } else if (tok === '}') {
      stack.pop();
      arrays.pop();
    } else if (tok === '[') arrays.push(true);
    else if (tok === ']') arrays.pop();
    else if (m[2] === ':') {
      const top = stack[stack.length - 1]!;
      if (top.keys.has(m[1]!)) dups.push(`${top.path}${m[1]}`);
      top.keys.add(m[1]!);
      top.last = m[1];
    }
  }
  return dups;
}

// ---------------------------------------------------------------- tests

describe('i18n keys (no raw key on screen)', () => {
  it('found the key uses in the sources (sanity)', () => {
    expect(literals.size).toBeGreaterThan(20);
  });

  it('every literal key exists in its namespace', () => {
    const missing = [...literals].filter(([k]) => !resolves(k)).map(([k, files]) => `${k}  (${[...new Set(files)].join(', ')})`);
    expect(missing).toEqual([]);
  });

  it('every key built from a variable is listed with its domain, and every expansion exists', () => {
    const unlisted = [...templates.keys()].filter((k) => !(k in DYNAMIC)).map((k) => `${k}  (${templates.get(k)!.join(', ')})`);
    expect(unlisted).toEqual([]);
    const missing: string[] = [];
    for (const [tpl, values] of Object.entries(DYNAMIC)) {
      expect([tpl, values.length > 0]).toEqual([tpl, true]);
      for (const v of values) {
        const k = tpl.replace('${}', String(v));
        if (!resolves(k)) missing.push(k);
      }
    }
    expect(missing).toEqual([]);
  });

  it('no t() call without a namespace (it would read common by accident)', () => {
    const bare = SOURCES.flatMap(({ file, src }) => [...src.matchAll(/\bt\(\s*['"`]([^'"`:]+)['"`]/g)].map((m) => `${file}: ${m[1]}`));
    expect(bare).toEqual([]);
  });

  it('every value is a non-empty string; no {{placeholder}} left unclosed', () => {
    const bad = [...KEYS].filter(([, v]) => typeof v !== 'string' || !v.trim() || /\{\{(?![^}]*\}\})/.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
  });

  it('no key twice in one JSON object', () => {
    const dups = NS.flatMap((ns) => duplicateKeys(RAW[ns]!).map((k) => `${ns}:${k}`));
    expect(dups).toEqual([]);
  });

  it('reports keys nothing uses (warning only)', () => {
    const used = new Set<string>([...literals.keys()]);
    for (const [tpl, values] of Object.entries(DYNAMIC)) for (const v of values) used.add(tpl.replace('${}', String(v)));
    // Keys read through a computed prefix that is not a template (none today) would show here too.
    const unused = [...KEYS.keys()].filter((k) => !used.has(k) && !used.has(stem(k)));
    if (unused.length) console.warn(`[i18n] ${unused.length} key(s) not used by any code:\n  ${unused.join('\n  ')}`);
    expect(Array.isArray(unused)).toBe(true);
  });
});
