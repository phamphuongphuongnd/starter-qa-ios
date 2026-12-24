import { Link, Redirect, Stack, type Href } from 'expo-router';
import { ScrollView, Text } from 'react-native';

import { routes } from '@/routes';
import { useTheme } from '@/theme';

const BENCH = __DEV__ || process.env.EXPO_PUBLIC_DEV_BENCH === '1';

/** Every route with sample params — development and QA builds only (QA opens each one). STARTER: one line per route. */
const ENTRIES: [string, Href][] = [
  ['Onboarding', routes.onboarding()],
  ['Home', routes.home()],
  ['New note', routes.newNote()],
  ['Note 1', routes.note(1)],
  ['Settings', routes.settings()],
  ['Backup & restore', routes.backup()],
  ['Privacy & about', routes.about()],
  ['Delete all data', routes.deleteAll()],
  ['Export notes', routes.exportNotes()],
  ['UI kit', '/dev/ui' as Href],
  ['UI kit (dark)', '/dev/ui?theme=dark' as Href],
];

export default function DevRoutesScreen() {
  if (!BENCH) return <Redirect href={routes.home()} />;
  return (
    <>
      <Stack.Screen options={{ title: 'Routes (dev)' }} />
      <RouteList />
    </>
  );
}

function RouteList() {
  const { colors } = useTheme();
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      {ENTRIES.map(([label, href]) => (
        <Link key={label} href={href} style={{ paddingVertical: 14, fontSize: 16, color: colors.ink }}>
          <Text>{label}</Text>
        </Link>
      ))}
    </ScrollView>
  );
}
