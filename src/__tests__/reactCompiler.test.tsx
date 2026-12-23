/**
 * The app code under test is compiled by React Compiler, as in the release bundle (jest.config.js says why). If this goes
 * red, every other test still passes but no longer sees what the release app does: fix the jest config, not this test.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { useLive } from '@/db/useLive';
import { RootStack } from '@/navigation/RootStack';

jest.mock('@/db', () => ({}));
jest.mock('expo-sqlite', () => ({ addDatabaseChangeListener: () => ({ remove: () => {} }) }));

/** The compiler's cache call at the top of every function it compiled: `const $ = (0, _compilerRuntime.c)(12)`. */
const COMPILED = /_compilerRuntime\.c\)?\(\d+\)/;
const on = process.env.JEST_NO_REACT_COMPILER !== '1';

(on ? describe : describe.skip)('React Compiler in jest', () => {
  it('the release build uses it (app.json)', () => {
    const app = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')) as { expo: { experiments: { reactCompiler?: boolean } } };
    expect(app.expo.experiments.reactCompiler).toBe(true);
  });

  it('a real component of the app is compiled', () => {
    expect(RootStack.toString()).toMatch(COMPILED);
  });

  it("'use no memo' is respected", () => {
    expect(useLive.toString()).not.toMatch(COMPILED);
  });

  it('test files are not compiled (jest.mock factories break otherwise)', () => {
    function InThisFile({ name }: { name: string }) {
      return <>{[name, name.length]}</>;
    }
    expect(InThisFile.toString()).not.toMatch(COMPILED);
  });
});
