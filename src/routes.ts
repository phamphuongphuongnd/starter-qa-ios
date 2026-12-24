import type { Href } from 'expo-router';

/**
 * Every link between screens goes through these builders — never a hand-written path in a screen. Query values arrive
 * as strings (`useLocalSearchParams`); parse with `parseId`. STARTER: two tabs (Home = the demo notes, Settings) + the
 * stack above them; replace the demo routes with the app's own (app/ files follow this table).
 */
export type Id = number | string;

type Query = Record<string, string | number | boolean | undefined>;

export function withQuery(path: string, query?: Query): Href {
  const parts = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return (parts.length ? `${path}?${parts.join('&')}` : path) as Href;
}

const seg = (id: Id) => encodeURIComponent(String(id));

export const routes = {
  // ── Tabs ──────────────────────────────────────────────────────────────
  /** Home — tab 1, also the app's home `/` (STARTER demo: the notes list). */
  home: () => '/' as Href,
  /** Settings — tab 2; its sub-pages are in the stack above the tabs (below). */
  settings: () => '/settings' as Href,

  // ── Stack ─────────────────────────────────────────────────────────────
  /** First open. */
  onboarding: () => '/onboarding' as Href,
  /** STARTER demo: new note. */
  newNote: () => '/note/new' as Href,
  /** STARTER demo: edit a note (`notes` row id). */
  note: (noteId: Id) => `/note/${seg(noteId)}` as Href,

  // ── Settings sub-pages ────────────────────────────────────────────────
  backup: () => '/settings/backup' as Href,
  about: () => '/settings/about' as Href,
  deleteAll: () => '/settings/delete-all' as Href,
  /** PDF / CSV export block (src/export). */
  exportNotes: () => '/settings/export' as Href,

  // ── Development builds only ───────────────────────────────────────────
  /** Every route above with sample params (dev / QA). */
  devRoutes: () => '/dev' as Href,
} as const;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Route param → row id. Returns null for missing or malformed values. */
export function parseId(value: string | string[] | undefined): number | null {
  const v = first(value);
  if (!v || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
