package com.swolemcp.systembars

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowInsetsController
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Dark or light icons in the status and navigation bars (ADR 0075). React Native sets the navigation bar once, when
 * the Activity is made, and on Android 11 and later its status bar style reached the window only as the old
 * system-UI flag, which Android ignores once anything has used the new controller. This sets both bars through the
 * controller, and again for a new Activity.
 *
 * Behind its three buttons Android draws a near-white or near-black strip of its own unless it is told not to (API 29 and
 * later), which cut every page off above them. Pages run to the screen's edge, so what stands there is theirs.
 */
class SystemBarsModule : Module() {
  private var darkIcons: Boolean? = null

  override fun definition() = ModuleDefinition {
    Name("SystemBars")

    Function("setDarkIcons") { dark: Boolean ->
      darkIcons = dark
      appContext.currentActivity?.let { apply(it) }
    }

    OnActivityEntersForeground {
      appContext.currentActivity?.let { apply(it) }
    }
  }

  private fun apply(activity: Activity) {
    val dark = darkIcons ?: return
    activity.runOnUiThread {
      val window = activity.window
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
        window.insetsController?.setSystemBarsAppearance(if (dark) both else 0, both)
      } else {
        @Suppress("DEPRECATION")
        window.decorView.apply {
          val both = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
          systemUiVisibility = if (dark) systemUiVisibility or both else systemUiVisibility and both.inv()
        }
      }
    }
  }
}
