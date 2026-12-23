import { Redirect, Stack, useLocalSearchParams } from 'expo-router';

import { routes } from '@/routes';
import { Gallery, PARTS, type Part } from '@/ui/dev/Gallery';

const BENCH = __DEV__ || process.env.EXPO_PUBLIC_DEV_BENCH === '1';

/** The UI kit on one page: starter://dev/ui?part=fields&theme=dark (development and QA builds only). */
export default function DevUiScreen() {
  if (!BENCH) return <Redirect href={routes.home()} />;
  return (
    <>
      <Stack.Screen options={{ title: 'UI kit (dev)' }} />
      <UiGallery />
    </>
  );
}

function UiGallery() {
  const { part, theme } = useLocalSearchParams<{ part?: string; theme?: string }>();
  return <Gallery key={`${part}|${theme}`} part={PARTS.find((p): p is Part => p === part)} mode={theme === 'dark' || theme === 'light' ? theme : 'system'} />;
}
