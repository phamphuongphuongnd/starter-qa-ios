/**
 * Writes src/theme/tokens.gen.ts from design/chibisketch-v1/tokens.json (never typed in by hand).
 *
 *     node assets/build/tokens.mjs
 *
 * A generated file, not an import of the JSON: design/ is not in the snapshot the iOS build runs on, and the JSON's
 * usage texts do not belong in the bundle. src/theme/__tests__/tokens.test.ts fails when the two differ.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const raw = JSON.parse(readFileSync(join(ROOT, 'design/chibisketch-v1/tokens.json'), 'utf8'));
const camel = (n) => n.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const px = (v) => parseFloat(v);
const q = (v) => `'${v}'`;
const pick = (v, theme) => (typeof v === 'string' ? v : v[theme]);

/** PostScript name of the static file for a family + weight (assets/build/fonts.py). */
const FONT = {
  display: { 700: 'MPLUSRounded1c-Bold', 800: 'MPLUSRounded1c-ExtraBold' },
  body: { 400: 'NunitoSans-Regular', 600: 'NunitoSans-SemiBold', 700: 'NunitoSans-Bold', 800: 'NunitoSans-ExtraBold' },
};

const colors = (theme) => raw.color.tokens.map((t) => `    ${camel(t.name)}: ${q(pick(t.value, theme))},`).join('\n');
const types = raw.type.groups
  .flatMap((g) =>
    g.styles.map((s) => {
      const size = px(s.fontSize);
      const em = s.letterSpacing ? parseFloat(s.letterSpacing) : 0;
      const ls = em ? `, letterSpacing: ${Math.round(em * size * 100) / 100}` : '';
      const family = FONT[g.family][s.fontWeight];
      if (!family) throw new Error(`no font file for ${g.family} ${s.fontWeight}`);
      return `  ${camel(s.name)}: { fontFamily: ${q(family)}, fontSize: ${size}, lineHeight: ${px(s.lineHeight)}${ls} },`;
    }),
  )
  .join('\n');
const scale = (list, prefix) => list.map((t) => `  ${/^\d/.test(t.name.slice(prefix.length)) ? t.name.slice(prefix.length) : camel(t.name.slice(prefix.length))}: ${px(t.value)},`).join('\n');
const shadows = (theme) => raw.shadow.tokens.map((t) => `    ${camel(t.name.replace('shadow-', ''))}: ${q(pick(t.value, theme))},`).join('\n');

const out = `/** GENERATED from design/chibisketch-v1/tokens.json by assets/build/tokens.mjs — do not edit. */
export const palettes = {
  light: {
${colors('light')}
  },
  dark: {
${colors('dark')}
  },
} as const;

export const type = {
${types}
} as const;

export const space = {
${scale(raw.spacing.tokens, 'space-')}
} as const;

export const radius = {
${scale(raw.radius.tokens, 'radius-')}
} as const;

export const size = {
${scale(raw.size.tokens, '')}
} as const;

export const shadows = {
  light: {
${shadows('light')}
  },
  dark: {
${shadows('dark')}
  },
} as const;
`;
writeFileSync(join(ROOT, 'src/theme/tokens.gen.ts'), out);
console.log('src/theme/tokens.gen.ts written');
