package com.swolemcp.workoutsession

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log

/**
 * Keeps the workout notification up while a workout runs: a foreground service (type health), so
 * the process isn't frozen in the background and the rest countdown, its progress bar and the
 * end-of-rest beep (workout-alert) stay on time. While resting it re-posts the notification once a
 * second (the bar moves) and holds a partial wake lock until the rest ends, at most.
 *
 * Started only from the app on screen (Android 12+ forbids starting one from the background). If
 * that fails anyway, the notification is posted as a plain one instead.
 */
class WorkoutSessionService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var wakeLock: PowerManager.WakeLock? = null
  private val tick = object : Runnable {
    override fun run() = render()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    running = this
    starting = false
    Notifications.ensureChannels(this)
    // startForegroundService() obliges us to call startForeground() even when the workout ended
    // before we got here (Android crashes the app otherwise): post, then take it straight down.
    val s = state
    val now = System.currentTimeMillis()
    val n = Notifications.session(this, s ?: SessionState("", "", now, 0L, 1L, "", "", "", null), now)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(Notifications.SESSION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH)
      } else startForeground(Notifications.SESSION_ID, n)
    } catch (e: Exception) {
      Log.w(TAG, "foreground start refused; showing a plain notification", e)
      if (s != null) Notifications.notifySession(this, s, now)
      running = null
      stopSelf()
      return START_NOT_STICKY
    }
    if (s == null) {
      takeDown(this)
      return START_NOT_STICKY
    }
    render()
    return START_NOT_STICKY
  }

  /** Draws the current state, and schedules the next second while resting. */
  private fun render() {
    handler.removeCallbacks(tick)
    val s = state ?: return
    val now = System.currentTimeMillis()
    Notifications.notifySession(this, s, now)
    if (s.resting(now)) {
      holdAwake(s.restEndsAtMs - now)
      // On the second boundaries of the countdown, and exactly at its end.
      val left = s.restEndsAtMs - now
      val next = (left % 1000L).let { if (it == 0L) 1000L else it }
      handler.postAtTime(tick, SystemClock.uptimeMillis() + next)
    } else {
      if (s.restEndsAtMs in (lastRestDoneFor + 1)..now && now - s.restEndsAtMs < REST_DONE_LATE_MS) {
        lastRestDoneFor = s.restEndsAtMs
        Notifications.restDone(this, s)
      }
      release()
    }
  }

  private fun holdAwake(ms: Long) {
    val lock = wakeLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "swole:rest")
      .apply { setReferenceCounted(false) }
      .also { wakeLock = it }
    // Re-acquiring a non-counted lock just moves its timeout; never past the end of the rest.
    lock.acquire(ms.coerceIn(1_000L, MAX_REST_MS) + 2_000L)
  }

  private fun release() {
    wakeLock?.let { if (it.isHeld) it.release() }
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // Swiping the app away keeps the workout: the notification stays and a tap reopens it.
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    handler.removeCallbacks(tick)
    release()
    if (running === this) running = null
    super.onDestroy()
  }

  companion object {
    private const val TAG = "WorkoutSession"
    private const val MAX_REST_MS = 60 * 60 * 1000L
    /** A rest that ended longer ago than this (the app was gone) gets no alert any more. */
    private const val REST_DONE_LATE_MS = 60 * 1000L
    private var state: SessionState? = null
    private var running: WorkoutSessionService? = null
    /** startForegroundService() was called and onStartCommand hasn't run yet. */
    private var starting = false
    /** The rest whose "rest over" alert went out, so a redraw doesn't send it again. */
    private var lastRestDoneFor = 0L

    /** Main thread. Starts the service the first time, then redraws it. */
    fun show(c: Context, s: SessionState) {
      val prev = state
      state = s
      // A new rest (or the same one moved by +/-): an earlier "rest over" no longer applies. The
      // rest merely clearing after it ended keeps the alert up until the app is opened.
      if (s.restEndsAtMs > System.currentTimeMillis() && prev?.restEndsAtMs != s.restEndsAtMs) {
        Notifications.cancelRestDone(c)
        lastRestDoneFor = 0L
      }
      running?.let {
        it.render()
        return
      }
      // Asked to start, not started yet: it draws the newest state when it starts.
      if (starting) return
      Notifications.ensureChannels(c)
      try {
        val intent = Intent(c, WorkoutSessionService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) c.startForegroundService(intent) else c.startService(intent)
        starting = true
      } catch (e: Exception) {
        // Not allowed from the background (Android 12+): a plain notification until the next show.
        Log.w(TAG, "could not start the session service", e)
        Notifications.notifySession(c, s, System.currentTimeMillis())
      }
    }

    fun stop(c: Context) {
      state = null
      lastRestDoneFor = 0L
      // Still starting: onStartCommand sees no state and takes itself down.
      running?.let { takeDown(it) }
      Notifications.cancelSession(c)
      Notifications.cancelRestDone(c)
    }

    private fun takeDown(svc: WorkoutSessionService) {
      // Forget it now, so a workout started before onDestroy starts a fresh service.
      if (running === svc) running = null
      svc.handler.removeCallbacks(svc.tick)
      svc.release()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) svc.stopForeground(STOP_FOREGROUND_REMOVE)
      else @Suppress("DEPRECATION") svc.stopForeground(true)
      svc.stopSelf()
    }
  }
}
