/**
 * app/dev/* (route list; later the 2D camera bench and sample data) exist only in development builds and QA release
 * builds made with EXPO_PUBLIC_DEV_BENCH=1 (qa-ios.yml). A store bundle does not contain the files (metro.dev-code.js) and
 * RootStack does not name them, so a fresh install can never land on one (A002 df41b5a: blank "dev/qa3c" loop).
 */
export const DEV_ROUTES = __DEV__ || process.env.EXPO_PUBLIC_DEV_BENCH === '1';
