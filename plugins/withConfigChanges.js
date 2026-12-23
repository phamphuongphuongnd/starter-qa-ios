/**
 * B4-20: MainActivity handles font size (fontScale) changes itself.
 *
 * Expo's template lists keyboard|…|locale|layoutDirection but not fontScale. Changing the system font size while the
 * app is open then recreated the Activity: React Native started again on Library, and an unsaved S-08 result
 * (photo + note) was lost. With fontScale in android:configChanges the Activity stays; React Native updates its font
 * scale and useWindowDimensions().fontScale re-renders (layout already follows (width, fontScale) at run time,
 * src/theme/textScale.ts). Checked on an emulator at font 200 %: S-08 keeps photo + note.
 *
 * `density` (Display size) is NOT added on purpose: React Native 0.88 does not refresh its
 * display metrics or the JS window dimensions on a density-only change, so an open Modal (S-08 sheet) kept its old dp
 * width (411 dp) and the screen was drawn wrongly. Without the flag a Display size change recreates the Activity as
 * before — rare, and nothing already saved is lost.
 */
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const ADD = ['fontScale'];

function addConfigChanges(value) {
  const have = (value || '').split('|').filter(Boolean);
  for (const flag of ADD) if (!have.includes(flag)) have.push(flag);
  return have.join('|');
}

const withConfigChanges = (config) =>
  withAndroidManifest(config, (cfg) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    activity.$['android:configChanges'] = addConfigChanges(activity.$['android:configChanges']);
    return cfg;
  });

module.exports = withConfigChanges;
module.exports.addConfigChanges = addConfigChanges;
module.exports.ADD = ADD;
