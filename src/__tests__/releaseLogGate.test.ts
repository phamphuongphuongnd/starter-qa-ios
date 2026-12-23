/** @jest-environment node */
/**
 * Step 6 audit: a store build must not print timing / diagnostic lines. Every `console.log|info|debug` in app code goes
 * through a gated helper (`devLog`, the EXPO_PUBLIC_PERF_MARKS marks) — console.warn / error stay for real
 * faults. Dev bench routes (app/dev/*) are closed in a store build (devRoutesGate.test.ts).
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';

const ROOT = join(__dirname, '..', '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

const ALLOWED = new Set([
  'src/diag/devLog.ts', // the gate itself (__DEV__ / EXPO_PUBLIC_DEV_BENCH)
  'src/perf/marks.ts', // EXPO_PUBLIC_PERF_MARKS only
  'src/perf/startMark.ts', // EXPO_PUBLIC_PERF_MARKS only
  'src/camera/ChibiCamera.tsx', // camera start time, behind its BENCH flag (__DEV__ / EXPO_PUBLIC_DEV_BENCH)
]);

describe('no ungated console.log / info / debug in a store build', () => {
  const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'app'))]
    .map((p) => relative(ROOT, p).split(sep).join('/'))
    .filter((p) => !p.startsWith('app/dev/') && !ALLOWED.has(p));

  it('has files to scan', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it.each(files)('%s', (f) => {
    expect(readFileSync(join(ROOT, f), 'utf8')).not.toMatch(/console\.(log|info|debug)\(/);
  });

  it('devLog is a no-op when neither flag is on', () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const g = globalThis as { __DEV__?: boolean };
    const was = g.__DEV__;
    const env = process.env.EXPO_PUBLIC_DEV_BENCH;
    try {
      g.__DEV__ = false;
      delete process.env.EXPO_PUBLIC_DEV_BENCH;
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('@/diag/devLog') as typeof import('@/diag/devLog')).devLog('x');
      });
      expect(spy).not.toHaveBeenCalled();
      g.__DEV__ = true;
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('@/diag/devLog') as typeof import('@/diag/devLog')).devLog('y');
      });
      expect(spy).toHaveBeenCalledWith('y');
    } finally {
      g.__DEV__ = was;
      if (env === undefined) delete process.env.EXPO_PUBLIC_DEV_BENCH;
      else process.env.EXPO_PUBLIC_DEV_BENCH = env;
      spy.mockRestore();
    }
  });
});
