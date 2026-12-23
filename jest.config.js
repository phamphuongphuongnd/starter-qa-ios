const expoPreset = require('jest-expo/jest-preset');

/**
 * The release app is built with React Compiler (app.json `experiments.reactCompiler`), so the app code under test is too:
 * a value read from a Map / module variable during render is remembered by the compiler and never read again, which plain
 * jest cannot see (blank pictures in S-12 / S-13 / S-15, 2026-12-16). Proof that it is on: src/__tests__/reactCompiler.test.tsx.
 *
 * Same scope as Metro: app code only. Not compiled: node_modules (the preset learns that from Metro, jest does not tell it)
 * and test files / helpers (the compiler's `_c` import breaks `jest.mock` factories).
 * JEST_NO_REACT_COMPILER=1 runs without it — only to find out whether a failure comes from the compiler.
 */
const [babelJest, babelOptions] = expoPreset.transform['\\.[jt]sx?$'];
const compiler = process.env.JEST_NO_REACT_COMPILER !== '1' && require('./app.json').expo.experiments.reactCompiler === true;
const withCompiler = [babelJest, { ...babelOptions, caller: { ...babelOptions.caller, supportsReactCompiler: compiler } }];

const NOT_APP_CODE = String.raw`[\\/]node_modules[\\/]|[\\/]__tests__[\\/]|[\\/]testing(?:[\\/]|\.tsx?$)|\.test\.[jt]sx?$|[\\/]jest\.setup\.js$`;

module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // The first test of a file also loads every module it needs; on a busy machine that alone took more than jest's 5 s.
  testTimeout: 20_000,
  // First match wins: the app's code here, everything else falls through to the preset's own babel-jest entry.
  transform: { [String.raw`^(?!.*(?:${NOT_APP_CODE})).+\.[jt]sx?$`]: withCompiler },
  testPathIgnorePatterns: ['/node_modules/', '/.expo/', '<rootDir>/android/', '<rootDir>/ios/'],
  modulePathIgnorePatterns: ['<rootDir>/android/', '<rootDir>/ios/', '<rootDir>/.expo/'],
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|react-navigation|@react-navigation|@noble|i18next|react-i18next|standard-navigation))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
};
