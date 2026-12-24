package com.swolemcp.workoutsession

import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContext

/**
 * The workout-in-progress notification (ADR 0025): elapsed time, and while resting a countdown with
 * a progress bar that moves every second; "rest over" as a heads-up alert when the app isn't on
 * screen. All timing is native (WorkoutSessionService), so it keeps going with JS paused or the app
 * swiped away. JS only says what to show.
 */
@ExpoModule("WorkoutSession")
class WorkoutSessionModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var appContext: Context? = null

  private fun context(): Context {
    appContext?.let { return it }
    return androidContext.applicationContext.also { appContext = it }
  }

  private var accent: Int? = null

  /** The notification's accent color, "#RRGGBB" from the theme; "" for the system's. A bad color throws. */
  @JS
  fun setAccent(color: String) {
    accent = if (color.isEmpty()) null else Color.parseColor(color)
  }

  /** Show or update the notification. `restEndsAtMs` 0 = not resting. */
  @JS
  fun show(
    title: String,
    text: String,
    startedAtMs: Double,
    restEndsAtMs: Double,
    restTotalMs: Double,
    restText: String,
    restDoneTitle: String,
    restDoneText: String,
    link: String,
  ) {
    val c = context()
    val state = SessionState(
      title = title,
      text = text,
      startedAtMs = startedAtMs.toLong(),
      restEndsAtMs = restEndsAtMs.toLong(),
      restTotalMs = restTotalMs.toLong().coerceAtLeast(1L),
      restText = restText,
      restDoneTitle = restDoneTitle,
      restDoneText = restDoneText,
      link = link,
      color = accent,
    )
    main.post { WorkoutSessionService.show(c, state) }
  }

  /** The workout ended: remove the notification and any "rest over" alert. */
  @JS
  fun stop() {
    val c = context()
    main.post { WorkoutSessionService.stop(c) }
  }

  /** Clears a "rest over" alert (the app came to the front, so it has been seen). */
  @JS
  fun dismissRestAlert() {
    val c = context()
    main.post { Notifications.cancelRestDone(c) }
  }
}
