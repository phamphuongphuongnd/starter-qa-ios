/**
 * Branch coverage of the cold-start marks (src/perf). They only work in a bundle built with EXPO_PUBLIC_PERF_MARKS=1
 * (+ EXPO_PUBLIC_PERF_PROFILE=1): each case loads the module anew with the variables it needs. What a tester sees is the
 * logcat line "[perf] …", here console.log.
 */
const mockCache = { uri: '' };
jest.mock('expo-file-system', () => ({ Paths: { cache: { get uri() { return mockCache.uri; } } } }));

type Marks = typeof import('../marks');
type Hermes = { enableSamplingProfiler?: jest.Mock; disableSamplingProfiler?: jest.Mock; dumpSampledTraceToFile?: jest.Mock };

const g = globalThis as { HermesInternal?: Hermes };
const ENV = ['EXPO_PUBLIC_PERF_MARKS', 'EXPO_PUBLIC_PERF_PROFILE'] as const;
let log: jest.SpyInstance;

function load(env: Partial<Record<(typeof ENV)[number], string>>, hermes?: Hermes): Marks {
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, env);
  g.HermesInternal = hermes;
  let m!: Marks;
  jest.isolateModules(() => {
    m = require('../marks') as Marks; // eslint-disable-line @typescript-eslint/no-require-imports
  });
  return m;
}
const lines = () => log.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  jest.useFakeTimers();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  jest.useRealTimers();
  log.mockRestore();
  for (const k of ENV) delete process.env[k];
  delete g.HermesInternal;
});

describe('marks off (every store / dev build)', () => {
  it('marks.ts:14 / :20 / :27 / :39 true: no mark kept, nothing logged, no timer, no profiler', () => {
    const hermes = { enableSamplingProfiler: jest.fn() };
    const m = load({}, hermes);
    m.perfMark('bundle');
    m.perfDump();
    m.perfStartProfile();
    expect(jest.getTimerCount()).toBe(0);
    jest.runAllTimers();
    expect(lines()).toEqual([]);
    expect(hermes.enableSamplingProfiler).not.toHaveBeenCalled();
  });
});

describe('EXPO_PUBLIC_PERF_MARKS=1', () => {
  it('marks.ts:20 `!marks.length` true: a dump before any mark logs nothing (and a later one still can)', () => {
    const m = load({ EXPO_PUBLIC_PERF_MARKS: '1' });
    m.perfDump();
    expect(lines()).toEqual([]);
    m.perfMark('bundle');
    m.perfDump();
    expect(lines()).toEqual([expect.stringMatching(/^\[perf\] start \d+ bundle=\+0$/)]);
  });

  it('marks.ts:14 false, :20 false then `dumped` true, :24 false: one line with every mark after the first, logged once', () => {
    const now = jest.spyOn(Date, 'now');
    const m = load({ EXPO_PUBLIC_PERF_MARKS: '1' });
    now.mockReturnValue(1000);
    m.perfMark('bundle');
    now.mockReturnValue(1250);
    m.perfMark('home');
    m.perfDump();
    m.perfDump();
    expect(lines()).toEqual(['[perf] start 1000 bundle=+0 home=+250']);
    // :24 false — no profile asked: nothing more after 1.5 s.
    jest.advanceTimersByTime(2000);
    expect(lines()).toHaveLength(1);
    now.mockRestore();
  });

  it('marks.ts:27 true: 8 s after loading, the marks are logged even if Home never says it has drawn', () => {
    const m = load({ EXPO_PUBLIC_PERF_MARKS: '1' });
    m.perfMark('bundle');
    jest.advanceTimersByTime(7999);
    expect(lines()).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(lines()).toEqual([expect.stringMatching(/^\[perf\] start \d+ bundle=\+0$/)]);
  });

  it('marks.ts:33 `PROFILE` false (no PERF_PROFILE) → :39 true: the profiler is never started', () => {
    const hermes = { enableSamplingProfiler: jest.fn() };
    load({ EXPO_PUBLIC_PERF_MARKS: '1' }, hermes).perfStartProfile();
    expect(hermes.enableSamplingProfiler).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  });

  it('marks.ts:33 `ON` false: PERF_PROFILE alone does nothing', () => {
    const hermes = { enableSamplingProfiler: jest.fn() };
    const m = load({ EXPO_PUBLIC_PERF_PROFILE: '1' }, hermes);
    m.perfStartProfile();
    m.perfMark('bundle');
    m.perfDump();
    expect(hermes.enableSamplingProfiler).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  });
});

