/* A full phone must not crash the app at start (A006 B-75): WorkManager starts on demand, with an exception handler. */
const fs = require('fs');
const path = require('path');

const plugin = require('../withWorkManagerSafeInit');
const { WORK_VERSION, applyProvider, applyDependency, applyNoDefaultInitializer } = plugin;
const appJson = require('../../app.json');

// Expo SDK 58's MainApplication.kt (the parts the plugin edits).
const MAIN_APP = `package com.example.app

import android.app.Application
import com.facebook.react.ReactApplication

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy { TODO() }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
`;

const GRADLE = `android {
    namespace "com.example.app"
}

dependencies {
    // The version of react-native is set by the React Native Gradle Plugin
    implementation("com.facebook.react:react-android")
}
`;

describe('withWorkManagerSafeInit', () => {
  it('MainApplication becomes a Configuration.Provider with an initialisation exception handler (once)', () => {
    const out = applyProvider(MAIN_APP);
    expect(out).toContain('class MainApplication : Application(), ReactApplication, androidx.work.Configuration.Provider {');
    expect(out).toContain('override val workManagerConfiguration: androidx.work.Configuration');
    expect(out).toMatch(/\.setInitializationExceptionHandler \{ e -> android\.util\.Log\.w\("WorkManagerInit", "WorkManager could not start: \$\{e\.message\}"\) \}/);
    // The property sits right before onCreate, which stays intact.
    expect(out).toMatch(/\.build\(\)\n\n {2}override fun onCreate\(\) \{\n {4}super\.onCreate\(\)/);
    expect(applyProvider(out)).toBe(out);
    expect(out.match(/workManagerConfiguration/g)).toHaveLength(1);
  });

  it('a MainApplication that no longer matches fails the prebuild instead of silently doing nothing', () => {
    expect(() => applyProvider('class MainApplication : Application() {\n}\n')).toThrow(/did not match/);
  });

  it('work-runtime on the app classpath, same version as expo-background-task (once)', () => {
    const out = applyDependency(GRADLE);
    expect(out).toContain(`dependencies {\n    implementation("androidx.work:work-runtime:${WORK_VERSION}")\n    // The version`);
    expect(applyDependency(out)).toBe(out);
    expect(() => applyDependency('android {}\n')).toThrow(/no dependencies block/);
    const lib = fs.readFileSync(require.resolve('expo-background-task/android/build.gradle'), 'utf8');
    expect(lib).toMatch(new RegExp(`androidx\\.work:work-runtime(-ktx)?:${WORK_VERSION.replace(/\./g, '\\.')}`));
  });

  it('removes the default WorkManagerInitializer from androidx.startup (provider added when missing; once)', () => {
    const root = { manifest: { $: {}, application: [{ $: { 'android:name': '.MainApplication' } }] } };
    applyNoDefaultInitializer(root);
    applyNoDefaultInitializer(root);
    expect(root.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    const [provider] = root.manifest.application[0].provider;
    expect(provider.$).toEqual({
      'android:name': 'androidx.startup.InitializationProvider',
      'android:authorities': '${applicationId}.androidx-startup',
      'android:exported': 'false',
      'tools:node': 'merge',
    });
    expect(provider['meta-data']).toEqual([{ $: { 'android:name': 'androidx.work.WorkManagerInitializer', 'android:value': 'androidx.startup', 'tools:node': 'remove' } }]);
  });

  it('an existing startup provider keeps its other initializers', () => {
    const other = { $: { 'android:name': 'androidx.emoji2.text.EmojiCompatInitializer', 'android:value': 'androidx.startup' } };
    const root = {
      manifest: {
        $: { 'xmlns:tools': 'http://schemas.android.com/tools' },
        application: [{ $: {}, provider: [{ $: { 'android:name': 'androidx.startup.InitializationProvider' }, 'meta-data': [other] }] }],
      },
    };
    applyNoDefaultInitializer(root);
    const meta = root.manifest.application[0].provider[0]['meta-data'];
    expect(meta).toHaveLength(2);
    expect(meta[0]).toBe(other);
  });

  it('runs the three mods through the plugin (Kotlin only)', async () => {
    const config = plugin({ name: 'x', slug: 'x' });
    const main = await config.mods.android.mainApplication({ modResults: { language: 'kt', contents: MAIN_APP }, modRequest: {} });
    expect(main.modResults.contents).toContain('workManagerConfiguration');
    const gradle = await config.mods.android.appBuildGradle({ modResults: { contents: GRADLE }, modRequest: {} });
    expect(gradle.modResults.contents).toContain('androidx.work:work-runtime:');
    const manifest = await config.mods.android.manifest({ modResults: { manifest: { $: {}, application: [{ $: {} }] } }, modRequest: {} });
    expect(manifest.modResults.manifest.application[0].provider).toHaveLength(1);
    await expect(config.mods.android.mainApplication({ modResults: { language: 'java', contents: '' }, modRequest: {} })).rejects.toThrow(/Kotlin/);
  });

  it('is in app.json, after expo-background-task, beside (not inside) withProguardRules', () => {
    const names = appJson.expo.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
    expect(names).toContain('./plugins/withWorkManagerSafeInit');
    expect(names.indexOf('./plugins/withWorkManagerSafeInit')).toBeGreaterThan(names.indexOf('expo-background-task'));
    const proguard = fs.readFileSync(path.join(__dirname, '..', 'withProguardRules.js'), 'utf8');
    expect(proguard).not.toMatch(/WorkManagerInitializer|Configuration\.Provider/);
  });

  // android/ is generated (gitignored): when present (after a prebuild) it must carry the plugin's changes.
  const androidDir = path.join(__dirname, '..', '..', 'android', 'app');
  const onDisk = fs.existsSync(path.join(androidDir, 'build.gradle')) ? it : it.skip;
  onDisk('android/ (when present) has the provider, the dependency and the removed initializer', () => {
    const gradle = fs.readFileSync(path.join(androidDir, 'build.gradle'), 'utf8');
    if (!gradle.includes('androidx.work:work-runtime:')) return; // prebuilt before this plugin: nothing to compare
    const manifest = fs.readFileSync(path.join(androidDir, 'src', 'main', 'AndroidManifest.xml'), 'utf8');
    expect(manifest).toMatch(/<meta-data android:name="androidx\.work\.WorkManagerInitializer" android:value="androidx\.startup" tools:node="remove"\/>/);
    const pkg = appJson.expo.android.package.replace(/\./g, path.sep);
    const kt = fs.readFileSync(path.join(androidDir, 'src', 'main', 'java', pkg, 'MainApplication.kt'), 'utf8');
    expect(kt).toContain('androidx.work.Configuration.Provider {');
  });
});
