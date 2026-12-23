import { db, useLive } from '@/db';
import { getSetting } from '@/db/repos/settings';

/**
 * Live "S-01 seen" flag for the root gate (product.md §4: first open → Onboarding). Live, so "Delete all data"
 * (S-24, which resets settings) sends the app back to Onboarding without a navigation call of its own.
 */
export function useOnboarded(): boolean {
  'use no memo';
  return useLive(() => getSetting(db, 'onboarded'), [], ['settings']);
}
