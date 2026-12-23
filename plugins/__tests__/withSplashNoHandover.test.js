/* global describe, it, expect */
/* Android 12+: MainActivity clears expo's splash exit listener after onCreate, so the system removes its splash itself. */
const { addClearListener, MARK } = require('../withSplashNoHandover');

const KT = `package com.mandaglobalvn.chibisketch
import expo.modules.splashscreen.SplashScreenManager

import android.os.Build
import android.os.Bundle

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // @generated begin expo-splashscreen - expo prebuild (DO NOT MODIFY) sync-x
    SplashScreenManager.registerOnActivity(this)
    // @generated end expo-splashscreen
    super.onCreate(null)
  }
}
`;

describe('withSplashNoHandover', () => {
  it('clears the listener right after super.onCreate, on Android 12+ only (Kotlin)', () => {
    const out = addClearListener(KT, 'kt');
    expect(out).toContain(
      `    super.onCreate(null)\n    ${MARK}\n    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) splashScreen.clearOnExitAnimationListener()\n  }`,
    );
    // expo's own registration stays: it still keeps the splash until hideAsync, and fades it on Android 11 and older.
    expect(out).toContain('SplashScreenManager.registerOnActivity(this)');
    expect(out.indexOf('registerOnActivity')).toBeLessThan(out.indexOf('clearOnExitAnimationListener'));
  });

  it('is idempotent (prebuild runs again)', () => {
    const once = addClearListener(KT, 'kt');
    expect(addClearListener(once, 'kt')).toBe(once);
  });

  it('adds the Build import when missing, and handles Java', () => {
    const java = 'package a.b;\n\nclass MainActivity {\n  void onCreate() {\n    super.onCreate(null);\n  }\n}\n';
    const out = addClearListener(java, 'java');
    expect(out).toContain('import android.os.Build;');
    expect(out).toContain('getSplashScreen().clearOnExitAnimationListener();');
  });

  it('fails loudly if the template changes', () => {
    expect(() => addClearListener('class MainActivity {}', 'kt')).toThrow('super.onCreate(null) not found');
  });
});
