/**
 * Light / dark chosen in Settings (settings.themeMode, default 'system'; pattern A010 src/theme/preference.tsx). Kept out
 * of `@/theme`'s index because importing `@/db` opens SQLite — Jest tests of the UI kit import `@/theme` without it.
 */
import { db, markTablesChanged, useLive } from '@/db';
import { getSetting, updateSettings, type ThemeMode } from '@/db/repos/settings';

/** The stored choice once the database is open (`ready`), 'system' before. Re-renders when it changes. */
export function useStoredThemeMode(ready: boolean): ThemeMode {
  'use no memo'; // fact react-compiler-use-no-memo: a DB-live hook must not be memoised by the compiler.
  return useLive(() => (ready ? getSetting(db, 'themeMode') : 'system'), [ready], ['settings']);
}

/** Settings › Appearance. The whole app re-themes at once. */
export function setThemeMode(mode: ThemeMode): void {
  updateSettings(db, { themeMode: mode });
  markTablesChanged(['settings']);
}