describe('EXPO_PUBLIC_PERF_MARKS=1 + EXPO_PUBLIC_PERF_PROFILE=1', () => {
  const both = { EXPO_PUBLIC_PERF_MARKS: '1', EXPO_PUBLIC_PERF_PROFILE: '1' };

  it('marks.ts:40 true (no HermesInternal): says the build has no profiler, nothing else changes', () => {
    const m = load(both);
    m.perfStartProfile();
    expect(lines()).toEqual(['[perf] profile: no Hermes sampling profiler in this build']);
    m.perfMark('bundle');
    m.perfDump();
    // :24 true then dumpProfile :48 true (no hermes): only the marks line.
    jest.advanceTimersByTime(1500);
    expect(lines()).toHaveLength(2);
  });

  it('marks.ts:40 true (Hermes without the sampling profiler, a release Hermes)', () => {
    load(both, {}).perfStartProfile();
    expect(lines()).toEqual(['[perf] profile: no Hermes sampling profiler in this build']);
  });

  it('marks.ts:40 false: the sampling profiler starts', () => {
    const hermes = { enableSamplingProfiler: jest.fn() };
    load(both, hermes).perfStartProfile();
    expect(hermes.enableSamplingProfiler).toHaveBeenCalledTimes(1);
    expect(lines()).toEqual([]);
  });

  it('marks.ts:24 true, :48 true: Hermes cannot write a trace — 1.5 s after the marks nothing more is logged', () => {
    const m = load(both, { enableSamplingProfiler: jest.fn() });
    m.perfMark('bundle');
    m.perfDump();
    jest.advanceTimersByTime(1500);
    expect(lines()).toHaveLength(1);
  });

  it('marks.ts:48 false: 1.5 s after the marks the profile is written to the cache folder and its path logged', () => {
    mockCache.uri = 'file:///data/user/0/app/cache/';
    const hermes = { enableSamplingProfiler: jest.fn(), disableSamplingProfiler: jest.fn(), dumpSampledTraceToFile: jest.fn() };
    const m = load(both, hermes);
    m.perfMark('bundle');
    m.perfDump();
    jest.advanceTimersByTime(1499);
    expect(hermes.dumpSampledTraceToFile).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(hermes.disableSamplingProfiler).toHaveBeenCalledTimes(1);
    expect(hermes.dumpSampledTraceToFile).toHaveBeenCalledWith('/data/user/0/app/cache/cold-start.cpuprofile');
    expect(lines()[1]).toBe('[perf] profile: /data/user/0/app/cache/cold-start.cpuprofile');
  });

  it('marks.ts:53 optional call: a Hermes without disableSamplingProfiler still writes; a failing write is logged, never thrown', () => {
    mockCache.uri = 'file:///cache/';
    const hermes = {
      dumpSampledTraceToFile: jest.fn(() => {
        throw new Error('disk full');
      }),
    };
    const m = load(both, hermes);
    m.perfMark('bundle');
    m.perfDump();
    expect(() => jest.advanceTimersByTime(1500)).not.toThrow();
    expect(hermes.dumpSampledTraceToFile).toHaveBeenCalledWith('/cache/cold-start.cpuprofile');
    expect(lines()[1]).toBe('[perf] profile failed: Error: disk full');
  });
});

describe('startMark.ts (first import of index.ts)', () => {
  function loadStart(env: Partial<Record<(typeof ENV)[number], string>>) {
    for (const k of ENV) delete process.env[k];
    Object.assign(process.env, env);
    jest.isolateModules(() => {
      require('../startMark'); // eslint-disable-line @typescript-eslint/no-require-imports
    });
  }

  it('startMark.ts:6 false: a normal build logs nothing', () => {
    loadStart({});
    expect(lines()).toEqual([]);
  });

  it('startMark.ts:6 true: a perf build logs "[perf] bundle" at once and keeps the "bundle" mark', () => {
    loadStart({ EXPO_PUBLIC_PERF_MARKS: '1' });
    expect(lines()).toEqual(['[perf] bundle']);
    jest.advanceTimersByTime(8000);
    expect(lines()[1]).toMatch(/^\[perf\] start \d+ bundle=\+0$/);
  });
});
