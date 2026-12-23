/**
 * Android 12+ (API 31): the splash leaves as soon as the first screen is drawn, without the "hand-over" to the app.
 *
 * expo-splash-screen (SplashScreenManager.registerOnActivity) always sets an OnExitAnimationListener to fade the splash
 * itself. With a listener the system does not remove its splash window when the app first draws: it copies the splash
 * into the app (SplashScreenView), the app draws one more frame with it, reports back, and only then the fade starts.
 * A13 release (9efe390): ~0.5 s from hideAsync to the start of the fade. Emulator API 37: that frame waited on GPU
 * shader compiles and the system gave up after its 2 s timeout ("Activity transferring splash screen timeout").
 *
 * Clearing the listener right after onCreate (before onResume, when the app tells the system whether it handles the
 * exit) lets the system remove the splash with its own exit animation as soon as the first frame is drawn. The splash
 * still holds until JS calls hideAsync: expo's pre-draw listener keeps the window from drawing until then.
 * Android 11 and older draw the splash inside the app (AndroidX compat) and still need the listener: left as is.
 */
const { withMainActivity } = require('expo/config-plugins');

const MARK = '// chibisketch: splash without hand-over (plugins/withSplashNoHandover.js)';

function addClearListener(contents, language) {
  if (contents.includes(MARK)) return contents;
  const anchor = /^(\s*)super\.onCreate\(null\);?[ \t]*$/m;
  const match = contents.match(anchor);
  if (!match) throw new Error('withSplashNoHandover: super.onCreate(null) not found in MainActivity');
  const indent = match[1];
  const line =
    language === 'java'
      ? 'if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) getSplashScreen().clearOnExitAnimationListener();'
      : 'if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.clearOnExitAnimationListener()';
  let out = contents.replace(anchor, `${match[0]}\n${indent}${MARK}\n${indent}${line}`);
  if (!/^import android\.os\.Build;?$/m.test(out)) {
    out = out.replace(/^(package [^\n]+\n)/, `$1import android.os.Build${language === 'java' ? ';' : ''}\n`);
  }
  return out;
}

const withSplashNoHandover = (config) =>
  withMainActivity(config, (cfg) => {
    cfg.modResults.contents = addClearListener(cfg.modResults.contents, cfg.modResults.language);
    return cfg;
  });

module.exports = withSplashNoHandover;
module.exports.addClearListener = addClearListener;
module.exports.MARK = MARK;
