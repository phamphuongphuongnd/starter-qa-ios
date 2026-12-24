/** Onboarding pager rules, pure (tested without a screen). */
import { atLeastScale } from '@/theme';

/** Title capped at 1.5× (A009 B-104: a 30 pt display title at iOS AX3 was taller than the screen). Body: the kit's 2×. */
export const TITLE_MAX_SCALE = 1.5;
/** Skip / Back sit in a fixed bar: capped so the bar never eats the page (A009 B-36 / B-105). */
export const BAR_MAX_SCALE = 1.5;
/** Reading column on tablets and in landscape (A001 B-82: text stretched over 1280 dp while the buttons were centred). */
export const COLUMN_MAX = 600;
/** Next / Back wait for the slide before taking another tap — but no longer than this (a slide that never reports back). */
export const SLIDE_MAX_MS = 600;

export type ArtSize = 'full' | 'compact' | 'none';

/**
 * Size of the picture above the title from the text size and the window (dp). The picture is decorative, so it gives
 * way first: none above 2.05× (iOS AX3+) or on a very short window (phone in landscape), compact from 160 % text or under
 * 640 dp (A009 B-36 / B-100: at 200 % or on an iPhone SE the last lines ended under the dots).
 */
export function artSize(fontScale: number, height: number): ArtSize {
  if (fontScale > 2.05 || height < 420) return 'none';
  if (atLeastScale(fontScale, 1.6) || height < 640) return 'compact';
  return 'full';
}

/** A page index kept inside 0…count-1 (whole numbers; NaN → 0). */
export function clampPage(i: number, count: number): number {
  const n = Number.isFinite(i) ? Math.trunc(i) : 0;
  return Math.max(0, Math.min(count - 1, n));
}

/** The page a swipe settled on. */
export const pageAt = (offsetX: number, width: number, count: number) => clampPage(Math.round(offsetX / Math.max(1, width)), count);

/**
 * The page the pager rests on, from ANY scroll (TalkBack, keyboard, a scroll the app did not start): an offset within 1 dp
 * of a page edge; null while it is between two pages. STARTER B-OB1: TalkBack scrolled the pager with no momentum event and
 * the dots kept saying "Page 1 of 3" on page 2.
 */
export function settledPage(offsetX: number, width: number, count: number): number | null {
  if (width <= 0) return null;
  const i = Math.round(offsetX / width);
  return Math.abs(offsetX - i * width) < 1 ? clampPage(i, count) : null;
}

/** Text continues below what the page shows (2 dp slack for rounding): the bar above the dots gets a rule (A001). */
export function hasMoreBelow(offsetY: number, viewH: number, contentH: number): boolean {
  return viewH > 0 && offsetY + viewH < contentH - 2;
}
