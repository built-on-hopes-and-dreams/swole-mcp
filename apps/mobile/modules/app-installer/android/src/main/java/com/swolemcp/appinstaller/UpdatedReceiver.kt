package com.swolemcp.appinstaller

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * The app was replaced by a new build. Android ends the old one and opens nothing, so a notification leads back in. Without
 * the permission to show one Android drops it, and the app is opened from its icon as always. The channel is NOTIFICATION_CHANNELS.updates (shared notifications.ts).
 */
class UpdatedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    manager.notify(
      ID,
      Notification.Builder(context, CHANNEL)
        .setSmallIcon(if (icon != 0) icon else context.applicationInfo.icon)
        .setContentTitle("Swole is updated")
        .setContentText("Open it to see what's new")
        .setContentIntent(PendingIntent.getActivity(context, ID, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        .setAutoCancel(true)
        .build()
    )
  }

  private companion object {
    const val CHANNEL = "updates"
    const val ID = 4201
  }
}
