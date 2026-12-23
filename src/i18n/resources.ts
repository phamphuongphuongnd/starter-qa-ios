import common from './en/common.json';
import notes from './en/notes.json';
import settings from './en/settings.json';

/**
 * One namespace per file so parallel sessions never edit the same JSON:
 * - common   — app name, tabs, shared actions, crash + database error screens. Add keys sparingly.
 * - notes    — STARTER demo screens (Home, note form, Onboarding): replace with the app's own namespaces.
 * - settings — Settings, Backup & restore, Privacy & about, Delete all; backup errors.
 * Keys inside a namespace: `s<NN>.<key>` per screen (or a screen name), shared ones under a plain group.
 * A new language = a new folder next to `en/` with the same files, added below.
 */
export const resources = {
  en: { common, notes, settings },
} as const;

export const namespaces = ['common', 'notes', 'settings'] as const;
export type Namespace = (typeof namespaces)[number];
export const defaultNS = 'common' satisfies Namespace;
