import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { parseId, routes, withQuery } from '../routes';

const app = join(__dirname, '..', '..', 'app');

/** expo-router file for a path: tabs live in app/(tabs), dynamic segments are [param] files. */
function routeFile(href: string): string | null {
  const path = href.split('?')[0]!.replace(/^\//, '');
  if (path === '') return join(app, '(tabs)', 'index.tsx');
  const parts = path.split('/');
  const candidates = [
    join(app, '(tabs)', `${path}.tsx`),
    join(app, `${path}.tsx`),
    join(app, path, 'index.tsx'),
    // last segment dynamic: app/<dir>/[x].tsx
    ...(parts.length > 1 ? [join(app, ...parts.slice(0, -1))] : []),
  ];
  for (const c of candidates) {
    if (c.endsWith('.tsx')) {
      if (existsSync(c)) return c;
    } else if (existsSync(c)) {
      const dyn = readdirSync(c).find((f) => /^\[[a-z]+\]\.tsx$/i.test(f));
      if (dyn) return join(c, dyn);
    }
  }
  return null;
}

describe('routes', () => {
  // STARTER: one sample per builder — a builder without a screen file fails here.
  const samples: Record<keyof typeof routes, string> = {
    home: routes.home() as string,
    settings: routes.settings() as string,
    onboarding: routes.onboarding() as string,
    newNote: routes.newNote() as string,
    note: routes.note(7) as string,
    backup: routes.backup() as string,
    about: routes.about() as string,
    deleteAll: routes.deleteAll() as string,
    exportNotes: routes.exportNotes() as string,
    devRoutes: routes.devRoutes() as string,
  };

  it.each(Object.entries(samples))('%s → %s has a screen file under app/', (_name, href) => {
    expect(routeFile(href)).not.toBeNull();
  });

  it('every screen file is registered in the root stack or the tabs, and nothing else is', () => {
    const names = (file: string) => [...readFileSync(file, 'utf8').matchAll(/<(?:Stack|Tabs)\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]!);
    const screens = (dir: string, prefix = ''): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
        if (d.isDirectory()) return d.name === '(tabs)' ? ['(tabs)'] : screens(join(dir, d.name), `${prefix}${d.name}/`);
        return /^(_layout|\+)/.test(d.name) ? [] : [`${prefix}${d.name.replace(/\.tsx$/, '')}`];
      });
    expect(names(join(app, '..', 'src', 'navigation', 'RootStack.tsx')).sort()).toEqual(screens(app).sort());
    expect(names(join(app, '(tabs)', '_layout.tsx')).sort()).toEqual(screens(join(app, '(tabs)')).sort());
  });

  it('encodes query values', () => {
    expect(withQuery('/x', { photo: 'file:///data/x.jpg', n: 2, off: undefined })).toBe('/x?photo=file%3A%2F%2F%2Fdata%2Fx.jpg&n=2');
    expect(withQuery('/x')).toBe('/x');
    expect(routes.note('a b')).toBe('/note/a%20b');
  });

  it('parses params', () => {
    expect(parseId('12')).toBe(12);
    expect(parseId(['5'])).toBe(5);
    for (const bad of [undefined, '', '0', '-1', '1.5', 'new', '99999999999999999999']) expect(parseId(bad)).toBeNull();
  });
});
