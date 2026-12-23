/**
 * tokens.gen.ts = design/chibisketch-v1/tokens.json (what Phương saw), colours readable, fonts wired to real files.
 * design/ is not in the public iOS snapshot: the comparison is skipped there.
 */
import fs from 'fs';
import path from 'path';

import { contrastRatio } from '../contrast';
import { FONT_FAMILY, LINE_COLORS, dangerGround, fixed, levelColor, lineColorHex, palettes, radius, shadows, size, space, type } from '../tokens';

const ROOT = path.resolve(__dirname, '../../..');
const JSON_FILE = path.join(ROOT, 'design/chibisketch-v1/tokens.json');
const camel = (n: string) => n.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

(fs.existsSync(JSON_FILE) ? describe : describe.skip)('tokens.gen.ts follows tokens.json (else: node assets/build/tokens.mjs)', () => {
  const raw = fs.existsSync(JSON_FILE) ? JSON.parse(fs.readFileSync(JSON_FILE, 'utf8')) : null;
  type Tok = { name: string; value: string | { light: string; dark: string } };
  const at = (v: Tok['value'], s: 'light' | 'dark') => (typeof v === 'string' ? v : v[s]);

  it('every colour, both themes, none missing or left over', () => {
    for (const s of ['light', 'dark'] as const) {
      expect(palettes[s]).toEqual(Object.fromEntries((raw.color.tokens as Tok[]).map((t) => [camel(t.name), at(t.value, s)])));
      expect(shadows[s]).toEqual(Object.fromEntries((raw.shadow.tokens as Tok[]).map((t) => [camel(t.name.replace('shadow-', '')), at(t.value, s)])));
    }
  });

  it('space, radius, size', () => {
    const table = (list: { name: string; value: string }[], prefix: string) => Object.fromEntries(list.map((t) => [camel(t.name.slice(prefix.length)), parseFloat(t.value)]));
    expect(space).toEqual(table(raw.spacing.tokens, 'space-'));
    expect(radius).toEqual(table(raw.radius.tokens, 'radius-'));
    expect(size).toEqual(table(raw.size.tokens, ''));
  });

  it('type scale: size, line height, family and weight', () => {
    const weight = { 'MPLUSRounded1c-Bold': 700, 'MPLUSRounded1c-ExtraBold': 800, 'NunitoSans-Regular': 400, 'NunitoSans-SemiBold': 600, 'NunitoSans-Bold': 700, 'NunitoSans-ExtraBold': 800 } as Record<string, number>;
    const styles = raw.type.groups.flatMap((g: { family: string; styles: { name: string; fontSize: string; lineHeight: string; fontWeight: number }[] }) => g.styles.map((s) => ({ ...s, family: g.family })));
    expect(Object.keys(type)).toHaveLength(styles.length);
    for (const s of styles) {
      const own = type[camel(s.name) as keyof typeof type];
      expect([s.name, own.fontSize, own.lineHeight, weight[own.fontFamily]]).toEqual([s.name, parseFloat(s.fontSize), parseFloat(s.lineHeight), s.fontWeight]);
      expect([s.name, own.fontFamily.startsWith('MPLUS')]).toEqual([s.name, s.family === 'display']);
    }
  });
});

describe('colours', () => {
  it('overlay lines and level colours', () => {
    expect(LINE_COLORS.map(lineColorHex)).toEqual(['#1A1A2E', '#FFFFFF', '#FF4F9A', '#2F6BFF']);
    expect(([1, 2, 3, 4, 5] as const).map(levelColor)).toEqual(['level1', 'level2', 'level3', 'level4', 'level5']);
    expect(fixed.glass).toBe('rgba(0,0,0,0.4)');
  });

  it.each(['light', 'dark'] as const)('text reaches 4.5:1 (%s)', (s) => {
    const c = palettes[s];
    const pairs: [keyof typeof c, keyof typeof c][] = [
      ['ink', 'bg'],
      ['ink', 'surface'],
      ['ink', 'surfaceSunken'],
      ['inkMuted', 'bg'],
      ['inkMuted', 'surface'],
      ['inkMuted', 'surfaceSunken'],
      ['onPrimary', 'primary'],
      ['onPrimary', 'accent'],
      ['onPrimary', 'warning'],
      ['primaryInk', 'bg'],
      ['primaryInk', 'surface'],
      ['primaryInk', 'primarySoft'],
      ['secondaryInk', 'secondarySoft'],
      ['ink', 'secondarySoft'],
      ['accentInk', 'bg'],
      ['accentInk', 'accentSoft'],
      ['dangerInk', 'bg'],
      ['dangerInk', 'surface'],
      ['dangerInk', 'dangerSoft'],
      ['paperInk', 'paper'],
      ['bg', 'ink'],
    ];
    const low = pairs.filter(([fg, bg]) => contrastRatio(c[fg], c[bg]) < 4.5).map(([fg, bg]) => `${fg} on ${bg} ${contrastRatio(c[fg], c[bg]).toFixed(2)}`);
    expect(low).toEqual([]);
    // Control borders (WCAG 1.4.11).
    expect(contrastRatio(c.lineStrong, c.surface)).toBeGreaterThanOrEqual(3);
  });

  it('the red button: white label on dangerInk in light (danger gives only 3.9), ink on danger in dark', () => {
    for (const scheme of ['light', 'dark'] as const) expect(contrastRatio(palettes[scheme].onDanger, dangerGround(scheme))).toBeGreaterThanOrEqual(4.5);
    expect(dangerGround('light')).toBe('#C42F35');
  });
});

describe('fonts', () => {
  it('every family is a file in assets/fonts with that PostScript name, embedded by app.json, with its licence', () => {
    const files = new Set(fs.readdirSync(path.join(ROOT, 'assets/fonts')));
    const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
    const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-font');
    for (const fam of Object.values(FONT_FAMILY)) {
      expect(files.has(`${fam}.ttf`)).toBe(true);
      expect(plugin[1].fonts).toContain(`./assets/fonts/${fam}.ttf`);
      const bytes = fs.readFileSync(path.join(ROOT, 'assets/fonts', `${fam}.ttf`));
      expect(bytes.includes(Buffer.from(fam, 'utf16le').swap16())).toBe(true);
    }
    expect(files.has('MPLUSRounded1c-OFL.txt') && files.has('NunitoSans-OFL.txt')).toBe(true);
  });
});
