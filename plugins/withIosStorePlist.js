/**
 * iOS store Info.plist cleanup (Step 6, "Dọn cấu hình iOS"). Reused from A001-metalfind.
 *
 * Chibi Sketch is offline (product.md §6: no server, no account, no ads), so the Info.plist must not carry the
 * development leftovers Expo's prebuild adds for Metro / the dev client:
 * - NSAppTransportSecurity: Expo's template sets NSAllowsArbitraryLoads=true (+ a localhost exception). App Review asks for
 *   a justification when arbitrary loads are on → switched off, no exception domains.
 * - NSBonjourServices (_expo._tcp) + NSLocalNetworkUsageDescription ("Expo Dev Launcher ..."): added by expo-dev-launcher.
 *   Its own Release build phase strips them from the built app too; removing them here keeps the prebuilt Info.plist clean.
 * - UIBackgroundModes: [] (empty array from expo-video with background playback off) → key dropped; the app declares NO
 *   background mode.
 *
 * - purposeStrings (plugin option): honest "not used" purpose strings for APIs the binary references although the app never
 *   asks for them — microphone (vision-camera references AVMediaTypeAudio) and photo-library read (expo-media-library
 *   references PHPhotoLibrary requestAuthorization). App Store Connect (ITMS-90683) looks for the key. They are set HERE
 *   (not in ios.infoPlist) because expo-media-library / expo-image-picker (`photosPermission:false`,
 *   `microphonePermission:false`) delete those keys, and those two options also decide the Android RECORD_AUDIO block —
 *   so the Android side stays untouched. This plugin is registered first, so its mod runs last.
 *
 * Nothing here changes what the app does: the release / simulator-QA builds run without Metro. The one thing it breaks is
 * running a Metro dev client on an iPhone (cleartext http to the dev machine) — Chibi Sketch has no iOS dev-client flow
 * (no Mac); if one is ever needed, build it without this plugin.
 * iOS only (withInfoPlist): Android is untouched.
 */
const { withInfoPlist } = require('expo/config-plugins');

const REMOVED_KEYS = ['NSBonjourServices', 'NSLocalNetworkUsageDescription'];

function cleanInfoPlist(plist, props = {}) {
  for (const key of REMOVED_KEYS) delete plist[key];
  for (const [key, value] of Object.entries(props.purposeStrings ?? {})) plist[key] = value;
  plist.NSAppTransportSecurity = { NSAllowsArbitraryLoads: false };
  if (Array.isArray(plist.UIBackgroundModes) && plist.UIBackgroundModes.length === 0) delete plist.UIBackgroundModes;
  return plist;
}

const withIosStorePlist = (config, props = {}) =>
  withInfoPlist(config, (cfg) => {
    cleanInfoPlist(cfg.modResults, props);
    return cfg;
  });

module.exports = withIosStorePlist;
module.exports.cleanInfoPlist = cleanInfoPlist;
module.exports.REMOVED_KEYS = REMOVED_KEYS;
