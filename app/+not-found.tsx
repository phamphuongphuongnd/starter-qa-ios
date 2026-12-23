import { Redirect, usePathname } from 'expo-router';

import { notFoundTarget } from '@/navigation/notFound';
import { useOnboarded } from '@/navigation/useOnboarded';

/**
 * Unknown path (e.g. chibisketch://nope): straight to the matching tab, else Home — never a blank page. Before S-01 is
 * done every tab is closed, so S-01 (redirecting to a closed route would loop).
 */
export default function NotFoundScreen() {
  return <Redirect href={notFoundTarget(usePathname(), useOnboarded())} />;
}
