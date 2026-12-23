import { router, type Href } from 'expo-router';

/**
 * The one guard against a double tap opening two screens (A002: a double tap on a card opened the detail twice). Every link
 * that opens a screen from a tap goes through `push` / `once`, whatever area it is in, so the browse, create and settings
 * screens share ONE clock: two links within this time are one tap.
 * Closing a modal screen to open another: A003 `useLeaveModalTo` (pattern-registry: "modal → screen on iOS").
 */
export const PUSH_GUARD_MS = 600;
let last = -Infinity;

/** Runs `go` unless a link ran less than PUSH_GUARD_MS ago. `now` only for tests. A clock that went back lets the tap through. */
export function once(go: () => void, now: number = Date.now()): boolean {
  if (now >= last && now - last < PUSH_GUARD_MS) return false;
  last = now;
  go();
  return true;
}

export const push = (href: Href, now: number = Date.now()): boolean => once(() => router.push(href), now);

/** Tests only. */
export function resetPushGuard(): void {
  last = -Infinity;
}
