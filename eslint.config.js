// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*', '.metro-cache/*', 'design/*', 'drizzle/*', 'modules/*/build/*'],
  },
  {
    // A Promise nobody awaits loses its result and its error. expo-file-system 58's File.write / move / copy are
    // Promises: called bare they returned before the bytes were on disk (2026-12-09: lost timelapse frames, backup /
    // result files at risk). Type-aware, so it needs the TypeScript project. Deliberate fire-and-forget: `void p`.
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: __dirname } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    // These folders are not in a store bundle (metro.dev-code.js): a screen that imports one builds in development and
    // breaks the store build. Only dev routes, tests and the folders themselves may use them.
    files: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
    ignores: ['app/dev/**', 'src/ui/dev/**', 'src/sample/**', 'src/**/testing/**', 'src/**/__tests__/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [{ regex: '(^|/)(ui/dev|sample|testing)(/|$)|^\\.{1,2}/dev(/|$)', message: 'Dev / test code is not in a store bundle (metro.dev-code.js).' }] },
      ],
    },
  },
]);
