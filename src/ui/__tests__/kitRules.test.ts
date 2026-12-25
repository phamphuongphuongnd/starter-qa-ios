import fs from 'fs';
import path from 'path';

import { ICON_NAMES, iconPaths } from '../icons/Icon';
import { TOUCH_MIN } from '../touch';

/** Source guards on the UI kit (rules that rendering in Jest can't see). */
const UI = path.resolve(__dirname, '..');
const ROOT = path.resolve(UI, '../..');
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (d.name === '__tests__') return [];
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.tsx?$/.test(d.name) ? [p] : [];
  });
}
const files = walk(UI).map((p) => ({ f: path.relative(UI, p).replace(/\\/g, '/'), src: fs.readFileSync(p, 'utf8') }));

describe('UI kit rules', () => {
  it('touch minimum is 48 dp and no pressable cheats with hitSlop (A008 B-75)', () => {
    expect(TOUCH_MIN).toBe(48);
    expect(files.filter(({ src }) => /hitSlop=/.test(src)).map(({ f }) => f)).toEqual([]);
  });

  it('a Txt inside a Txt says where it stops growing, in the screens too (it does not take over the limit around it)', () => {
    const nested = /<Txt\b(?:(?!<\/?Txt\b|\/>)[\s\S])*?<Txt\b((?:(?!<\/Txt>)[\s\S])*)/g;
    const all = [path.join(ROOT, 'src'), path.join(ROOT, 'app')].flatMap(walk).filter((p) => p.endsWith('.tsx'));
    const found = all.flatMap((p) => [...fs.readFileSync(p, 'utf8').matchAll(nested)].map((m) => ({ p: path.relative(ROOT, p).replace(/\\/g, '/'), tag: m[1]! })));
    expect(found.filter(({ tag }) => !tag.includes('maxFontSizeMultiplier=')).map(({ p }) => p)).toEqual([]);
  });

  it('never touches the database (screens pass data in)', () => {
    expect(files.filter(({ src }) => /from '@\/db|from '@\/services/.test(src)).map(({ f }) => f)).toEqual([]);
  });

  it('no hard-coded colours or font file names: everything from tokens (drawings generated from the mockup excepted)', () => {
    const own = files.filter(({ f }) => !f.endsWith('.gen.ts') && !f.endsWith('.gen.tsx'));
    // rgba() only inside a shadow string (black at low strength, the same in both themes).
    const hex = own.filter(({ src }) => /['"`]#[0-9a-fA-F]{3,8}['"`]/.test(src) || src.split('\n').some((l) => /rgba?\(/.test(l) && !/[sS]hadow/.test(l))).map(({ f }) => f);
    expect(hex).toEqual([]);
    const fonts = own.filter(({ src }) => /['"](MPLUS|NunitoSans)/.test(src)).map(({ f }) => f);
    expect(fonts).toEqual([]);
  });

  const BUNDLE = path.join(ROOT, 'design/chibisketch-v1/components/bundle.js');
  (fs.existsSync(BUNDLE) ? it : it.skip)('icon set = every icon of the mockup, same names (else: node assets/build/art.mjs)', () => {
    const bundle = fs.readFileSync(BUNDLE, 'utf8');
    const block = /var IC = \{([\s\S]*?)\n {2}\};/.exec(bundle)![1]!;
    expect([...ICON_NAMES]).toEqual([...block.matchAll(/^ {4}([a-z]+):/gm)].map((m) => m[1]));
  });

  it('every icon has paths, and each path starts with an absolute move (merged strokes)', () => {
    expect(ICON_NAMES.filter((n) => !iconPaths(n)?.length || iconPaths(n).some((p) => !p.d.startsWith('M')))).toEqual([]);
  });

  it('every Modal of the kit reports onShow and has <OverlayTop /> as its first child (App lock stays on top: B-LK-01 Android, B-LK-03 iOS)', () => {
    const modals = files.flatMap(({ f, src }) => [...src.matchAll(/<Modal\b([^>]*)>\s*(?:<GestureHandlerRootView[^>]*>\s*)?(<\w+)/g)].map((m) => ({ f, props: m[1]!, first: m[2]! })));
    expect(modals.length).toBeGreaterThanOrEqual(3);
    expect(modals.filter((m) => !m.props.includes('onShow={overlayShown}') || m.first !== '<OverlayTop').map(({ f }) => f)).toEqual([]);
    // none missed by the pattern above (a Modal tag opens a line)
    expect(files.reduce((n, { src }) => n + (src.match(/^\s*<Modal\b/gm) ?? []).length, 0)).toBe(modals.length);
  });

  it('every pressable in the kit has an accessibility role', () => {
    const missing = files.filter(({ src }) => {
      const pressables = src.match(/<Pressable\b[^>]*?(?=\n\s*style=|>)/gs) ?? [];
      return src.includes('<Pressable') && !/accessibilityRole=|accessible=\{false\}/.test(src) && pressables.length > 0;
    });
    expect(missing.map(({ f }) => f)).toEqual([]);
  });
});

describe('Android drops round corners when a ground is added to a mounted view', () => {
  it('no `on && { backgroundColor }` on a rounded view: draw the ground as a child that mounts with it', () => {
    // Pressed states of square rows are fine (List, Menu).
    const hits = files.flatMap(({ f, src }) => src.split('\n').filter((l) => /&& \{ backgroundColor/.test(l) && !/pressed && \{ backgroundColor/.test(l)).map(() => f));
    expect(hits).toEqual([]);
  });
});
