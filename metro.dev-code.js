const path = require('path');

/**
 * Code that must not be in a store bundle: the dev / QA routes and what only they, the tests and the sample data use.
 * expo-router bundles every file under app/, also one whose screen refuses to render, so a route guard is not enough:
 * metro.config.js hides these folders from Metro. A screen that imports one of them then breaks the store build
 * ("Unable to resolve module"), which is wanted; ESLint says so earlier (eslint.config.js).
 */
const DEV_CODE = ['app/dev', 'src/ui/dev', 'src/sample', 'src/**/testing'];

/**
 * Production bundle without the QA flag. Expo CLI sets NODE_ENV from --dev before it reads the Metro config, for Gradle,
 * Xcode and `expo start --no-dev` alike; qa-ios.yml and the benches set EXPO_PUBLIC_DEV_BENCH=1.
 */
const isStoreBundle = (env) => env.NODE_ENV === 'production' && env.EXPO_PUBLIC_DEV_BENCH !== '1';

/** Metro `resolver.blockList` entries for DEV_CODE below `root`; paths come with \ on Windows and / elsewhere. */
function devCodeBlockList(root) {
  const sep = '[\\\\/]';
  const esc = (s) => s.replace(/[|\\{}()[\]^$+*?.-]/g, '\\$&');
  const base = path.resolve(root).split(/[\\/]/).map(esc).join(sep);
  return DEV_CODE.map((dir) => new RegExp(`^${base}${sep}${dir.split('/').map((p) => (p === '**' ? '.*' : esc(p))).join(sep)}${sep}.*$`));
}

module.exports = { DEV_CODE, isStoreBundle, devCodeBlockList };
