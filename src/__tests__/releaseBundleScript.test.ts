/** @jest-environment node */
/**
 * The store bundle gate must actually say no, and what it looks for must really be there. Runs
 * scripts/check-release-bundle.mjs on small stand-in bundles; the real bundles are made by `npm run check:release:bundle`
 * (about 2 minutes, not in `npm test`).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'check-release-bundle.mjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- plain CommonJS next to metro.config.js
const dev = require('../../metro.dev-code') as { DEV_CODE: string[]; isStoreBundle: (env: Record<string, string | undefined>) => boolean; devCodeBlockList: (root: string) => RegExp[] };

const script = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
const { markers, app } = JSON.parse(script('--markers').stdout) as { markers: Record<string, string>; app: string };

const check = (kind: 'clean' | 'qa', text: string | Buffer) => {
  const dir = mkdtempSync(join(tmpdir(), 'starter-bundle-'));
  try {
    const file = join(dir, 'index.android.bundle');
    writeFileSync(file, text);
    return script(kind, '--file', file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const all = Object.values(markers);

describe('check-release-bundle.mjs', () => {
  it('clean: passes a bundle without dev code', () => {
    const r = check('clean', `x("${app}")`);
    expect([r.status, r.stderr]).toEqual([0, '']);
  });

  it.each(Object.entries(markers))('clean: fails when only %s got in, and names it', (src, marker) => {
    const r = check('clean', `x("${app}");y("${marker}")`);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(src);
  });

  it('clean: finds a marker between binary bytes (Hermes file of a built app)', () => {
    const r = check('clean', Buffer.concat([Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xff, 0x00]), Buffer.from(app), Buffer.from([0x00, 0x80]), Buffer.from(all[0]!), Buffer.from([0xfe])]));
    expect(r.status).toBe(1);
  });

  it('clean and qa: an empty or foreign file is not a pass', () => {
    expect(check('clean', '').status).toBe(1);
    expect(check('qa', all.join('|')).status).toBe(1);
  });

  it('qa: passes with every dev file, fails when one is missing', () => {
    expect(check('qa', [app, ...all].join('|')).status).toBe(0);
    const r = check('qa', [app, ...all.slice(1)].join('|'));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(Object.keys(markers)[0]);
  });

  it('wrong arguments or an unreadable file: exit 2, never a pass', () => {
    for (const a of [['store'], ['clean', '--platform', 'web'], ['--file', 'x'], ['clean', '--file', join(ROOT, 'no-such.bundle')], ['clean', '--fast']]) expect([a, script(...a).status]).toEqual([a, 2]);
  });
});

describe('markers', () => {
  const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
  const tree = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

  it('every file of app/dev and src/ui/dev has one (a new dev screen needs a marker)', () => {
    expect(Object.keys(markers)).toEqual(expect.arrayContaining([...tree('app/dev'), ...tree('src/ui/dev')]));
  });

  it('each is in its own file, ASCII, and in no other app file', () => {
    const others = [...tree('app'), ...tree('src')].filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
    for (const [src, marker] of Object.entries(markers)) {
      expect(marker).toMatch(/^[\x20-\x7e]+$/);
      expect([marker, others.filter((f) => read(f).includes(marker))]).toEqual([marker, [src]]);
    }
  });
});

describe('metro.dev-code.js', () => {
  it('hides dev code in production only, and not from a QA build', () => {
    expect(dev.isStoreBundle({ NODE_ENV: 'production' })).toBe(true);
    expect(dev.isStoreBundle({ NODE_ENV: 'production', EXPO_PUBLIC_DEV_BENCH: '0' })).toBe(true);
    expect(dev.isStoreBundle({ NODE_ENV: 'production', EXPO_PUBLIC_DEV_BENCH: '1' })).toBe(false);
    expect(dev.isStoreBundle({ NODE_ENV: 'development' })).toBe(false);
  });

  it.each([
    ['D:\\Mobile App\\apps\\A003-wt\\3a', '\\'],
    ['/Users/runner/work/A003-qa-ios', '/'],
  ])('matches the dev folders of the project and nothing else (%s)', (root, sep) => {
    // path.resolve() of a foreign path is not itself on this machine: compare with what the config sees there.
    const list = dev.devCodeBlockList(root);
    const base = process.platform === 'win32' && root.startsWith('/') ? `${process.cwd().slice(0, 2)}${root.replaceAll('/', '\\')}` : root;
    if (process.platform !== 'win32' && sep === '\\') return;
    const blocked = (p: string) => list.some((r) => r.test(`${base}${sep}${p.replaceAll('/', sep)}`));
    for (const p of ['app/dev/index.tsx', 'app/dev/deep/x.tsx', 'src/ui/dev/Gallery.tsx', 'src/sample/load.ts', 'src/overlay/testing/fixtures.ts', 'src/db/services/testing/fakes.ts']) expect([p, blocked(p)]).toEqual([p, true]);
    for (const p of ['app/index.tsx', 'app/(tabs)/index.tsx', 'app/device/x.tsx', 'src/navigation/devRoutes.ts', 'src/diag/devLog.ts', 'src/ui/devices.ts', 'src/ui/Card.tsx', 'node_modules/lib/app/dev/x.js', 'node_modules/lib/src/testing/x.js', 'assets/patterns/cat-01.json'])
      expect([p, blocked(p)]).toEqual([p, false]);
  });
});
