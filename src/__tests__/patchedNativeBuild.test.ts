/**
 * A patch to a package's Android code only reaches the APK when Gradle compiles that package. Some Expo packages ship a
 * prebuilt AAR (`node_modules/<pkg>/local-maven-repo`) that autolinking uses instead — the patch is then silently left
 * out (B-EX-01: the expo-print fix was missing from starter-blocks2-qa.apk). Such a package must be listed in package.json
 * `expo.autolinking.android.buildFromSource`.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  expo?: { autolinking?: { android?: { buildFromSource?: string[] }; buildFromSource?: string[] } };
};
const fromSource = [...(pkg.expo?.autolinking?.buildFromSource ?? []), ...(pkg.expo?.autolinking?.android?.buildFromSource ?? [])];

/** `expo-print+58.0.9.patch` → `expo-print`; `@scope+name+1.0.0.patch` → `@scope/name`. */
const packageOf = (file: string) => {
  const parts = file.replace(/\.patch$/, '').split('+');
  parts.pop();
  return parts.join('/');
};

const patches = readdirSync(join(ROOT, 'patches')).filter((f) => f.endsWith('.patch'));
const androidPatches = patches.filter((f) => /^diff --git a\/node_modules\/\S+\/android\//m.test(readFileSync(join(ROOT, 'patches', f), 'utf8')));

describe('patched native code is compiled', () => {
  it('finds the patches (sanity)', () => {
    expect(androidPatches.map(packageOf)).toContain('expo-print');
  });

  it.each(androidPatches.map((f) => [packageOf(f)]))('%s: no prebuilt AAR, or listed in expo.autolinking.android.buildFromSource', (name) => {
    const prebuilt = existsSync(join(ROOT, 'node_modules', name, 'local-maven-repo'));
    if (prebuilt) expect(fromSource.some((p) => new RegExp(`^${p}$`).test(name))).toBe(true);
  });

  it('expo-print is built from source while its patch exists', () => {
    if (patches.some((f) => f.startsWith('expo-print+'))) expect(fromSource).toContain('expo-print');
  });
});
