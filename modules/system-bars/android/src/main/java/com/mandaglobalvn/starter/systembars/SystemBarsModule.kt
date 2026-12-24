package com.mandaglobalvn.starter.systembars

import android.app.UiModeManager
import android.content.ComponentCallbacks
import android.content.res.Configuration
import android.os.Build
import android.view.Window
import android.view.WindowManager
import android.view.WindowInsetsController
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.interfaces.ExtraWindowEventListener
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Collections
import java.util.WeakHashMap

/**
 * The app decides the status bar icons and the navigation bar buttons — the phone theme, or a forced surface (S-05 Trace
 * always dark, S-06 Lightbox always white) — on the activity window and on every <Modal> window (Sheet, Dialog).
 *
 * A006 B-12: androidx core's WindowInsetsControllerCompat(window, view) on API 30–34 only flips the legacy
 * SYSTEM_UI_FLAG_LIGHT_* flags. Once anything has called setSystemBarsAppearance on the window
 * (PRIVATE_FLAG_APPEARANCE_CONTROLLED), the system ignores legacy flags, so the bars stayed light on a Galaxy A13
 * (Android 14) with the app in Dark mode. Set the platform appearance directly as well. Check: `adb shell dumpsys window
 * windows` → `apr=` of the app's windows (LIGHT_STATUS_BARS / LIGHT_NAVIGATION_BARS present in Light, absent in Dark).
 */
internal fun Window.applyBarsLight(light: Boolean) {
  WindowInsetsControllerCompat(this, decorView).apply {
    isAppearanceLightStatusBars = light
    isAppearanceLightNavigationBars = light
  }
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
    val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
    insetsController?.setSystemBarsAppearance(if (light) mask else 0, mask)
  }
}

/** App lock (src/lock/recents.ts): no screenshots / screen recording, blank in Recents, on this window. */
internal fun Window.applySecure(on: Boolean) {
  if (on) addFlags(WindowManager.LayoutParams.FLAG_SECURE) else clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
}

class SystemBarsModule : Module(), ExtraWindowEventListener {
  private val reactContext get() = appContext.reactContext as? ReactApplicationContext

  override fun definition() = ModuleDefinition {
    Name("StarterSystemBars")

    OnCreate {
      reactContext?.addExtraWindowEventListener(this@SystemBarsModule)
      fontScale = reactContext?.resources?.configuration?.fontScale
      reactContext?.registerComponentCallbacks(fontScaleWatcher)
    }

    OnDestroy {
      reactContext?.removeExtraWindowEventListener(this@SystemBarsModule)
      reactContext?.unregisterComponentCallbacks(fontScaleWatcher)
    }

    /**
     * Settings › Appearance for the SYSTEM too (Android 12+): the system keeps it across launches and draws the splash
     * in it — the app set to Dark on a light phone no longer opens on a light splash (STARTER B-09). "system" = follow the
     * phone. With uiMode in android:configChanges the activity is not recreated; React Native's Appearance follows.
     * Android 11 and older: no such call (the splash follows the phone).
     */
    AsyncFunction("setAppNightMode") { mode: String ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val ui = appContext.reactContext?.getSystemService(UiModeManager::class.java) ?: return@AsyncFunction
        ui.setApplicationNightMode(
          when (mode) {
            "dark" -> UiModeManager.MODE_NIGHT_YES
            "light" -> UiModeManager.MODE_NIGHT_NO
            else -> UiModeManager.MODE_NIGHT_AUTO
          },
        )
      }
      return@AsyncFunction
    }

    AsyncFunction("setBarsLight") { light: Boolean ->
      lastLight = light
      appContext.currentActivity?.window?.applyBarsLight(light)
      extraWindows.forEach { it.applyBarsLight(light) }
      return@AsyncFunction
    }.runOnQueue(Queues.MAIN)

    /**
     * App lock on (A009 B-03): the Recents card shows no app content. Android 13+: setRecentsScreenshotEnabled(false) —
     * screenshots still work. Older Android, or `secure` (app.json withAppLock blockScreenshots): FLAG_SECURE on the
     * activity and every <Modal> window. JS calls it again each time the app comes back (a recreated activity starts clean).
     */
    AsyncFunction("setHideInRecents") { hide: Boolean, secure: Boolean ->
      secureWindows = secure || (hide && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU)
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity?.setRecentsScreenshotEnabled(!hide)
      activity?.window?.applySecure(secureWindows)
      extraWindows.forEach { it.applySecure(secureWindows) }
      return@AsyncFunction
    }.runOnQueue(Queues.MAIN)
  }

  /**
   * The phone's text size changed while the app is open (STARTER BB-93). With fontScale in android:configChanges the
   * activity stays, but React Native 0.88 tells JS the new size only when the app is resumed (DeviceInfoModule
   * .onHostResume compares the configuration's fontScale and sends "didUpdateDimensions"): ask it now, so
   * useWindowDimensions().fontScale follows at once and the app root lays the screens out again
   * (src/theme/fontScaleRelayout.ts). Asking again later is harmless: it sends nothing when the size has not changed.
   */
  private var fontScale: Float? = null
  private val fontScaleWatcher = object : ComponentCallbacks {
    override fun onConfigurationChanged(newConfig: Configuration) {
      if (newConfig.fontScale == fontScale) return
      fontScale = newConfig.fontScale
      val context = reactContext ?: return
      try {
        (context.getNativeModule("DeviceInfo") as? LifecycleEventListener)?.onHostResume()
      } catch (e: Exception) {
        android.util.Log.w("StarterSystemBars", "font scale not forwarded", e)
      }
    }

    @Deprecated("Deprecated in Java")
    override fun onLowMemory() = Unit
  }

  // <Modal> windows get the phone's light/dark from React Native's edge-to-edge setup; re-apply the app's choice after.
  override fun onExtraWindowCreate(window: Window) {
    extraWindows.add(window)
    if (secureWindows) window.applySecure(true)
    val light = lastLight ?: return
    window.applyBarsLight(light)
    window.decorView.post { window.applyBarsLight(light) }
  }

  override fun onExtraWindowDestroy(window: Window) {
    extraWindows.remove(window)
  }

  companion object {
    private var lastLight: Boolean? = null
    private var secureWindows = false
    private val extraWindows = Collections.newSetFromMap<Window>(WeakHashMap())
  }
}
