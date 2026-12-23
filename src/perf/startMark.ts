import { perfMark, perfStartProfile } from './marks';

// First import of index.ts: the earliest point the app's own JS runs (qa/perf cold-start marks, off by default).
perfMark('bundle');
// perf4: logcat's timestamp of this line = when the app's JS started (compare ActivityManager's "Start proc").
if (process.env.EXPO_PUBLIC_PERF_MARKS === '1') console.log('[perf] bundle');
perfStartProfile();
