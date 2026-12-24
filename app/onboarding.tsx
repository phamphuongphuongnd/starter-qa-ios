import { OnboardingScreen } from '@/features/onboarding/OnboardingScreen';

/** First open (RootStack sends every route here until onboarded). Pages: src/features/onboarding/pages.ts. */
export default function Onboarding() {
  return <OnboardingScreen />;
}
