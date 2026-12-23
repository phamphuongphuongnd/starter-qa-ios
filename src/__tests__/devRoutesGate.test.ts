/** @jest-environment node */
/**
 * Dev / QA routes (app/dev/*): not in a store bundle at all (metro.dev-code.js, releaseBundleScript.test.ts). Second lock,
 * for a production bundle made without that config: each default export redirects unless `__DEV__`, or a QA build inlined
 * EXPO_PUBLIC_DEV_BENCH=1 (only .github/workflows/qa-ios.yml sets it — never a release / store build).
 */
import { readdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const GATES = [/^__DEV__$/, /^__DEV__ \|\| process\.env\.EXPO_PUBLIC_DEV_BENCH === '1'$/];

describe('app/dev routes are closed in a store build', () => {
  const files = readdirSync(join(ROOT, 'app', 'dev')).filter((f) => /\.tsx?$/.test(f));

  it('there are dev routes to check (a new one is checked by itself)', () => {
    expect(files).toEqual(expect.arrayContaining(['index.tsx']));
  });

  it.each(files)('%s: the default export redirects first unless the dev / QA flag is on', (f) => {
    const src = read(`app/dev/${f}`).replace(/\r\n/g, '\n');
    const body = src.match(/export default function \w+\([^)]*\)[^{]*\{\n([\s\S]*?)\n\}/)?.[1];
    expect(body).toBeDefined();
    const first = body!.trim().split('\n')[0]!;
    const m = first.match(/^if \(!(\w+)\) return <Redirect href=\{?[^>]+\}? \/>;$/);
    expect(m).not.toBeNull();
    const flag = m![1]!;
    const value = flag === '__DEV__' ? '__DEV__' : src.match(new RegExp(`^const ${flag} = (.+);$`, 'm'))?.[1];
    expect(GATES.some((g) => g.test(value ?? ''))).toBe(true);
  });

  it('every dev route is named in RootStack, only for dev / QA builds', () => {
    const stack = read('src/navigation/RootStack.tsx');
    const from = stack.indexOf('const DEV_SCREENS = [');
    const list = stack.slice(from, stack.indexOf('];', from));
    for (const f of files) expect(list).toContain(`name="dev/${f.replace(/\.tsx?$/, '')}"`);
    expect(stack.match(/name="dev\//g)).toHaveLength(files.length);
    expect(stack).toContain('{DEV_ROUTES ? DEV_SCREENS : []}');
  });

  it('only the QA iOS workflow turns EXPO_PUBLIC_DEV_BENCH on', () => {
    const candidates = [
      ...readdirSync(join(ROOT, '.github', 'workflows')).map((f) => `.github/workflows/${f}`),
      'app.json',
      'eas.json',
      'package.json',
      '.env',
      '.env.production',
    ].filter((p) => existsSync(join(ROOT, p)));
    const setting = candidates.filter((p) => /EXPO_PUBLIC_DEV_BENCH\s*[:=]/.test(read(p)));
    expect(setting).toEqual(['.github/workflows/qa-ios.yml']);
  });
});
