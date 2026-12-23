/**
 * App settings (`settings`: key → JSON value). Unknown keys are ignored; a value that fails to parse or is out of range
 * reads as its default — a setting can never break a screen. STARTER: add the app's settings to AppSettings,
 * DEFAULT_SETTINGS and NORMALIZE (one line each); phone-only ones also to DEVICE_LOCAL_SETTINGS.
 * `device.*` rows (src/backup/deviceStore.ts) live in the same table and are never read here.
 */
import { rawRows, rawRun } from '../raw';
import type { AppDb } from '../types';

/** One-time hints. "Show tips again" clears them. STARTER: the app's tip ids. */
export const TIP_IDS = ['home.intro'] as const;
export type TipId = (typeof TIP_IDS)[number];

/** Light / dark: follow the phone, or the user's pick (src/theme). */
export const THEME_MODES = ['system', 'light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** "Delete everything" whose rows are gone and whose files are not all gone yet (services/deleteAll.ts). */
export interface DeletePending {
  token: string;
  /** The app's files at the moment the rows were deleted: only these may still be deleted. */
  files: string[];
  /** Text of the restore journal that existed then (null = none): tells an older interrupted restore from a newer one. */
  journal: string | null;
}

export interface AppSettings {
  /** Onboarding seen (first open → Onboarding). */
  onboarded: boolean;
  seenTips: TipId[];
  themeMode: ThemeMode;
  /** "Last backup" (local ISO time) and its size. */
  lastBackupAt: string | null;
  lastBackupBytes: number | null;
  /** Weekly automatic backup: the picked folder (Android SAF tree uri / iOS bookmark, src/backup/folder.ts); null = none. */
  backupFolderUri: string | null;
  /** __DEV__ sample data loaded. */
  sampleLoaded: boolean;
  /**
   * Token of the last restore whose swap is over: written with the restored rows (one transaction), or once the old
   * folders are back after a failed one. The journal's token matching this one = only leftovers remain (src/backup/recovery.ts).
   */
  restoreId: string | null;
  deletePending: DeletePending | null;
}

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  onboarded: false,
  seenTips: [],
  themeMode: 'system',
  lastBackupAt: null,
  lastBackupBytes: null,
  backupFolderUri: null,
  sampleLoaded: false,
  restoreId: null,
  deletePending: null,
}) as AppSettings;

export type SettingKey = keyof AppSettings;

/** Settings tied to this phone: never written into a backup, and a restore keeps the phone's own. */
export const DEVICE_LOCAL_SETTINGS: readonly SettingKey[] = [
  'onboarded',
  'seenTips',
  'lastBackupAt',
  'lastBackupBytes',
  'backupFolderUri',
  'sampleLoaded',
  'restoreId',
  'deletePending',
];

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : d);

const deletePending = (v: unknown): DeletePending | null => {
  const p = v as Partial<DeletePending> | null;
  if (!p || typeof p !== 'object' || typeof p.token !== 'string' || !p.token || !Array.isArray(p.files)) return null;
  return { token: p.token, files: p.files.filter((f) => typeof f === 'string'), journal: typeof p.journal === 'string' ? p.journal : null };
};

const NORMALIZE: { [K in SettingKey]: (v: unknown) => AppSettings[K] } = {
  onboarded: (v) => bool(v, false),
  seenTips: (v) => (Array.isArray(v) ? TIP_IDS.filter((t) => v.includes(t)) : []),
  themeMode: (v) => oneOf(v, THEME_MODES, 'system'),
  lastBackupAt: (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null),
  lastBackupBytes: (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null),
  backupFolderUri: (v) => (typeof v === 'string' && v ? v : null),
  sampleLoaded: (v) => bool(v, false),
  restoreId: (v) => (typeof v === 'string' && v ? v : null),
  deletePending,
};

/** All settings, defaults for keys never written or unreadable. */
export function getSettings(db: AppDb): AppSettings {
  const out = { ...DEFAULT_SETTINGS } as Record<SettingKey, unknown>;
  for (const row of rawRows<{ key: string; value: string }>(db, 'select "key", "value" from "settings"')) {
    const k = row.key as SettingKey;
    if (!Object.hasOwn(NORMALIZE, k)) continue;
    try {
      out[k] = NORMALIZE[k](JSON.parse(row.value));
    } catch {
      // Keep the default.
    }
  }
  return out as unknown as AppSettings;
}

export function getSetting<K extends SettingKey>(db: AppDb, key: K): AppSettings[K] {
  const row = rawRows<{ value: string }>(db, 'select "value" from "settings" where "key" = ?', [key])[0];
  if (!row) return DEFAULT_SETTINGS[key];
  try {
    return NORMALIZE[key](JSON.parse(row.value));
  } catch {
    return DEFAULT_SETTINGS[key];
  }
}

/** Writes only the keys given (whole value per key). Values are normalised first: what is stored reads back the same. */
export function updateSettings(db: AppDb, patch: Partial<AppSettings>): void {
  for (const [key, value] of Object.entries(patch) as [SettingKey, unknown][]) {
    if (value === undefined || !Object.hasOwn(NORMALIZE, key)) continue;
    const json = JSON.stringify(NORMALIZE[key](value));
    rawRun(db, 'insert into "settings" ("key", "value") values (?, ?) on conflict ("key") do update set "value" = excluded."value"', [key, json]);
  }
}

/** Back to the default (row removed). */
export function resetSettings(db: AppDb, keys: readonly SettingKey[]): void {
  for (const k of keys) rawRun(db, 'delete from "settings" where "key" = ?', [k]);
}
