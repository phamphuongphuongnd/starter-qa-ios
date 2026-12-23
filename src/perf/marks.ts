/**
 * Cold-start marks for the A13 (qa/perf): where the ~2.75 s of busy JS thread between launch and a settled Today goes.
 * Off unless the bundle is built with EXPO_PUBLIC_PERF_MARKS=1 (inlined at build time — the calls are no-ops otherwise).
 * One logcat line (`ReactNativeJS`): "[perf] start … name=+ms …" — `start` is Date.now() of the first JS mark, so it
 * lines up with the device clock of the launch; every mark is ms after it. Gradle does not see the variable: delete
 * android/app/build/generated/assets + a change to this file forces the bundle (and this transform) to be rebuilt.
 */
const ON = process.env.EXPO_PUBLIC_PERF_MARKS === '1';

const marks: [string, number][] = [];
let dumped = false;

export function perfMark(name: string): void {
  if (!ON) return;
  marks.push([name, Date.now()]);
}

/** Logs the marks once (Today's full render, or 8 s after the first mark). */
export function perfDump(): void {
  if (!ON || dumped || !marks.length) return;
  dumped = true;
  const start = marks[0]![1];
  console.log(`[perf] start ${start} ${marks.map(([n, t]) => `${n}=+${t - start}`).join(' ')}`);
  if (PROFILE) setTimeout(dumpProfile, 1500);
}

if (ON) setTimeout(perfDump, 8000);

// perf3: EXPO_PUBLIC_PERF_PROFILE=1 (with PERF_MARKS) also samples the JS thread from the first mark with Hermes'
// sampling profiler and writes a Chrome .cpuprofile to the app's cache folder 1.5 s after the marks are logged
// (`adb exec-out run-as <pkg> cat cache/cold-start.cpuprofile > …`). Release Hermes may not have the profiler: then
// the log says so and nothing else changes.
const PROFILE = ON && process.env.EXPO_PUBLIC_PERF_PROFILE === '1';
type HermesProfiler = { enableSamplingProfiler?: () => void; disableSamplingProfiler?: () => void; dumpSampledTraceToFile?: (path: string) => void };
const hermes = (globalThis as { HermesInternal?: HermesProfiler }).HermesInternal;

/** Called by the first mark's module (startMark.ts). */
export function perfStartProfile(): void {
  if (!PROFILE) return;
  if (!hermes?.enableSamplingProfiler) {
    console.log('[perf] profile: no Hermes sampling profiler in this build');
    return;
  }
  hermes.enableSamplingProfiler();
}

function dumpProfile() {
  if (!hermes?.dumpSampledTraceToFile) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- only in a profiling build, after the cold start
    const { Paths } = require('expo-file-system') as typeof import('expo-file-system');
    const path = `${Paths.cache.uri.replace(/^file:\/\//, '')}cold-start.cpuprofile`;
    hermes.disableSamplingProfiler?.();
    hermes.dumpSampledTraceToFile(path);
    console.log(`[perf] profile: ${path}`);
  } catch (e) {
    console.log(`[perf] profile failed: ${String(e)}`);
  }
}
