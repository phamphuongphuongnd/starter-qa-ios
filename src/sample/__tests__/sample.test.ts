/** @jest-environment node */
import { listNotes } from '@/db/repos/notes';
import { getSettings } from '@/db/repos/settings';
import { cleanUpOnStart } from '@/db/services/housekeeping';
import { thumbPathFor } from '@/db/services/paths';
import { makeTestDeps } from '@/db/services/testing/fakes';

import { LARGE_NOTES } from '../large';
import { SAMPLE_EXPECT, SAMPLE_NOW } from '../sampleData';
import { loadTestLarge, loadTestSample } from '../testing';

describe('sample data', () => {
  it.each([SAMPLE_NOW, '2027-03-01T00:00:05'])('loaded at %s: the expected numbers', async (now) => {
    const deps = makeTestDeps({ now });
    deps.files.delayMs = 0;
    await loadTestSample(deps);
    const rows = listNotes(deps.db);
    expect(rows).toHaveLength(SAMPLE_EXPECT.notes);
    const photos = rows.filter((r) => r.photoPath);
    expect(photos).toHaveLength(SAMPLE_EXPECT.photos);
    for (const r of photos) expect([deps.files.exists(r.photoPath!), deps.files.exists(thumbPathFor(r.photoPath!))]).toEqual([true, true]);
    expect(rows.reduce((sum, r) => sum + (r.amountCents ?? 0), 0)).toBe(SAMPLE_EXPECT.totalCents);
    expect(rows[0]!.date).toBe(now.slice(0, 10)); // newest first, saved "today"
    expect(getSettings(deps.db).sampleLoaded).toBe(true);
    await expect(loadTestSample(deps)).rejects.toThrow('already loaded');
  });

  it('refuses to run outside a development build', async () => {
    const g = globalThis as { __DEV__?: boolean };
    const was = g.__DEV__;
    g.__DEV__ = false;
    try {
      await expect(loadTestSample(makeTestDeps())).rejects.toThrow('development');
    } finally {
      g.__DEV__ = was;
    }
  });
});

describe(`large data: ${LARGE_NOTES} notes`, () => {
  it('loads, nothing orphaned, and the Home query stays cheap', async () => {
    const deps = makeTestDeps({ now: SAMPLE_NOW });
    deps.files.delayMs = 0;
    await loadTestLarge(deps);
    expect(listNotes(deps.db)).toHaveLength(LARGE_NOTES);
    expect(cleanUpOnStart(deps).orphans).toBe(0);
    const time = (fn: () => unknown) => {
      fn(); // warm
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) fn();
      return (performance.now() - t0) / 10;
    };
    // Wide budget (a busy dev machine): catches something quadratic, not a few percent.
    expect(time(() => listNotes(deps.db))).toBeLessThan(40);
  }, 60_000);
});
