/** @jest-environment node */
/**
 * scripts/rename-app.mjs on a copy of the starter (node_modules / android / ios / .git left out), in a temp folder:
 * wrong arguments are refused with nothing written, --dry-run writes nothing, a real run leaves no "starter" name behind
 * (ALLOWED below) and every JSON file still parses, a second run changes nothing. A renamed app has this file too:
 * it skips itself there (package.json name is no longer "starter"). The new app's own `npx jest` + `npx tsc` were run
 * by hand on such a copy (2026-12-23, a node_modules junction).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const IS_STARTER = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name === 'starter';
const SELF = ['scripts/rename-app.mjs', 'src/__tests__/renameApp.test.ts'];
/** What may still say starter after a rename: the "STARTER:" guide comments (upper case, not matched below), the path
 *  the code came from, and this tool + its test (never rewritten). */
const ALLOWED = [/playbook[\\/]starter/g];
const OLD = /starter|Starter|STRBAK/;

const NEW = { name: 'Habit Log', slug: 'habitlog', id: 'com.mandaglobalvn.habits', magic: 'HABBAK' };
const ARGS = ['--name', NEW.name, '--slug', NEW.slug, '--id', NEW.id, '--magic', NEW.magic];

let dir = '';
/** The copy lives in a temp folder, not under apps/: --from says where the starter is (only its files are renamed). */
const run = (...args: string[]) =>
  spawnSync(process.execPath, [join(dir, 'scripts', 'rename-app.mjs'), ...args, ...(args.includes('--from') ? [] : ['--from', ROOT])], { encoding: 'utf8' });
const read = (rel: string) => readFileSync(join(dir, rel), 'utf8');
const json = <T = Record<string, unknown>>(rel: string) => JSON.parse(read(rel)) as T;

const files = (): string[] => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
};
/** rel path → sha1 of the bytes: the whole tree, to prove a run wrote nothing. */
const snapshot = () => Object.fromEntries(files().map((f) => [f, createHash('sha1').update(readFileSync(join(dir, f))).digest('hex')]));
const isText = (rel: string) => !readFileSync(join(dir, rel)).includes(0);

