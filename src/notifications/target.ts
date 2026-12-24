/**
 * The in-app path a tapped notification opens, from its `data` (A007 notificationTarget). Only a plain path of this app
 * ("/note/12"): an old or foreign payload, a full URL, `//host` or `..` → null, and the tap just opens the app. A path that no
 * longer exists (the note was deleted meanwhile) lands on the screen's own "gone" state or +not-found.
 */
export function notificationTarget(data: unknown): string | null {
  const url = data && typeof data === 'object' ? (data as { url?: unknown }).url : undefined;
  if (typeof url !== 'string' || url.length > 200) return null;
  if (!url.startsWith('/') || url.startsWith('//') || url.includes('..') || url.includes(':') || url.includes('\\')) return null;
  return url;
}
