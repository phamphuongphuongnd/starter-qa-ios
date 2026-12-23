/**
 * A large data set made through the real services (A010 / A003: 500 entries + photos, ~2 years): Jest measures backup,
 * restore and the screens on it; on a phone it is loaded by restoring the backup file Jest made from it. `__DEV__` / Jest
 * only. STARTER: the app's own large set (its biggest real user, times two).
 */
import { addDays, localDate } from '@/domain/dates';
import { updateSettings } from '@/db/repos/settings';
import { saveNote } from '@/db/services/notes';
import type { AppDeps } from '@/db/services/ports';

import { assertDevOnly, depsAt, type SampleImages } from './load';

export const LARGE_NOTES = 500;
const DAYS = 730;

/** Repeatable "random" numbers (the same set every run). */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, below: (n: number) => Math.floor(next() * n) };
}

/** LARGE_NOTES notes over two years, every second one with a photo. */
export async function loadLargeData(deps: AppDeps, images: SampleImages, onProgress?: (done: number, total: number) => void): Promise<void> {
  assertDevOnly(deps);
  const r = rng(20261215);
  const now = deps.clock.now();
  const today = localDate(now);
  for (let i = 0; i < LARGE_NOTES; i++) {
    const daysAgo = DAYS - Math.floor((i * DAYS) / LARGE_NOTES);
    const at = depsAt(deps, new Date(now.getTime() - daysAgo * 86_400_000));
    const amount = r.next() < 0.7 ? `${r.below(500)}.${String(r.below(100)).padStart(2, '0')}` : '';
    const saved = await saveNote(
      at,
      null,
      { title: `Note ${i + 1}`, body: 'Some words. '.repeat(r.below(30)), amount, date: addDays(today, -daysAgo) },
      i % 2 ? { kind: 'keep' } : { kind: 'new', uri: await images.photo(`L${i}`) },
    );
    if (!saved.ok) throw new Error(`large note ${i}: ${JSON.stringify(saved.errors)}`);
    onProgress?.(i + 1, LARGE_NOTES);
  }
  updateSettings(deps.db, { sampleLoaded: true });
}
