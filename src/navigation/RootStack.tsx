import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { t } from '@/i18n';
import { NotificationsRoot } from '@/notifications';
import { routes } from '@/routes';
import { useForcedBars, useTheme } from '@/theme';
import { StackHeader } from '@/ui';

import { DEV_ROUTES } from './devRoutes';
import { useOnboarded } from './useOnboarded';

/**
 * Dev / QA tools. Their files are not in a store bundle (metro.dev-code.js), so there they must not be named either: the
 * router warns about a screen without a file on every render, behind a closed guard too. A new app/dev/ file gets its
 * line here and sets its own title.
 */
const DEV_SCREENS = [
  <Stack.Screen name="dev/index" key="index" />,
  <Stack.Screen name="dev/ui" key="ui" />,
];

/**
 * The root stack (app/_layout.tsx): the tabs + every screen pushed above them, behind the first-open gate. Not onboarded →
 * every guarded route (and an unknown link, +not-found) goes to Onboarding — never a blank page. Screens get the kit's top bar
 * from `title` + `headerRight`; a see-through sheet route uses `sheetRouteOptions` and draws its own sheet (`SheetScreen`).
 */
export function RootStack() {
  const { colors, scheme } = useTheme();
  // iOS: the screen decides the colour of the clock and battery, not <StatusBar> (react-native-screens), and on its own it follows the
  // PHONE's theme — the app set to Dark on a light phone drew a black clock on the dark app (STARTER B-16, iOS lane). So it is
  // always set: a forced surface (white Lightbox…) first, else the APP's theme. Android: theme/systemBars.tsx alone.
  const forced = useForcedBars();
  const surface = forced ?? scheme;
  const statusBarStyle = Platform.OS === 'ios' ? (surface === 'dark' ? 'light' : 'dark') : undefined;
  // Live setting: completing Onboarding opens the tabs; "Delete all data" closes them again.
  const onboarded = useOnboarded();
  return (
    <>
      <Stack
        screenOptions={{
          presentation: 'card',
          statusBarStyle,
          contentStyle: { backgroundColor: colors.bg },
          header: (props) => <StackHeader {...props} />,
        }}
      >
        <Stack.Protected guard={onboarded} redirectTo={routes.onboarding()}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="note/new" options={{ title: t('notes:edit.newTitle') }} />
          <Stack.Screen name="note/[id]" options={{ title: t('notes:edit.editTitle') }} />
          <Stack.Screen name="settings/backup" options={{ title: t('settings:s20.title') }} />
          <Stack.Screen name="settings/about" options={{ title: t('settings:s23.title') }} />
          <Stack.Screen name="settings/delete-all" options={{ title: t('settings:s24.title') }} />
          <Stack.Screen name="settings/export" options={{ title: t('export:s25.title') }} />
        </Stack.Protected>
        {DEV_ROUTES ? DEV_SCREENS : []}
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: onboarded, animation: onboarded ? 'default' : 'none' }} />
      </Stack>
      {/* Notifications block: taps → screens, reminders re-planned (nothing when app.json switches it off). */}
      <NotificationsRoot />
    </>
  );
}