(IS_STARTER ? describe : describe.skip)('scripts/rename-app.mjs', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'rename-app-'));
    const skip = new Set(['node_modules', 'android', 'ios', '.git', 'dist', 'coverage', '.expo', '.metro-cache']); // never rewritten by the script
    // Junctions (modules/*/android/build → C:\gradle-out after scripts/link-build-dirs.ps1) are never copied: the script
    // does not follow them, and a copy must not reach the build folders on C:.
    cpSync(ROOT, dir, { recursive: true, filter: (src) => !skip.has(relative(ROOT, src).split(sep)[0]!) && !lstatSync(src).isSymbolicLink() });
  }, 60000);
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  describe('refuses wrong arguments and writes nothing', () => {
    const cases: [string, string[]][] = [
      ['slug with a dash', ['--slug', 'habit-log']],
      ['slug with capitals', ['--slug', 'HabitLog']],
      ['slug starting with a digit', ['--slug', '1habit']],
      ['id with two parts', ['--id', 'com.habitlog']],
      ['id with capitals', ['--id', 'com.Mandaglobalvn.habitlog']],
      ['id that is no package', ['--id', 'habitlog']],
      ['id with a Kotlin keyword', ['--id', 'com.mandaglobalvn.package']],
      ['magic of 5 letters', ['--magic', 'HABBA']],
      ['magic of 7 letters', ['--magic', 'HABBAKK']],
      ['magic in lower case', ['--magic', 'habbak']],
      ['magic with a digit', ['--magic', 'HABBA1']],
      ['the starter magic again', ['--magic', 'STRBAK']],
      ['a name with a quote', ['--name', "Mom's Log"]],
      ['a slug that still says starter', ['--slug', 'starterkit']],
      ['a name with no letter to make a code name from', ['--name', '2048']],
    ];
    const withArg = (over: string[]) => {
      const args = [...ARGS];
      for (let i = 0; i < over.length; i += 2) args[args.indexOf(over[i]!) + 1] = over[i + 1]!;
      return args;
    };
    let before: Record<string, string>;
    beforeAll(() => {
      before = snapshot();
    });

    it.each(cases)('%s', (_, over) => {
      const r = run(...withArg(over));
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(over[0]!.slice(2) === 'name' && over[1] === '2048' ? '--pascal' : over[0]!);
    });

    it('a missing argument, an unknown one', () => {
      expect(run(...ARGS.slice(0, 6)).status).toBe(2);
      expect(run(...ARGS, '--force').status).toBe(2);
      expect(run(...ARGS, '--name').status).toBe(2);
    });

    it('wrote nothing', () => {
      expect(snapshot()).toEqual(before);
    });
  });

  it('--dry-run lists the files and places and writes nothing', () => {
    const before = snapshot();
    const r = run(...ARGS, '--dry-run');
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(r.stdout).toMatch(/^\s+\d+ {2}app\.json$/m);
    expect(r.stdout).toContain('modules/starter-crypto/index.ts  →  modules/habitlog-crypto/index.ts');
    expect(r.stdout).toContain('com/mandaglobalvn/starter/crypto/StarterCryptoModule.kt  →  modules/habitlog-crypto/android/src/main/java/com/mandaglobalvn/habits/crypto/HabitLogCryptoModule.kt');
    expect(r.stdout).toMatch(/^would change: \d+ files, \d+ places, \d+ moved/m);
    expect(snapshot()).toEqual(before);
  });

  it('--pascal: a code name from an accented name, or given', () => {
    expect(run(...ARGS, '--name', 'Sổ Chi Tiêu', '--dry-run').stdout).toContain('SoChiTieuCryptoModule.kt');
    expect(run(...ARGS, '--pascal', 'Habits', '--dry-run').stdout).toContain('HabitsCryptoModule.kt');
    expect(run(...ARGS, '--pascal', 'habits', '--dry-run').status).toBe(2);
  });

  describe('a real run', () => {
    let out: ReturnType<typeof run>;
    const OWN = 'APP.md'; // the app's own note, written before the copy (A011: "close the starter" became "close <the new app's short name>")
    const OWN_TEXT = '# Notes\nCopied from the starter on 23/12; close the starter lane. STARTER: keep.\n';
    beforeAll(() => {
      writeFileSync(join(dir, OWN), OWN_TEXT);
      out = run(...ARGS);
    });

    it("A011: only the starter's files are renamed — the app's own note keeps its words", () => {
      expect(readFileSync(join(dir, OWN), 'utf8')).toBe(OWN_TEXT);
    });

    it('A011: "STARTERBACKUP" (capitals) is renamed too', () => {
      const t = readFileSync(join(dir, 'src/backup/__tests__/iosFolder.test.ts'), 'utf8');
      expect(t).not.toContain('STARTERBACKUP');
      expect(t).toContain(`${NEW.slug.toUpperCase()}BACKUP`);
    });

    it('succeeds', () => {
      expect([out.status, out.stderr]).toEqual([0, '']);
      expect(out.stdout).toMatch(/^changed: \d+ files/m);
    });

    it('app.json, package.json, package-lock.json', () => {
      const app = json<{ expo: { name: string; slug: string; scheme: string; ios: { bundleIdentifier: string }; android: { package: string }; plugins: unknown[] } }>('app.json').expo;
      expect([app.name, app.slug, app.scheme, app.ios.bundleIdentifier, app.android.package]).toEqual([NEW.name, NEW.slug, NEW.slug, NEW.id, NEW.id]);
      const store = app.plugins.find((p) => Array.isArray(p) && p[0] === './plugins/withIosStorePlist') as [string, { purposeStrings: Record<string, string> }];
      for (const s of Object.values(store[1].purposeStrings)) expect(s.startsWith('Habit Log does not')).toBe(true);
      expect(json('package.json').name).toBe(NEW.slug);
      const lock = json<{ name: string; packages: Record<string, { name?: string }> }>('package-lock.json');
      expect([lock.name, lock.packages['']!.name]).toEqual([NEW.slug, NEW.slug]);
    });

    it('the backup names, the DB file, the background task', () => {
      expect(read('src/backup/format.ts')).toContain("MAGIC = utf8ToBytes('HABBAK')");
      expect(read('src/backup/format.ts')).toContain("utf8ToBytes('habitlog-key-check')");
      expect(read('src/backup/stream.ts')).toContain("APP_ID = 'habitlog'");
      expect(read('src/backup/service.ts')).toContain("BACKUP_EXTENSION = 'habitlogbackup'");
      expect(read('src/backup/service.ts')).toContain("BACKUP_BASENAME = 'HabitLog-backup'");
      expect(read('src/backup/backgroundTask.ts')).toContain("BACKUP_TASK = 'habitlog-weekly-backup'");
      expect(read('src/db/client.ts')).toContain("DB_NAME = 'habitlog.db'");
    });

    it('the shown name in the texts', () => {
      expect(json<{ appName: string }>('src/i18n/en/common.json').appName).toBe(NEW.name);
      expect(read('src/i18n/en/settings.json')).toContain("This file isn't a Habit Log backup");
    });

    it('the native modules: folder, files, names, Kotlin packages', () => {
      expect(existsSync(join(dir, 'modules', 'starter-crypto'))).toBe(false);
      const kt = 'modules/habitlog-crypto/android/src/main/java/com/mandaglobalvn/habits/crypto/HabitLogCryptoModule.kt';
      expect(read(kt)).toMatch(/^package com\.mandaglobalvn\.habits\.crypto$/m);
      expect(read(kt)).toContain('Name("HabitLogCrypto")');
      expect(read('modules/habitlog-crypto/ios/HabitLogCryptoModule.swift')).toContain('Name("HabitLogCrypto")');
      expect(read('modules/habitlog-crypto/ios/HabitLogCrypto.podspec')).toContain("s.name           = 'HabitLogCrypto'");
      expect(json('modules/habitlog-crypto/expo-module.config.json')).toEqual({
        platforms: ['apple', 'android'],
        apple: { modules: ['HabitLogCryptoModule'] },
        android: { modules: ['com.mandaglobalvn.habits.crypto.HabitLogCryptoModule'] },
      });
      expect(read('src/backup/index.ts')).toContain("import { HabitLogCrypto } from '../../modules/habitlog-crypto';");
      expect(read('src/theme/systemBars.tsx')).toContain("'HabitLogSystemBars'");
      expect(read('modules/android-folders/index.ts')).toContain("'HabitLogAndroidFolders'");
      expect(read('modules/ios-files/index.ts')).toContain("'HabitLogIosFiles'");
      for (const m of ['android-folders/android/src/main/java/com/mandaglobalvn/habits/folders/AndroidFoldersModule.kt', 'system-bars/android/src/main/java/com/mandaglobalvn/habits/systembars/SystemBarsModule.kt']) {
        expect(read(`modules/${m}`)).toMatch(/^package com\.mandaglobalvn\.habits\.\w+$/m);
      }
      expect(files().filter((f) => f.includes('/java/com/mandaglobalvn/') && !f.includes('/habits/'))).toEqual([]);
    });

    it('the tests that name the app follow', () => {
      expect(read('src/__tests__/releaseConfig.test.ts')).toContain(`toBe('${NEW.id}')`);
      expect(read('src/i18n/__tests__/i18n.test.ts')).toContain(".toBe('Habit Log')");
      expect(read('src/backup/__tests__/service.test.ts')).toContain(".toBe('HABBAK')");
    });

    it('leaves no starter name outside the allowed places, in names or contents', () => {
      const left: string[] = [];
      for (const f of files()) {
        if (SELF.includes(f) || f === OWN) continue; // the app's own note keeps its words (checked above)
        if (OLD.test(f.replace(ALLOWED[0]!, ''))) left.push(`${f} (path)`);
        if (!isText(f)) continue;
        read(f)
          .split('\n')
          .forEach((line, i) => {
            const rest = ALLOWED.reduce((l, re) => l.replace(re, ''), line);
            if (OLD.test(rest)) left.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
          });
      }
      expect(left).toEqual([]);
    });

    it('every JSON file still parses', () => {
      const bad = files()
        .filter((f) => f.endsWith('.json'))
        .filter((f) => {
          try {
            JSON.parse(read(f).replace(/^\uFEFF/, ''));
            return false;
          } catch {
            return true;
          }
        });
      expect(bad).toEqual([]);
    });

    it('runs again without changing anything', () => {
      const before = snapshot();
      const again = run(...ARGS);
      expect([again.status, again.stdout]).toEqual([0, expect.stringContaining('nothing to change')]);
      expect(snapshot()).toEqual(before);
      expect(statSync(join(dir, 'modules', 'habitlog-crypto')).isDirectory()).toBe(true);
    });
  });
});
