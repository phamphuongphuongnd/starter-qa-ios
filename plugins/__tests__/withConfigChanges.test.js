/* global describe, it, expect */
/* B4-20: MainActivity handles font size changes itself instead of being recreated (not display size / density). */
const { AndroidConfig } = require('expo/config-plugins');
const withConfigChanges = require('../withConfigChanges');
const { addConfigChanges } = withConfigChanges;

const EXPO_DEFAULT =
  'keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|smallestScreenSize|assetsPaths|locale|layoutDirection';

describe('withConfigChanges', () => {
  it('adds fontScale only (no density), keeping what Expo lists', () => {
    const out = addConfigChanges(EXPO_DEFAULT).split('|');
    expect(out).toEqual([...EXPO_DEFAULT.split('|'), 'fontScale']);
    expect(out).not.toContain('density');
  });

  it('is idempotent and handles a missing attribute', () => {
    const once = addConfigChanges(EXPO_DEFAULT);
    expect(addConfigChanges(once)).toBe(once);
    expect(addConfigChanges(undefined)).toBe('fontScale');
  });

  it('edits the main activity of the manifest', async () => {
    const manifest = {
      manifest: {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        application: [
          {
            $: { 'android:name': '.MainApplication' },
            activity: [
              {
                $: { 'android:name': '.MainActivity', 'android:configChanges': EXPO_DEFAULT },
                'intent-filter': [
                  {
                    action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
                    category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    // Run the mod function directly (no prebuild): withAndroidManifest stores it on config.mods.android.manifest.
    const config = withConfigChanges({ name: 'x', slug: 'x' });
    const mod = config.mods.android.manifest;
    const result = await mod({ modResults: manifest, modRequest: { platform: 'android' } });
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(result.modResults);
    expect(activity.$['android:configChanges']).toBe(`${EXPO_DEFAULT}|fontScale`);
  });
});
