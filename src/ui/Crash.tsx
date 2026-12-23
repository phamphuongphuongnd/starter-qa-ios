/**
 * Last line of defence (product requirement: no crash, no lost data). Two ways an error reaches it:
 * - thrown while rendering → expo-router's `ErrorBoundary` export of app/_layout.tsx shows <CrashScreen>;
 * - thrown in a handler, timer or listener → React Native's global handler, which in a release build closes the app.
 *   `installCrashHandler` routes those to the same screen instead (development keeps the red box).
 * Everything the user saved is already committed in SQLite (every multi-step write is one transaction), so "Reload"
 * re-mounts the screens and re-reads the database; nothing is lost. The error text is never logged: a database error
 * can quote the query's values (user data).
 */
import { useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { t } from '@/i18n';
import { useTheme } from '@/theme';

import { Button } from './Button';
import { Txt } from './Txt';

type Listener = () => void;
let crashed = false;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

/** Shows the crash screen (from the global handler). */
export function reportCrash(): void {
  crashed = true;
  emit();
}

export function clearCrash(): void {
  crashed = false;
  emit();
}

const subscribe = (l: Listener) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** True after an error escaped a handler (until Reload). */
export const isCrashed = () => crashed;

export function useCrashed(): boolean {
  return useSyncExternalStore(subscribe, isCrashed);
}

interface GlobalErrorUtils {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

/**
 * Once per JS runtime. Fatal errors outside rendering show the crash screen instead of closing the app (release);
 * in development the original handler (red box) runs too. Returns the uninstaller (tests).
 */
export function installCrashHandler(
  utils: GlobalErrorUtils | undefined = (globalThis as { ErrorUtils?: GlobalErrorUtils }).ErrorUtils,
  dev = __DEV__,
): () => void {
  if (!utils) return () => {};
  const original = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    if (dev || !isFatal) original(error, isFatal);
    else {
      console.error(`Chibi Sketch: unexpected ${error instanceof Error ? error.name : 'error'} (details not logged)`);
      reportCrash();
    }
  });
  return () => utils.setGlobalHandler(original);
}

/**
 * One message, one button, nothing else on the page: the crash screen and the database error. Works outside every
 * provider (colours follow the phone, text falls back to the system font when ours are not loaded).
 */
export function MessageScreen({ title, body, actionLabel, onAction }: { title: string; body: string; actionLabel: string; onAction: () => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.page}>
      <Txt variant="title" align="center" accessibilityRole="header">
        {title}
      </Txt>
      <Txt color="inkMuted" align="center">
        {body}
      </Txt>
      <Button label={actionLabel} onPress={onAction} style={styles.action} />
    </ScrollView>
  );
}

/** "Something went wrong" + Reload. The caller adds the system bars. */
export function CrashScreen({ onReload }: { onReload: () => void }) {
  return <MessageScreen title={t('common:crash.title')} body={t('common:crash.body')} actionLabel={t('common:crash.reload')} onAction={onReload} />;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  action: { alignSelf: 'center', marginTop: 8 },
});
