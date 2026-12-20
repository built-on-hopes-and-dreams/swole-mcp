package com.swolemcp.healthintent

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Health Connect opens the app with one of two actions when the user taps "privacy policy" in its
 * permission sheet or its settings (androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE through
 * Android 13, android.intent.action.VIEW_PERMISSION_USAGE from Android 14; the intent filter and
 * the activity alias come from react-native-health-connect's config plugin). Such an intent carries
 * no URL, so Expo Router never sees it: this module hands the action to JS once, at launch and when
 * the running app receives it, and JS opens the page that explains Swole's use of health data.
 */
class HealthIntentModule : Module() {
  private var handled: Intent? = null

  private fun ofInterest(intent: Intent?): String? =
    intent?.action?.takeIf { it == RATIONALE || it == PERMISSION_USAGE }

  override fun definition() = ModuleDefinition {
    Name("HealthIntent")
    Events("onHealthIntent")

    /** The launch intent's action when it is one of Health Connect's, once (null after). */
    Function("takeLaunchAction") {
      val intent = appContext.currentActivity?.intent
      if (intent == null || intent === handled) return@Function null
      handled = intent
      ofInterest(intent)
    }

    OnNewIntent { intent ->
      val action = ofInterest(intent) ?: return@OnNewIntent
      handled = intent
      sendEvent("onHealthIntent", mapOf("action" to action))
    }
  }

  companion object {
    const val RATIONALE = "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE"
    const val PERMISSION_USAGE = "android.intent.action.VIEW_PERMISSION_USAGE"
  }
}
