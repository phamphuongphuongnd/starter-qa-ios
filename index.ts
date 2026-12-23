/**
 * App entry (package.json "main"). Side effects that must run before any screen are BARE imports here, above the router:
 * Metro `inlineRequires` (metro.config.js) defers a named import until its first use, so a cold start of a fresh release
 * install would render the first screen before i18n is initialised (raw keys, A010 B-01).
 */
import './src/perf/startMark';
import './src/i18n';
// TaskManager.defineTask must run at bundle load, above the router (A010 backgroundTask, fact expo-native-v2-gotchas).
import './src/backup/backgroundTask';
import 'expo-router/entry';
