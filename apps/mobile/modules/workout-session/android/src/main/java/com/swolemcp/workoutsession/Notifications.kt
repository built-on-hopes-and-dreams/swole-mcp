package com.swolemcp.workoutsession

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

/**
 * Channels and notifications of the workout session. Channel ids and names match
 * NOTIFICATION_CHANNELS in packages/shared (notifications.ts).
 */
internal object Notifications {
  const val SESSION_ID = 4101
  const val REST_DONE_ID = 4102
  private const val CHANNEL_WORKOUT = "workout"
  private const val CHANNEL_TIMER = "timer"
  private const val PROGRESS_MAX = 1000

  private fun manager(c: Context) = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  fun ensureChannels(c: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val m = manager(c)
    if (m.getNotificationChannel(CHANNEL_WORKOUT) == null) {
      m.createNotificationChannel(
        NotificationChannel(CHANNEL_WORKOUT, "Workout in progress", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Elapsed time and the rest countdown while you train."
          setShowBadge(false)
          setSound(null, null)
          enableVibration(false)
        }
      )
    }
    if (m.getNotificationChannel(CHANNEL_TIMER) == null) {
      m.createNotificationChannel(
        NotificationChannel(CHANNEL_TIMER, "Rest timer", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "Tells you when a rest is over while the app is in the background."
          setShowBadge(false)
          // The app's own beep and buzz (workout-alert) are the sound; the channel stays quiet.
          setSound(null, null)
          enableVibration(false)
        }
      )
    }
  }

  /** The app's notification icon (made by the expo-notifications plugin), else the launcher icon. */
  private fun icon(c: Context): Int {
    val id = c.resources.getIdentifier("notification_icon", "drawable", c.packageName)
    return if (id != 0) id else c.applicationInfo.icon
  }

  private fun tap(c: Context, link: String, request: Int): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(c.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(c, request, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun builder(c: Context, channel: String): Notification.Builder =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(c, channel)
    else @Suppress("DEPRECATION") Notification.Builder(c)

  /** The ongoing notification: elapsed time, or while resting a countdown with a progress bar. */
  fun session(c: Context, s: SessionState, now: Long): Notification {
    val b = builder(c, CHANNEL_WORKOUT)
      .setSmallIcon(icon(c))
      .setContentTitle(s.title)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(true)
      .setUsesChronometer(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(tap(c, s.link, SESSION_ID))
    s.color?.let { b.setColor(it) }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      b.setCategory(Notification.CATEGORY_WORKOUT)
    } else b.setCategory(Notification.CATEGORY_PROGRESS)
    if (s.resting(now)) {
      val left = s.restEndsAtMs - now
      // The bar shows the rest that is left: full when it starts, empty at zero, like the app's timers.
      val remaining = (left.toDouble() / s.restTotalMs * PROGRESS_MAX).toInt().coerceIn(0, PROGRESS_MAX)
      b.setContentText(s.restText)
        .setWhen(s.restEndsAtMs)
        .setProgress(PROGRESS_MAX, remaining, false)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) b.setChronometerCountDown(true)
    } else {
      b.setContentText(s.text).setWhen(s.startedAtMs)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) b.setChronometerCountDown(false)
    }
    return b.build()
  }

  fun notifySession(c: Context, s: SessionState, now: Long) {
    if (canPost(c)) manager(c).notify(SESSION_ID, session(c, s, now))
  }

  /** "Rest over", as a heads-up alert. Only while the app isn't on screen: there it shows itself. */
  fun restDone(c: Context, s: SessionState) {
    if (appInFront(c) || !canPost(c)) return
    val b = builder(c, CHANNEL_TIMER)
      .setSmallIcon(icon(c))
      .setContentTitle("Rest over")
      .setContentText(s.restDoneText)
      .setAutoCancel(true)
      .setShowWhen(true)
      .setWhen(s.restEndsAtMs)
      .setCategory(Notification.CATEGORY_REMINDER)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(tap(c, s.link, REST_DONE_ID))
    s.color?.let { b.setColor(it) }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b.setTimeoutAfter(REST_DONE_TIMEOUT_MS)
    else @Suppress("DEPRECATION") b.setPriority(Notification.PRIORITY_HIGH)
    manager(c).notify(REST_DONE_ID, b.build())
  }

  fun cancelRestDone(c: Context) = manager(c).cancel(REST_DONE_ID)
  fun cancelSession(c: Context) = manager(c).cancel(SESSION_ID)

  /** Notifications on for the app (Android 13+ asks; turned off in settings counts as no). */
  private fun canPost(c: Context): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) manager(c).areNotificationsEnabled() else true

  /** The app is on screen (not just kept alive by the foreground service). */
  fun appInFront(c: Context): Boolean {
    val info = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(info)
    return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  private const val REST_DONE_TIMEOUT_MS = 2 * 60 * 1000L
}
