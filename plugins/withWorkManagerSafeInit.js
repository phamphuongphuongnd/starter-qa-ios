/**
 * A full phone must not crash the app at start (from A006 plugins/withWorkManagerSafeInit.js, A006 B-75 / QA-100 OLD-7).
 *
 * WorkManager comes in with expo-background-task (weekly backup). By default androidx.startup initialises it while the
 * app process starts, and its first job (ForceStopRunnable) writes WorkManager's own SQLite database
 * (databases/androidx.work.workdb). With the storage full that write throws SQLiteFullException → IllegalStateException
 * → "<app> keeps stopping" on EVERY launch until space is freed — before any of our code (or the JS "phone full"
 * messages) can run.
 *
 * Fix: MainApplication becomes androidx.work.Configuration.Provider with an initialisation exception handler (logged,
 * not thrown) and the default WorkManagerInitializer is removed from androidx.startup, so WorkManager starts on demand
 * with our configuration. On a full disk the background work is skipped (the weekly backup runs when the app opens and
 * reports "not enough space" itself) but the app opens.
 *
 * Not the same file as plugins/withProguardRules.js (R8 keep rules for Room / workers): this one edits MainApplication.kt,
 * app/build.gradle (work-runtime on the app's compile classpath, same version as expo-background-task) and the manifest.
 * Check: `npx expo prebuild -p android --no-install`, then fill the emulator's storage and open the app.
 */
const { withAndroidManifest, withAppBuildGradle, withMainApplication } = require('expo/config-plugins');

/** Same as node_modules/expo-background-task/android/build.gradle (the test fails when Expo moves it). */
const WORK_VERSION = '2.10.5';
const LOG_TAG = 'WorkManagerInit';
const STARTUP_PROVIDER = 'androidx.startup.InitializationProvider';
const WM_INITIALIZER = 'androidx.work.WorkManagerInitializer';

/** MainApplication.kt with the Configuration.Provider (idempotent; throws when Expo's template changed). */
function applyProvider(src) {
  if (src.includes('workManagerConfiguration')) return src;
  let out = src.replace(
    /class MainApplication : Application\(\), ReactApplication \{/,
    'class MainApplication : Application(), ReactApplication, androidx.work.Configuration.Provider {',
  );
  out = out.replace(
    /\n  override fun onCreate\(\) \{/,
    `
  // A full disk must not crash the app at start: WorkManager's own database cannot be written (plugins/withWorkManagerSafeInit.js).
  override val workManagerConfiguration: androidx.work.Configuration
    get() = androidx.work.Configuration.Builder()
      .setInitializationExceptionHandler { e -> android.util.Log.w("${LOG_TAG}", "WorkManager could not start: \${e.message}") }
      .build()

  override fun onCreate() {`,
  );
  if (!out.includes('androidx.work.Configuration.Provider {') || !out.includes('workManagerConfiguration')) {
    throw new Error('withWorkManagerSafeInit: MainApplication.kt did not match the expected template');
  }
  return out;
}

/** app/build.gradle with work-runtime in `dependencies` (idempotent). */
function applyDependency(src) {
  if (src.includes('androidx.work:work-runtime:')) return src;
  const out = src.replace(/\ndependencies \{\n/, `\ndependencies {\n    implementation("androidx.work:work-runtime:${WORK_VERSION}")\n`);
  if (out === src) throw new Error('withWorkManagerSafeInit: no dependencies block in app/build.gradle');
  return out;
}

/** Removes the default WorkManagerInitializer from androidx.startup's provider (merged in from work-runtime). */
function applyNoDefaultInitializer(manifestRoot) {
  const manifest = manifestRoot.manifest;
  manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
  const app = manifest.application[0];
  app.provider = app.provider || [];
  let provider = app.provider.find((p) => p.$['android:name'] === STARTUP_PROVIDER);
  if (!provider) {
    provider = {
      $: {
        'android:name': STARTUP_PROVIDER,
        'android:authorities': '${applicationId}.androidx-startup',
        'android:exported': 'false',
        'tools:node': 'merge',
      },
      'meta-data': [],
    };
    app.provider.push(provider);
  }
  provider['meta-data'] = provider['meta-data'] || [];
  if (!provider['meta-data'].some((m) => m.$['android:name'] === WM_INITIALIZER)) {
    provider['meta-data'].push({ $: { 'android:name': WM_INITIALIZER, 'android:value': 'androidx.startup', 'tools:node': 'remove' } });
  }
  return manifestRoot;
}

function withWorkManagerSafeInit(config) {
  config = withMainApplication(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') throw new Error('withWorkManagerSafeInit: MainApplication must be Kotlin');
    cfg.modResults.contents = applyProvider(cfg.modResults.contents);
    return cfg;
  });
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = applyDependency(cfg.modResults.contents);
    return cfg;
  });
  return withAndroidManifest(config, (cfg) => {
    applyNoDefaultInitializer(cfg.modResults);
    return cfg;
  });
}

module.exports = withWorkManagerSafeInit;
module.exports.WORK_VERSION = WORK_VERSION;
module.exports.applyProvider = applyProvider;
module.exports.applyDependency = applyDependency;
module.exports.applyNoDefaultInitializer = applyNoDefaultInitializer;
