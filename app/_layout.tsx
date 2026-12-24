// First, as a bare side-effect import: initialises i18n before any screen module. A named import alone is NOT enough —
// Metro `inlineRequires` (metro.config.js) defers `import { t }` until the first t() call, so a cold start on a fresh
// install rendered raw keys (A010 B-01). Bare imports are never inlined.
/* eslint-disable import/no-duplicates -- the bare import is deliberate (see comment above) */
import '@/i18n';
import { t } from '@/i18n';
/* eslint-enable import/no-duplicates */

import { type ErrorBoundaryProps } from 'expo-router';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ensureMigrated } from '@/db';
import { dbFailureKind } from '@/db/openFailure';
import { expoFileStore } from '@/db/services/native/expoFiles';
import { LockGate } from '@/lock/LockGate';
import { RootStack } from '@/navigation/RootStack';
import { noteTouch } from '@/navigation/tabPreload';
import { perfMark } from '@/perf/marks';
import { runStartupHousekeeping, runStartupRecovery } from '@/services/startup';
import { keepSplash } from '@/theme';
import { useStoredThemeMode } from '@/theme/preference';
import { AppRoot } from '@/ui/AppRoot';
import { clearCrash, CrashScreen, installCrashHandler, MessageScreen, useCrashed } from '@/ui/Crash';

// The native splash stays until the database is ready (AppRoot hides it).
keepSplash();

perfMark('layoutModule');

const HOUSEKEEPING_DELAY_MS = 2000;

// An error thrown in a handler / timer would close the release app: show "Something went wrong" + Reload instead.
installCrashHandler();

/** The 5 tabs at the bottom, every other screen pushed above them (product.md §4). */
export const unstable_settings = { anchor: '(tabs)' };

/**
 * Root: database migrations before the first screen (failure → the database error screen), crash screen, gesture +
 * safe-area roots, theme root (AppRoot: theme, system bars, fonts, splash, toast host), the stack with the
 * first-open gate (S-01), startup housekeeping after the first screen (2C).
 */
export default function RootLayout() {
  const [dbState, setDbState] = useState<'opening' | 'ready' | 'failed' | 'full'>('opening');
  const [attempt, setAttempt] = useState(0);
  // After an error escaped a handler: the crash screen; Reload re-mounts every screen (fresh reads from SQLite).
  const crashed = useCrashed();
  const [mount, setMount] = useState(0);

  useEffect(() => {
    perfMark('migrateStart');
    ensureMigrated().then(
      async () => {
        perfMark('migrated');
        // A restore killed half-way is finished or rolled back before any screen reads the data (2C); one listing of
        // the document folder when there is nothing to recover. Its own failure must not keep the app shut:
        // housekeeping retries it later.
        await runStartupRecovery().catch(() => {});
        perfMark('recovered');
        setDbState('ready');
      },
      // B-21: a phone too full to open the database gets its own message (free up space, nothing is lost).
      (e: unknown) => setDbState(dbFailureKind(e, expoFileStore.freeBytes)),
    );
  }, [attempt]);

  // Housekeeping (and the weekly backup's registration) never competes with the first screen. (A001/A002
  // src/services/startupGate.ts starts it as soon as the first screen has settled; port it if a measurement asks for it.)
  const ready = dbState === 'ready';
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => void runStartupHousekeeping(), HOUSEKEEPING_DELAY_MS);
    return () => clearTimeout(id);
  }, [ready]);
  const themeMode = useStoredThemeMode(ready);

  perfMark('rootRender');

  return (
    <GestureHandlerRootView style={{ flex: 1 }} onTouchStartCapture={noteTouch}>
      <SafeAreaProvider>
        <AppRoot ready={dbState !== 'opening'} mode={themeMode}>
        {crashed ? (
          <CrashScreen
            onReload={() => {
              setMount((n) => n + 1);
              clearCrash();
            }}
          />
        ) : dbState === 'failed' || dbState === 'full' ? (
          <DatabaseError
            full={dbState === 'full'}
            onRetry={() => {
              setDbState('opening');
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <LockGate>
            <RootStack key={mount} />
          </LockGate>
        )}
        </AppRoot>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** A render error anywhere below the root (expo-router wraps the root layout in it): same screen, Reload = retry. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <CrashScreen onReload={() => void retry()} />
    </SafeAreaProvider>
  );
}

/** The database could not be opened / migrated (disk full, corrupt file, wrong bundle): nothing else can work. */
function DatabaseError({ full, onRetry }: { full: boolean; onRetry: () => void }) {
  const title = full ? t('common:dbFull.title') : t('common:dbError.title');
  const body = full ? t('common:dbFull.body') : t('common:dbError.body');
  return <MessageScreen title={title} body={body} actionLabel={t('common:dbError.retry')} onAction={onRetry} />;
}
