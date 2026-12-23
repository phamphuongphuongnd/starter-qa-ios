/**
 * Loads sample data through the real services (same rules, same files as a user's saves). `__DEV__` / Jest only — it
 * refuses to run in a store build. STARTER: load the app's own sample the same way.
 */
import { addDays, localDate } from '@/domain/dates';
import { getSetting, updateSettings } from '@/db/repos/settings';
import { saveNote } from '@/db/services/notes';
import type { AppDeps } from '@/db/services/ports';

import { SAMPLE_NOTES } from './sampleData';

/** Temp file uris outside the app (the services copy them in). */
export interface SampleImages {
  /** A JPEG for a note's photo. */
  photo(key: string): Promise<string>;
}

/** The same dependencies with the clock standing at `at`. */
export const depsAt = (deps: AppDeps, at: Date): AppDeps => ({ ...deps, clock: { now: () => new Date(at.getTime()) } });

export function assertDevOnly(deps: Pick<AppDeps, 'db'>): void {
  if (!__DEV__) throw new Error('Sample data is for development builds only');
  if (getSetting(deps.db, 'sampleLoaded')) throw new Error('Sample data is already loaded');
}

export async function loadSampleData(deps: AppDeps, images: SampleImages): Promise<void> {
  assertDevOnly(deps);
  const now = deps.clock.now();
  const today = localDate(now);
  // The same time of day `days` ago (local calendar), each save a second later than the one before.
  let tick = 0;
  for (const n of SAMPLE_NOTES) {
    const at = depsAt(deps, new Date(now.getFullYear(), now.getMonth(), now.getDate() - n.daysAgo, now.getHours(), now.getMinutes(), tick++));
    const saved = await saveNote(at, null, { title: n.title, body: n.body, amount: n.amount, date: addDays(today, -n.daysAgo) }, n.photo ? { kind: 'new', uri: await images.photo(n.key) } : { kind: 'keep' });
    if (!saved.ok) throw new Error(`sample note ${n.key}: ${JSON.stringify(saved.errors)}`);
  }
  updateSettings(deps.db, { sampleLoaded: true });
}
