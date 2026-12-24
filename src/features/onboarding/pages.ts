/**
 * STARTER — the onboarding CONTENT: the part an app replaces (README "Onboarding: thay nội dung"). The pager, Skip, Back,
 * dots, the "seen" flag and the layouts for large text / short screens / tablets live in OnboardingScreen.tsx and stay.
 */
import { t } from '@/i18n';
import type { IconName } from '@/ui';

/**
 * The block's switch. false = no onboarding at all: the first-open gate counts as passed (navigation/useOnboarded), the
 * app opens straight on Home, also after "Delete all data".
 */
export const ONBOARDING_ON = true;

export interface OnboardingPage {
  /** Stable id: testIDs (`onboarding-page-<key>`) and React keys. */
  key: string;
  /** Drawn in a soft disc above the title (decorative: hidden from screen readers — the text says it all). */
  icon: IconName;
  /** Functions, so a language change shows at once (keys in src/i18n/en/onboarding.json → pages). */
  title: () => string;
  body: () => string;
  /** Optional text button under the body (A001 "See what it detects"; a page that opens a screen or asks for something). */
  action?: { label: () => string; onPress: () => void };
}

/** At least one page; the last one ends with "Get started". */
export const ONBOARDING_PAGES: readonly OnboardingPage[] = [
  { key: 'notes', icon: 'note', title: () => t('onboarding:pages.notes.title'), body: () => t('onboarding:pages.notes.body') },
  { key: 'private', icon: 'shield', title: () => t('onboarding:pages.private.title'), body: () => t('onboarding:pages.private.body') },
  { key: 'backup', icon: 'archive', title: () => t('onboarding:pages.backup.title'), body: () => t('onboarding:pages.backup.body') },
];
