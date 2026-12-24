import common from './en/common.json';
import exportText from './en/export.json';
import notes from './en/notes.json';
import notifications from './en/notifications.json';
import onboarding from './en/onboarding.json';
import settings from './en/settings.json';

/**
 * One namespace per file so parallel sessions never edit the same JSON:
 * - common   — app name, tabs, shared actions, crash + database error screens. Add keys sparingly.
 * - notes    — STARTER demo screens (Home, note form): replace with the app's own namespaces.
 * - onboarding — the onboarding block (src/features/onboarding): Skip / Next / Back + the pages' texts (the app's own).
 * - settings — Settings, Backup & restore, Privacy & about, Delete all; backup errors.
 * - notifications — the notifications block (src/notifications): channel name, Settings row. Goes with the block.
 * - export   — the PDF / CSV export block (src/export): Export notes screen + the texts inside the files. Goes with the block.
 * Keys inside a namespace: `s<NN>.<key>` per screen (or a screen name), shared ones under a plain group.
 * A new language = a new folder next to `en/` with the same files, added below.
 */
export const resources = {
  en: { common, notes, settings, notifications, export: exportText, onboarding },
} as const;

export const namespaces = ['common', 'notes', 'settings', 'notifications', 'export', 'onboarding'] as const;
export type Namespace = (typeof namespaces)[number];
export const defaultNS = 'common' satisfies Namespace;
