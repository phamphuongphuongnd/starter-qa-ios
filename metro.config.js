const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { FileStore } = require('metro-cache');
const { devCodeBlockList, isStoreBundle } = require('./metro.dev-code');

const config = getDefaultConfig(__dirname);
// Transform cache inside this project, never the machine-wide %TEMP%\metro-cache: other apps on this machine have a
// byte-identical drizzle/migrations.js, and inline-import (below) bakes the .sql into the cached output — a shared cache
// once shipped A007's tables in A008's release bundle ("no such table: rentals", 2026-11-27).
config.cacheStores = [new FileStore({ root: path.join(__dirname, '.metro-cache') })];
// Drizzle migrations are .sql files imported as strings (babel-plugin-inline-import).
config.resolver.sourceExts.push('sql');
// Pattern artwork (assets/patterns/**) is bundled as files, read by Skia at runtime.
config.resolver.assetExts.push('svg');

// Inline requires: a module's body runs the first time it is used instead of at bundle load (faster cold start).
// Side effects needed before the first screen must be bare imports (index.ts, app/_layout.tsx).
const getTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const base = getTransformOptions ? await getTransformOptions(...args) : {};
  return { ...base, transform: { ...base.transform, inlineRequires: true } };
};

// Dev / QA screens, sample data and test fixtures do not exist for a store bundle. Checked by scripts/check-release-bundle.mjs.
if (isStoreBundle(process.env)) {
  config.resolver.blockList = [].concat(config.resolver.blockList ?? [], devCodeBlockList(__dirname));
}

module.exports = config;
