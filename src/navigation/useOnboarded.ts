import { db, useLive } from '@/db';
import { getSetting } from '@/db/repos/settings';
import { ONBOARDING_ON } from '@/features/onboarding/pages';

/**
 * Live "S-01 seen" flag for the root gate (product.md §4: first open → Onboarding). Live, so "Delete all data"
 * (S-24, which resets settings) sends the app back to Onboarding without a navigation call of its own.
 * Onboarding block switched off (features/onboarding/pages.ts `ONBOARDING_ON`): always true — the app opens on Home.
 */
export function useOnboarded(): boolean {
  'use no memo';
  const seen = useLive(() => getSetting(db, 'onboarded'), [], ['settings']);
  return seen || !ONBOARDING_ON;
}
