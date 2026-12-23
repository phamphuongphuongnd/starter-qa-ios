/** Settings the screens change, onboarding, one-time tips. Thin layer over repos/settings. */
import { getSetting, updateSettings, type AppSettings, type TipId } from '../repos/settings';
import type { AppDeps } from './ports';

type Db = Pick<AppDeps, 'db'>;

/** Toggles / pickers: write only the keys given. */
export function changeSettings(deps: Db, patch: Partial<AppSettings>): void {
  updateSettings(deps.db, patch);
}

export function completeOnboarding(deps: Db): void {
  updateSettings(deps.db, { onboarded: true });
}

export const tipSeen = (deps: Db, tip: TipId) => getSetting(deps.db, 'seenTips').includes(tip);

export function markTipSeen(deps: Db, tip: TipId): void {
  const seen = getSetting(deps.db, 'seenTips');
  if (!seen.includes(tip)) updateSettings(deps.db, { seenTips: [...seen, tip] });
}

/** "Show tips again". */
export function showTipsAgain(deps: Db): void {
  updateSettings(deps.db, { seenTips: [] });
}
