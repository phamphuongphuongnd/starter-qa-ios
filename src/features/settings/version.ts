import * as Application from 'expo-application';
import Constants from 'expo-constants';

/** "1.0.0" and "1" of "Chibi Sketch 1.0.0 (1)" (S-19 foot, S-23). */
export const appVersion = () => ({
  version: Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '1.0.0',
  build: Application.nativeBuildVersion ?? '1',
});
